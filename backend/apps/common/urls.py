"""Common endpoints -- health-check + envelope demo."""
from django.urls import path

from apps.common.views import HealthCheckView, PrivateFileView, ping

urlpatterns = [
    path("health/", HealthCheckView.as_view(), name="health"),
    path("ping/", ping, name="ping"),
    path("files/<str:token>/", PrivateFileView.as_view(), name="private-file"),
]