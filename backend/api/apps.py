from django.apps import AppConfig


class ApiConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "api"

    def ready(self):
        from corsheaders.signals import check_request_enabled

        check_request_enabled.connect(_render_svg_any_origin)


def _render_svg_any_origin(sender, request, **kwargs):
    """Any site's page may call render-svg (#38): the docs' snippet posts a
    pedigree from the page that shows it. It takes no sign-in and stores
    nothing, so another origin reading its answer exposes nothing.
    `cors_allowed_origins` still governs the rest of the API."""
    return request.path == "/api/pedigrees/render-svg/"
