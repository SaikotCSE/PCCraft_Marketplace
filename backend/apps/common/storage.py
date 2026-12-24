"""Files that only the people concerned may see.

Media is public: whoever has the address of a product photo can open it. That
won't do for identity documents and the photos of a return. They are kept in
the ``private`` storage, whose addresses work for an hour or two.
"""
from __future__ import annotations

import os
import time

from django.conf import settings
from django.core import signing
from django.core.files.storage import FileSystemStorage, storages
from django.urls import reverse

_signer = signing.Signer(salt="private-file")
_HOUR = 3600


def private_storage():
    """For ``FileField(storage=…)``: the settings say which storage it is."""
    return storages["private"]


class PrivateFileStorage(FileSystemStorage):
    """A folder that no web server serves, only :class:`~.views.PrivateFileView`."""

    @property
    def base_location(self):
        return settings.PRIVATE_MEDIA_ROOT

    @property
    def location(self):
        return os.path.abspath(self.base_location)

    def url(self, name):
        # The same for an hour, so browsers don't load a photo again and again.
        expires = (int(time.time()) // _HOUR + 2) * _HOUR
        token = _signer.sign_object([name, expires])
        return reverse("api:common:private-file", args=[token])


def name_from_link(token: str) -> str | None:
    """The file that a link is for, or ``None`` when it is wrong or too old."""
    try:
        name, expires = _signer.unsign_object(token)
    except signing.BadSignature:
        return None
    return name if time.time() < expires else None


def move_to_private(model, *fields: str) -> None:
    """For migrations: move files that earlier versions kept in public media."""
    public, private = storages["default"], storages["private"]
    for names in model._base_manager.values_list(*fields).iterator():
        for name in filter(None, names):
            if public.exists(name) and not private.exists(name):
                with public.open(name) as file:
                    private.save(name, file)
                public.delete(name)
