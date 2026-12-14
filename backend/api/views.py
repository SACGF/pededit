import hashlib
import json

from django.conf import settings
from django.contrib.auth.models import User
from django.db import transaction
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_GET
from rest_framework import generics, mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied, Throttled, ValidationError
from rest_framework.negotiation import BaseContentNegotiation
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.views import TokenRefreshView
from peded.version import VERSION
from .models import Pedigree, PublishedImage, TagPreset
from . import render
from .throttling import AnonCreateBurstThrottle, AnonCreateSustainedThrottle, RenderThrottle
from .serializers import (
    UserSerializer,
    PedigreeSerializer,
    PedigreeListSerializer,
    TagPresetSerializer,
)


class MeView(generics.RetrieveDestroyAPIView):
    """
    GET    /api/auth/me/  -> the signed-in user
    DELETE /api/auth/me/  -> delete the account (#183)

    Deleting removes the User row, and with it (on_delete=CASCADE) every
    pedigree the user owns and their My library. Owned pedigrees are deleted,
    not made anonymous: the user asked for their data to go, and an anonymous
    pedigree would stay for anyone with its link. Anonymous pedigrees are not
    tied to any account, so they stay. Tokens already issued stop
    working because simplejwt looks the user up on every request and refresh.
    """

    serializer_class = UserSerializer

    def get_object(self):
        return self.request.user

    def destroy(self, request, *args, **kwargs):
        user = request.user
        if user.is_staff or user.is_superuser:
            # An admin account holds the server's admin access; remove it in Django admin.
            return Response(
                {"detail": "An admin account cannot be deleted from the app."},
                status=status.HTTP_403_FORBIDDEN,
            )
        user.delete()  # one transaction with the cascade
        return Response(status=status.HTTP_204_NO_CONTENT)


class _RefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        # simplejwt 5.5 looks the user up with .get() and lets DoesNotExist
        # become a 500 when the account was deleted (#183). Answer 401, which
        # the frontend takes as signed out.
        try:
            return super().validate(attrs)
        except User.DoesNotExist:
            raise AuthenticationFailed("No active account found for the given token.", "no_active_account")


class RefreshView(TokenRefreshView):
    serializer_class = _RefreshSerializer


class _IgnoreAccept(BaseContentNegotiation):
    """The render API answers SVG or JSON whatever Accept says: an <img> asks
    for images, and a 406 there would hide the real answer."""

    def select_parser(self, request, parsers):
        return parsers[0]

    def select_renderer(self, request, renderers, format_suffix=None):
        return renderers[0], renderers[0].media_type


# The render API's actions take these instead of the viewset's own.
_RENDER_ACTION = {"content_negotiation_class": _IgnoreAccept, "renderer_classes": [JSONRenderer]}

KEY_POSITIONS = ("top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right")
DEFAULT_IMPORT_TITLE = "Imported pedigree"
TITLE_MAX = Pedigree._meta.get_field("title").max_length


# The figure's on/off options, each kept only where it differs from its default.
FIGURE_FLAG_DEFAULTS = {"deidentify": False, "deidentified": False, "compact": False, "uShape": False, "uShapePartners": True}


def _figure_options(request):
    """The figure's options from the query: the flags above and keyPosition."""
    options = {}
    for flag, default in FIGURE_FLAG_DEFAULTS.items():
        value = request.query_params.get(flag)
        if value is None:
            continue
        if value.lower() in ("1", "true", "yes"):
            on = True
        elif value.lower() in ("0", "false", "no"):
            on = False
        else:
            raise ValidationError({flag: ["Must be true or false."]})
        if on != default:
            options[flag] = on
    position = request.query_params.get("keyPosition")
    if position:
        if position not in KEY_POSITIONS:
            raise ValidationError({"keyPosition": [f"Must be one of {', '.join(KEY_POSITIONS)}."]})
        options["keyPosition"] = position
    return options


