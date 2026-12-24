"""Queue Celery tasks safely from inside service code."""
from __future__ import annotations

import logging

from django.db import transaction

logger = logging.getLogger(__name__)


def enqueue(task, *args, **kwargs) -> None:
    """Queue ``task`` once the current transaction commits.

    Waiting for the commit matters twice over: a worker must not look for a
    row that is not visible yet, and nothing should be sent for work that is
    later rolled back. An unreachable broker is logged rather than raised,
    because the user's own change has already been saved at that point.
    """

    def _send() -> None:
        try:
            task.delay(*args, **kwargs)
        except Exception:
            logger.exception("could not queue task %s", getattr(task, "name", task))

    transaction.on_commit(_send)
