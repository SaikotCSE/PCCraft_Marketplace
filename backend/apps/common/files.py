"""Helpers for uploaded files."""
from __future__ import annotations

from collections.abc import Iterable
from functools import partial

from django.db import transaction


def delete_files_on_commit(files: Iterable) -> None:
    """Remove files from storage once the transaction has committed.

    Waiting matters: a rollback can bring a row back, but not its file.
    """
    for file in files:
        if file:
            transaction.on_commit(partial(file.storage.delete, file.name), robust=True)