def _credit(request):
    """The line under a figure a GET call serves (`RenderOptions.credit`)."""
    return settings.RENDER_CREDIT or f"Hosted on {request.get_host().split(':')[0]}"


def _too_large():
    return Response(
        {"detail": f"The input is larger than {settings.RENDER_MAX_INPUT_BYTES} bytes."},
        status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
    )


def _body(request):
    """The request body, or None when it is over the size cap. The declared
    length is checked before anything is read."""
    try:
        declared = int(request.META.get("CONTENT_LENGTH") or 0)
    except ValueError:
        declared = 0
    if declared > settings.RENDER_MAX_INPUT_BYTES:
        return None
    body = request.body
    return None if len(body) > settings.RENDER_MAX_INPUT_BYTES else body


def _run(mode, data, options):
    """(output, None) or (None, the error Response)."""
    try:
        out = render.render(mode, data, options)
    except render.RenderUnavailable:
        return None, Response(
            {"detail": "Rendering is not available on this server."}, status=status.HTTP_503_SERVICE_UNAVAILABLE
        )
    except render.RenderTimeout:
        return None, Response({"detail": "Rendering took too long."}, status=status.HTTP_504_GATEWAY_TIMEOUT)
    except render.RenderFailed:
        return None, Response(
            {"detail": "The pedigree could not be drawn."}, status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )
    if out.refused:
        return None, Response(out.reasons(), status=status.HTTP_400_BAD_REQUEST)
    return out.body, None


def _png_dpi(png):
    """The resolution a PNG records (its pHYs chunk, pixels per metre), or None."""
    at = png.find(b"pHYs")
    if at < 0:
        return None
    return round(int.from_bytes(png[at + 4:at + 8], "big") * 0.0254)


