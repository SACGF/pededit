import secrets
import uuid
from django.db import models
from django.contrib.auth.models import User


class Pedigree(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="pedigrees",
        null=True,
        blank=True,
        default=None,
    )
    title = models.CharField(max_length=255, default="Untitled Pedigree")
    data = models.JSONField(
        default=dict,
        help_text=(
            "Serialised Pedigree: {individuals: Individual[], "
            "partnerships: Partnership[], parentOf: Record<string, string[]>}. "
            "Schema mirrors layout-engine/src/types.ts Pedigree interface."
        ),
    )
    layout = models.JSONField(
        null=True,
        blank=True,
        default=None,
        help_text=(
            "The editor's layout of a large pedigree, kept so opening it does not "
            "lay it out again: {version, key, result}. Not part of the pedigree "
            "(no export carries it); the editor ignores it unless version and key "
            "match the pedigree it opens (frontend/src/pedigree/savedLayout.ts)."
        ),
    )
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated"]

    def __str__(self):
        owner_str = self.owner.username if self.owner_id else "anonymous"
        return f"{self.title} ({owner_str})"


class TagPreset(models.Model):
    """
    A tag definition saved to a user's personal library so it can be reused
    across pedigrees. The pedigree itself always carries its own copy of the
    tag (Pedigree.data.tags), so exports and sharing stay self-contained.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="tag_presets")
    label = models.CharField(max_length=255)
    color = models.CharField(max_length=32)
    style = models.CharField(max_length=16)
    abbrev = models.CharField(max_length=64, blank=True, default="")
    # Tag.fill, Tag.carrierFill and Tag.kind; blank means absent (a solid
    # fill, the automatic carrier fill, a condition).
    fill = models.CharField(max_length=16, blank=True, default="")
    carrier_fill = models.CharField(max_length=16, blank=True, default="")
    kind = models.CharField(max_length=16, blank=True, default="")
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["label"]

    def __str__(self):
        return f"{self.label} ({self.owner.username})"


def _image_token():
    return secrets.token_urlsafe(16)


class PublishedImage(models.Model):
    """
    A pedigree's figure published at a short link (#280),
    /api/images/<token>.<format>, for a web page, a wiki or an email. Only a
    signed-in user publishes, from a pedigree they own or one with no owner,
    and each user has one image per pedigree: publishing again redraws it at
    the same link. On an anonymous pedigree every user who publishes has
    their own image, counted against their own limit (#285). The server
    draws it from the pedigree the browser sends (de-identified or not, as
    the export dialog chose), never from an uploaded image, so only pedigree
    figures can be published. Deleting the pedigree or the account deletes
    the image. The bytes are in the database, so its backups cover them.
    """

    FORMATS = (("svg", "SVG"), ("png", "PNG"))

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    token = models.CharField(max_length=32, unique=True, default=_image_token, editable=False)
    pedigree = models.ForeignKey(Pedigree, on_delete=models.CASCADE, related_name="published_images")
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="published_images")
    format = models.CharField(max_length=3, choices=FORMATS)
    content = models.BinaryField()
    # The PNG's resolution as drawn, which a figure too large at the chosen one lowers.
    dpi = models.PositiveIntegerField(null=True, blank=True, default=None)
    # The figure options it was drawn with: deidentified, compact, keyPosition, dateOrder, uShape, uShapePartners.
    options = models.JSONField(default=dict, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["pedigree", "owner"], name="one_published_image_per_user_per_pedigree"),
        ]

    def __str__(self):
        return f"{self.token}.{self.format} ({self.owner.username})"
