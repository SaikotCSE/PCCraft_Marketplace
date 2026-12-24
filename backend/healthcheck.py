"""Exit code 0 while the API in this container answers and has its database."""
import os
from urllib.request import Request, urlopen

host = os.environ.get("DJANGO_ALLOWED_HOSTS", "localhost").split(",")[0].strip()
urlopen(
    Request(
        "http://127.0.0.1:8000/api/v1/common/health/",
        # What the web server in front would send.
        headers={"Host": host, "X-Forwarded-Proto": "https"},
    ),
    timeout=5,
)
