"""Seed the compatibility engine with the standard rule set. Safe to re-run."""
from __future__ import annotations

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.compatibility.models import CompatibilityAttribute, CompatibilityRule
from apps.compatibility.rules import seed_standard_rules


class Command(BaseCommand):
    help = "Create the standard compatibility attributes and rules that are missing."

    def add_arguments(self, parser):
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Delete every existing rule and attribute before seeding.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        if options["reset"]:
            rules, _ = CompatibilityRule.all_objects.all().delete()
            attributes, _ = CompatibilityAttribute.all_objects.all().delete()
            self.stdout.write(self.style.WARNING(
                "Deleted %d rule(s), %d attribute(s)." % (rules, attributes)
            ))
        seed_standard_rules(self.stdout.write)
