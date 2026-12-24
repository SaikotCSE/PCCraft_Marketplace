from __future__ import annotations

from apps.common.testing import API, ApiTestCase
from apps.compatibility.rules import seed_standard_rules
from apps.compatibility.services import SLOT_CATEGORY_SLUGS, _number
from apps.products.models import ProductStatus

CHECK = f"{API}/compatibility/check/"
BUILDS = f"{API}/builds/"

SPECS = {
    "CPU": {"socket": "AM5", "tdp_w": 120, "supported_memory_type": ["DDR5"]},
    "MOBO": {
        "socket": "AM5", "ram_type": ["DDR5"], "form_factor": "ATX",
        "max_ram_speed_mhz": 6400, "max_ram_gb": 96,
    },
    "RAM_1": {"type": "DDR5", "speed_mhz": 6000, "capacity_gb": 64},
    "GPU": {"length_mm": 336, "tdp_w": 450},
    "PSU": {"wattage": 1000},
    "CASE": {
        "form_factors_supported": ["ATX", "mATX"],
        "max_gpu_length_mm": 400, "max_cooler_height_mm": 170,
    },
    "COOLER": {"socket_support": ["AM5", "LGA1700"], "height_mm": 158, "tdp_rating_w": 180},
}


class CompatibilityTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.vendor = self.make_vendor()
        for slug in set(SLOT_CATEGORY_SLUGS.values()):
            self.make_category(slug)
        seed_standard_rules()
        self.parts = {slot: self.part(slot) for slot in SPECS}
        self.slots = {slot: str(part.pk) for slot, part in self.parts.items()}

    def part(self, slot, price=1000, **specs):
        return self.make_product(
            self.vendor, SLOT_CATEGORY_SLUGS[slot], price, specs={**SPECS.get(slot, {}), **specs},
        )

    def check(self, **changes) -> dict:
        slots = {**self.slots, **{slot: str(part.pk) for slot, part in changes.items()}}
        return self.ok(self.anonymous.post(CHECK, {"slots": slots}))

    def problems(self, **changes) -> dict:
        return {
            row["rule_name"]: row["status"]
            for row in self.check(**changes)["results"] if row["status"] != "OK"
        }

    def test_a_matching_build_has_no_problems(self):
        self.assertEqual(self.problems(), {})

    def test_each_mismatch_is_found(self):
        cases = {
            "CPU_MOBO_SOCKET_MATCH": ("ERROR", {"MOBO": self.part("MOBO", socket="LGA1851")}),
            "RAM_MOBO_GENERATION": ("ERROR", {"MOBO": self.part("MOBO", ram_type=["DDR4"])}),
            "RAM_CPU_GENERATION": (
                "ERROR", {"CPU": self.part("CPU", supported_memory_type=["DDR4"])},
            ),
            "RAM_SPEED_MOBO_MAX": ("WARNING", {"RAM_1": self.part("RAM_1", speed_mhz=8000)}),
            "MOBO_CASE_FORM_FACTOR": ("ERROR", {"MOBO": self.part("MOBO", form_factor="EATX")}),
            "GPU_CASE_LENGTH": ("ERROR", {"GPU": self.part("GPU", length_mm=401)}),
            "COOLER_CASE_HEIGHT": ("ERROR", {"COOLER": self.part("COOLER", height_mm=171)}),
            "COOLER_CPU_SOCKET": ("ERROR", {"COOLER": self.part("COOLER", socket_support=["AM4"])}),
            "CPU_TDP_COOLER_RATING": ("WARNING", {"COOLER": self.part("COOLER", tdp_rating_w=95)}),
            "PSU_POWER_CHECK": ("ERROR", {"PSU": self.part("PSU", wattage="650 W")}),
        }
        for rule, (status, change) in cases.items():
            with self.subTest(rule):
                self.assertEqual(self.problems(**change), {rule: status})

    def test_the_second_ram_slot_counts(self):
        ddr4 = self.part("RAM_1", type="DDR4", capacity_gb=16)
        self.assertEqual(
            self.problems(RAM_2=ddr4),
            {"RAM_MOBO_GENERATION": "ERROR", "RAM_CPU_GENERATION": "ERROR"},
        )
        # 64 GB in each slot is over the board's 96 GB.
        self.assertEqual(
            self.problems(RAM_2=self.part("RAM_1")), {"RAM_TOTAL_MOBO_MAX": "WARNING"},
        )

    def test_a_missing_spec_is_not_a_mismatch(self):
        bare = self.make_product(self.vendor, "gpu", specs={"tdp_w": 100})
        self.assertEqual(self.problems(GPU=bare), {"GPU_CASE_LENGTH": "INFO"})

    def test_wattage_adds_up(self):
        wattage = self.check()["wattage"]
        # CPU 120 + GPU 450 + 50 for the system + 5 for one RAM slot.
        self.assertEqual((wattage["estimated_tdp"], wattage["status"]), ("625", "warning"))

    def test_numbers_are_read_from_free_text(self):
        for text, number in (("650 W", 650), ("DDR5-6000", 6000), ("1,200", 1200), ("4.5", 4.5)):
            self.assertEqual(float(_number(text)), number)
        self.assertIsNone(_number("DDR5"))

    def test_parts_lists_leave_out_what_does_not_fit(self):
        short_case = self.part("CASE", max_gpu_length_mm=300)
        url = f"{API}/compatibility/products/CASE/"
        self.assertEqual(len(self.rows(self.anonymous.get(url))), 2)
        fitting = self.rows(self.anonymous.get(f"{url}?gpu_id={self.slots['GPU']}"))
        self.assertNotIn(str(short_case.pk), [row["id"] for row in fitting])
        self.fails(self.anonymous.get(f"{url}?gpu_id=garbage"), 400)
        self.fails(self.anonymous.get(f"{API}/compatibility/products/TOASTER/"), 404)

    def test_a_part_must_go_in_its_own_slot(self):
        self.fails(self.anonymous.post(CHECK, {"slots": {"GPU": self.slots["CPU"]}}), 400)

    def test_saving_sharing_and_deleting_a_build(self):
        owner = self.client_for(self.make_user())
        stranger = self.client_for(self.make_user())
        build = self.ok(owner.post(BUILDS, {"name": "Mine", "slots": self.slots}), 201)
        self.assertEqual((build["status"], build["total_price"]), ("COMPLETE", "7000.00"))
        url, share = f"{BUILDS}{build['id']}/", f"{BUILDS}share/{build['share_token']}/"
        self.fails(stranger.get(url), 403)
        self.fails(self.anonymous.get(share), 403)
        self.ok(owner.patch(url, {"is_public": True}))
        self.assertEqual(self.ok(self.anonymous.get(share))["slots"]["CPU"]["id"], self.slots["CPU"])
        changed = self.ok(owner.patch(url, {"slots": {"CPU": self.slots["CPU"]}}))
        self.assertEqual((changed["status"], changed["is_public"]), ("DRAFT", True))
        self.assertEqual(self.ok(owner.delete(url))["id"], build["id"])

    def test_a_saved_part_may_go_off_sale(self):
        owner = self.client_for(self.make_user())
        build = self.ok(owner.post(BUILDS, {"name": "Mine", "slots": self.slots}), 201)
        self.parts["GPU"].status = ProductStatus.PAUSED
        self.parts["GPU"].save()
        self.ok(owner.patch(f"{BUILDS}{build['id']}/", {"slots": self.slots}))
        self.fails(owner.post(BUILDS, {"name": "New", "slots": self.slots}), 400)

    def test_admins_manage_rules(self):
        admin = self.client_for(self.make_admin())
        rules = self.rows(admin.get(f"{API}/compatibility/rules/"))
        url = f"{API}/compatibility/rules/{rules[0]['id']}/"
        self.ok(admin.patch(url, {"is_active": False}))
        # Switched off, but still there to switch on again.
        self.assertFalse(self.ok(admin.get(url))["is_active"])
        self.fails(self.anonymous.get(url), 401)

    # -- shopping with a build in mind ------------------------------------
    def fit(self, slots, *products) -> dict:
        data = self.ok(self.anonymous.post(f"{API}/compatibility/fit/", {
            "slots": slots, "products": [str(product.pk) for product in products],
        }))
        return {key: verdict["status"] for key, verdict in data.items()}

    def test_products_are_judged_against_the_build(self):
        intel, small = self.part("MOBO", socket="LGA1851"), self.part("MOBO", max_ram_gb=32)
        build = {"CPU": self.slots["CPU"], "RAM_1": self.slots["RAM_1"]}
        self.assertEqual(self.fit(build, self.parts["MOBO"], intel, small), {
            self.slots["MOBO"]: "OK", str(intel.pk): "ERROR", str(small.pk): "WARNING",
        })

    def test_no_verdict_without_something_to_compare(self):
        mouse = self.make_product(self.vendor, "mouse")
        self.assertEqual(self.fit({}, self.parts["MOBO"]), {})
        self.assertEqual(self.fit({"CASE": self.slots["CASE"]}, self.parts["RAM_1"], mouse), {})

    def test_a_second_ram_kit_goes_in_the_free_slot(self):
        """64 + 64 GB is more than the board's 96 GB."""
        build = {"MOBO": self.slots["MOBO"], "RAM_1": self.slots["RAM_1"]}
        kit = self.part("RAM_1")
        self.assertEqual(self.fit(build, kit), {str(kit.pk): "WARNING"})
        # With both slots taken it would replace the first one instead.
        full = {**build, "RAM_2": str(self.part("RAM_1", capacity_gb=16).pk)}
        self.assertEqual(self.fit(full, kit), {str(kit.pk): "OK"})

    def test_the_shop_can_hide_what_does_not_fit(self):
        intel = self.part("MOBO", socket="LGA1851")
        url = f"{API}/products/?category=motherboard"

        def found(query):
            return {row["id"] for row in self.rows(self.anonymous.get(url + query))}

        self.assertEqual(found(""), {self.slots["MOBO"], str(intel.pk)})
        self.assertEqual(found(f"&fits={self.slots['CPU']},{self.slots['CASE']}"), {self.slots["MOBO"]})
        self.assertEqual(found(f"&fits={self.make_product(self.vendor, 'mouse').pk}"), found(""))
        self.fails(self.anonymous.get(f"{url}&fits=abc"), 400)

    def test_too_many_products_at_once_are_refused(self):
        body = {"slots": {}, "products": [self.slots["CPU"]] * 61}
        self.fails(self.anonymous.post(f"{API}/compatibility/fit/", body), 400)
