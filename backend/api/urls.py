from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import MeView, PedigreeViewSet, TagPresetViewSet, published_image
from .health import HealthView
from .social_auth import GoogleLoginView, GitHubLoginView

router = DefaultRouter()
router.register(r"pedigrees", PedigreeViewSet, basename="pedigree")
router.register(r"tag-presets", TagPresetViewSet, basename="tag-preset")

urlpatterns = [
    path("health/", HealthView.as_view(), name="health"),
    path("images/<str:token>.<str:ext>", published_image, name="published-image"),
    path("auth/me/", MeView.as_view(), name="me"),
    path("auth/google/", GoogleLoginView.as_view(), name="google-login"),
    path("auth/github/", GitHubLoginView.as_view(), name="github-login"),
    path("", include(router.urls)),
]
