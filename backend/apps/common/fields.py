"""Serializer fields shared between apps."""
from __future__ import annotations

from rest_framework import serializers


class ClearableImageField(serializers.ImageField):
    """An optional image that an empty value removes.

    A multipart request can't say ``null``; the forms send an empty string
    for "Remove", which the stock field rejects as "not a file".
    """

    def __init__(self, **kwargs):
        super().__init__(**{"required": False, "allow_null": True, **kwargs})

    def run_validation(self, data=serializers.empty):
        # Must happen before the null check, so the validators don't run.
        return super().run_validation(None if data == "" else data)