def _svg(body, cache_control):
    response = HttpResponse(body, content_type="image/svg+xml; charset=utf-8")
    response["Cache-Control"] = cache_control
    # Opened on its own the figure is a page on this site: no scripts and no
    # requests, whatever a pedigree's text holds.
    response["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'"
    response["X-Content-Type-Options"] = "nosniff"
    return response


IMAGE_CONTENT_TYPES = {"svg": "image/svg+xml; charset=utf-8", "png": "image/png"}
IMAGE_DPI_CHOICES = (96, 150, 300, 600)


def _image_url(request, image):
    return request.build_absolute_uri(f"/api/images/{image.token}.{image.format}")


def _image_info(request, image):
    return {
        "url": _image_url(request, image),
        "format": image.format,
        "dpi": image.dpi,
        "options": image.options,
        "bytes": len(image.content),
        "updated": image.updated.isoformat(),
    }


def _publish_request(data):
    """The PUT body's pedigree, title and options, or a ValidationError."""
    if not isinstance(data, dict) or not isinstance(data.get("pedigree"), dict):
        raise ValidationError({"pedigree": ["Send the pedigree, as PedEdit JSON."]})
    fmt = data.get("format")
    if fmt not in IMAGE_CONTENT_TYPES:
        raise ValidationError({"format": ["Must be svg or png."]})
    options = {}
    for flag in ("deidentified", "compact", "uShape", "uShapePartners"):
        default = FIGURE_FLAG_DEFAULTS[flag]
        value = data.get(flag, default)
        if not isinstance(value, bool):
            raise ValidationError({flag: ["Must be true or false."]})
        if value != default:
            options[flag] = value
    # A published image is public to anyone with the link: one with names in
    # it needs the user to say the family agreed to that.
    consent = data.get("identifiedConsent", False)
    if not isinstance(consent, bool):
        raise ValidationError({"identifiedConsent": ["Must be true or false."]})
    if not options.get("deidentified") and not consent:
        raise ValidationError({"identifiedConsent": [
            "An image that is not de-identified is public with names. De-identify it, or confirm the family agreed (identifiedConsent)."
        ]})
    position = data.get("keyPosition")
    if position is not None:
        if position not in KEY_POSITIONS:
            raise ValidationError({"keyPosition": [f"Must be one of {', '.join(KEY_POSITIONS)}."]})
        options["keyPosition"] = position
    dpi = None
    if fmt == "png":
        dpi = data.get("dpi", 300)
        if dpi not in IMAGE_DPI_CHOICES:
            raise ValidationError({"dpi": [f"Must be one of {', '.join(map(str, IMAGE_DPI_CHOICES))}."]})
    title = data.get("title")
    if title is not None and not isinstance(title, str):
        raise ValidationError({"title": ["Must be text."]})
    return data["pedigree"], title, fmt, dpi, options


@require_GET
def published_image(request, token, ext):
    """GET /api/images/<token>.<svg|png>: a published image (#280), for
    anyone with the link, but not for search engines. Answers for five minutes from caches, so an update
    shows soon at the same link."""
    image = get_object_or_404(PublishedImage, token=token)
    if image.format != ext:
        raise Http404()
    response = HttpResponse(bytes(image.content), content_type=IMAGE_CONTENT_TYPES[image.format])
    response["Cache-Control"] = "public, max-age=300"
    response["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'"
    response["X-Content-Type-Options"] = "nosniff"
    # Embedded in a public page, the image is still not listed by search engines on its own.
    response["X-Robots-Tag"] = "noindex"
    return response


class PedigreeViewSet(viewsets.ModelViewSet):
    """
    list:           GET  /api/pedigrees/        → owned pedigrees (auth required)
    create:         POST /api/pedigrees/        → creates owned (auth) or anonymous (no auth)
    retrieve:       GET  /api/pedigrees/{id}/   → anyone with the link, owned or not
    partial_update: PATCH /api/pedigrees/{id}/  → anyone with the link, owned or not
    destroy:        DELETE /api/pedigrees/{id}/ → anyone with the link if anonymous, else its owner
    own:            POST /api/pedigrees/{id}/own/ → an anonymous pedigree becomes the signed-in user's

    The render API (#38, api/render.py, documented in docs/pedigree-json-format.md):
    svg:            GET  /api/pedigrees/{id}/svg/         → same access rules as retrieve
    render_svg:     GET  /api/pedigrees/render-svg/?data= → a read-only link's data drawn
                    POST /api/pedigrees/render-svg/       → PED or PedEdit JSON drawn, nothing stored
    from_ped:       POST /api/pedigrees/from-ped/         → one pedigree per family, by create's rules

    Published images (#280), signed in, on a pedigree the user owns or one with no owner,
    one per user per pedigree (#285):
    image:          GET    /api/pedigrees/{id}/image/ → the user's published image's link, or 404
                    PUT    /api/pedigrees/{id}/image/ → draw the pedigree sent and publish it
                    DELETE /api/pedigrees/{id}/image/ → unpublish
    """

    def get_throttles(self):
        if self.action in ("svg", "render_svg"):
            return [RenderThrottle()]
        if self.action == "image":
            return [RenderThrottle()] if self.request.method == "PUT" else []
        # Only an anonymous create is counted (api/throttling.py).
        create = [AnonCreateBurstThrottle(), AnonCreateSustainedThrottle()]
        if self.action == "from_ped":
            return [RenderThrottle(), *create]
        return create

    def get_permissions(self):
        if self.action in ("list", "image", "own"):
            return [permissions.IsAuthenticated()]
        return [permissions.AllowAny()]

    def get_queryset(self):
        if self.action == "list":
            return Pedigree.objects.filter(owner=self.request.user)
        # The link is the key, whoever owns it: owning a pedigree lists it
        # under Your pedigrees (#285). Nobody shares a link without meaning
        # to, and the UUID cannot be guessed.
        return Pedigree.objects.all()

    def perform_destroy(self, instance):
        # Anyone with the link could otherwise take a pedigree out of its owner's account.
        if instance.owner_id is not None and instance.owner_id != self.request.user.id:
            raise PermissionDenied("Only the account it is saved to can delete this pedigree.")
        instance.delete()

    @action(detail=True, methods=["post"])
    def own(self, request, pk=None):
        """An anonymous pedigree becomes the signed-in user's: listed under
        Your pedigrees, and its image can be published. Its link still
        works for everyone who has it."""
        pedigree = self.get_object()
        if pedigree.owner_id is None:
            # Only an anonymous one, so two users cannot both take it.
            Pedigree.objects.filter(pk=pedigree.pk, owner=None).update(owner=request.user)
            pedigree.refresh_from_db()
        if pedigree.owner_id != request.user.id:
            return Response(
                {"detail": "This pedigree is saved to another account."},
                status=status.HTTP_403_FORBIDDEN,
            )
        return Response(PedigreeListSerializer(pedigree).data)

    def get_serializer_class(self):
        if self.action == "list":
            return PedigreeListSerializer
        return PedigreeSerializer

    @action(detail=True, methods=["get"], **_RENDER_ACTION)
    def svg(self, request, pk=None):
        """The figure of a stored pedigree, as the editor's SVG export draws it."""
        pedigree = self.get_object()
        options = {**_figure_options(request), "credit": _credit(request)}
        # The same pedigree, options and code draw the same figure.
        tag = hashlib.sha256(
            json.dumps([str(pedigree.pk), pedigree.updated.isoformat(), VERSION, options]).encode()
        ).hexdigest()[:32]
        etag = f'"{tag}"'
        if etag in [t.strip() for t in request.META.get("HTTP_IF_NONE_MATCH", "").split(",")]:
            response = HttpResponse(status=status.HTTP_304_NOT_MODIFIED)
        else:
            stored = json.dumps({"title": pedigree.title, "data": pedigree.data, "layout": pedigree.layout})
            body, error = _run("stored-svg", stored.encode(), options)
            if error:
                return error
            response = _svg(body, "")
        # Anyone with the link may change it: never kept by a shared cache,
        # and checked again on every use.
        response["Cache-Control"] = "private, no-cache"
        response["ETag"] = etag
        return response

    @action(detail=False, methods=["get", "post"], url_path="render-svg", **_RENDER_ACTION)
    def render_svg(self, request):
        """GET ?data=<a read-only link's data>, or POST PED text or PedEdit
        JSON: the figure, nothing stored."""
        options = _figure_options(request)
        if request.method == "GET":
            data = request.query_params.get("data", "")
            if not data:
                return Response({"detail": "The data parameter is missing."}, status=status.HTTP_400_BAD_REQUEST)
            if len(data) > settings.RENDER_MAX_INPUT_BYTES:
                return _too_large()
            options["credit"] = _credit(request)
            body, error = _run("data-svg", data.encode(), options)
            # The figure depends on the URL alone until the drawing code changes.
            return error or _svg(body, "public, max-age=86400")
        data = _body(request)
        if data is None:
            return _too_large()
        is_json = request.content_type.split(";")[0].strip() == "application/json"
        for name in ("title", "family"):
            if request.query_params.get(name) is not None:
                options[name] = request.query_params[name]
        body, error = _run("json-svg" if is_json else "ped-svg", data, options)
        return error or _svg(body, "no-store")

    @action(detail=True, methods=["get", "put", "delete"], **_RENDER_ACTION)
    def image(self, request, pk=None):
        """The signed-in user's published image of the pedigree (#280). A
        pedigree saved to an account is published by that account only; one
        with no owner by anyone with its link, each user with an image of
        their own (#285)."""
        pedigree = self.get_object()
        image = PublishedImage.objects.filter(pedigree=pedigree, owner=request.user).first()
        # An image published before the pedigree was saved to another account can still be read and unpublished.
        if pedigree.owner_id not in (None, request.user.id) and not (image and request.method != "PUT"):
            return Response(
                {"detail": "Only the account this pedigree is saved to can publish it."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if request.method == "GET":
            if not image:
                return Response({"detail": "Not published."}, status=status.HTTP_404_NOT_FOUND)
            return Response(_image_info(request, image))
        if request.method == "DELETE":
            if image:
                image.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        declared = int(request.META.get("CONTENT_LENGTH") or 0)
        if declared > settings.RENDER_MAX_INPUT_BYTES:
            return _too_large()
        data, title, fmt, dpi, options = _publish_request(request.data)
        if not image and PublishedImage.objects.filter(owner=request.user).count() >= settings.PUBLISHED_IMAGES_PER_USER:
            return Response(
                {"detail": f"You have {settings.PUBLISHED_IMAGES_PER_USER} published images, the most there can be. Unpublish one first."},
                status=status.HTTP_403_FORBIDDEN,
            )
        render_options = {**options, "credit": _credit(request)}
        if title is not None and not options.get("deidentified"):
            render_options["title"] = title
        if dpi:
            render_options["dpi"] = dpi
        body, error = _run(f"json-{fmt}", json.dumps(data).encode(), render_options)
        if error:
            return error
        if len(body) > settings.PUBLISHED_IMAGE_MAX_BYTES:
            return Response(
                {"detail": f"The image is {len(body)} bytes, over the {settings.PUBLISHED_IMAGE_MAX_BYTES} a published image may be. Try a lower resolution, or SVG."},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )
        drawn_dpi = _png_dpi(body) if fmt == "png" else None
        if image:
            image.format, image.content, image.dpi, image.options = fmt, body, drawn_dpi, options
            image.save()
            created = False
        else:
            image = PublishedImage.objects.create(
                pedigree=pedigree, owner=request.user, format=fmt, content=body, dpi=drawn_dpi, options=options,
            )
            created = True
        return Response(_image_info(request, image), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=False, methods=["post"], url_path="from-ped", **_RENDER_ACTION)
    def from_ped(self, request):
        """PED text in: one pedigree created per family, by the rules of
        create (anonymous without a token, owned with one, each family
        counted against the anonymous create limits). Answers
        [{id, title, family}]."""
        data = _body(request)
        if data is None:
            return _too_large()
        out, error = _run("ped-json", data, {})
        if error:
            return error
        families = json.loads(out)["pedigrees"]
        for throttle in self.get_throttles():
            # The request itself was counted as one create; the other families are counted here.
            if isinstance(throttle, (AnonCreateBurstThrottle, AnonCreateSustainedThrottle)):
                if throttle.applies_to(request, self) and not throttle.charge(request, self, len(families) - 1):
                    raise Throttled(throttle.wait())
        base = (request.query_params.get("title") or "").strip() or DEFAULT_IMPORT_TITLE
        serializers = []
        for family in families:
            # Named as the import dialog names them.
            suffix = f" ({family['family']})" if len(families) > 1 else ""
            title = base[: TITLE_MAX - len(suffix)] + suffix
            serializers.append(
                PedigreeSerializer(data={"title": title, "data": family["pedigree"]}, context={"request": request})
            )
        refused = {f["family"]: s.errors for f, s in zip(families, serializers) if not s.is_valid()}
        if refused:
            return Response(
                {"detail": "A family is not a pedigree the server can store.", "families": refused},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            created = [s.save() for s in serializers]
        return Response(
            [{"id": str(p.pk), "title": p.title, "family": f["family"]} for p, f in zip(created, families)],
            status=status.HTTP_201_CREATED,
        )


class TagPresetViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """
    The signed-in user's personal tag library ("My library"). Only what the
    frontend calls (`tagPresetApi`): an entry is saved and deleted, never
    edited.

    list:    GET    /api/tag-presets/
    create:  POST   /api/tag-presets/
    destroy: DELETE /api/tag-presets/{id}/
    """

    serializer_class = TagPresetSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return TagPreset.objects.filter(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)
