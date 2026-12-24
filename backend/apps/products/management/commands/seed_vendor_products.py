"""``python manage.py seed_vendor_products`` -- seed product listings for a
specific vendor (by default the first one ``seed_data`` creates) with realistic
catalog data + generated placeholder images.

Designed for Module 13 / demo / staging use. Never touches the global
``seed_data`` dataset; this command is fully isolated so you can run it
or not without affecting any other seed.

Idempotent. Re-running is safe: every product uses
``get_or_create(slug=...)`` keyed on a stable slug, and images are
created only if the product has none.

Image policy
------------
This command generates **placeholder PNGs** using PIL (gradient + brand
+ product name overlay). They are visually distinct per product so the
storefront renders correctly out of the box. To replace them with real
photos, use the vendor dashboard's product-edit page (image upload),
or a future ``swap_images.py`` helper.

Usage
-----
::

    python manage.py seed_vendor_products
    python manage.py seed_vendor_products --email store@example.com
    python manage.py seed_vendor_products --batch cpu,gpu,motherboard
    python manage.py seed_vendor_products --dry-run
"""
from __future__ import annotations

import hashlib
import io
import random
import re
import ssl
import time
import urllib.parse
import urllib.request
from collections import Counter
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.text import slugify
from PIL import Image, ImageDraw, ImageFilter

from apps.accounts.models import VendorProfile
from apps.brands.models import Brand
from apps.categories.models import Category
from apps.products.models import Product, ProductImage, ProductStatus
from apps.products.services import ProductService

User = get_user_model()

DEFAULT_EMAIL = "contact@technovabd.com"  # seeded by ``seed_data``

BDT_PER_USD = 120
"""The catalog below lists US prices; the shop sells in taka."""

# Brands whose name isn't simply their slug in title case.
BRAND_NAMES = {
    "amd": "AMD", "asrock": "ASRock", "asus": "ASUS", "be-quiet": "be quiet!",
    "benq": "BenQ", "cablemod": "CableMod", "evga": "EVGA", "gskill": "G.Skill",
    "hyperx": "HyperX", "lg": "LG", "msi": "MSI", "nvidia": "NVIDIA", "nzxt": "NZXT",
    "steelseries": "SteelSeries", "teamgroup": "TEAMGROUP", "tp-link": "TP-Link",
}


def _taka(usd: Decimal) -> Decimal:
    """Convert a US price, rounded to the nearest 100 taka."""
    return (usd * BDT_PER_USD / 100).quantize(Decimal("1")) * 100


# ===========================================================================
# Catalog data
# ===========================================================================
# Each entry: (category_slug, brand_slug, name, base_price, specs,
#              short_description, stock, is_featured, weight_kg, warranty)
# Specs MUST be a subset of the category's `spec_template` keys
# (validated by ProductService.create).
# ===========================================================================

CATALOG: list[dict] = [
    # ---------------------------------------------------------------- CPU --
    {
        "category": "cpu", "brand": "intel",
        "name": "Intel Core i9-14900K Desktop Processor",
        "base_price": Decimal("589.00"),
        "specs": {
            "socket": "LGA1700", "cores": 24, "threads": 32,
            "base_clock_ghz": 3.2, "boost_clock_ghz": 6.0,
            "tdp_w": 125, "architecture": "Raptor Lake Refresh",
            "igpu": True,
        },
        "short_description": "24-core (8P+16E) flagship Raptor Lake CPU, 6.0 GHz boost, unlocked for overclocking.",
        "stock": 18, "weight_kg": 0.06, "warranty_months": 36,
    },
    {
        "category": "cpu", "brand": "intel",
        "name": "Intel Core i7-14700K Desktop Processor",
        "base_price": Decimal("399.00"),
        "specs": {
            "socket": "LGA1700", "cores": 20, "threads": 28,
            "base_clock_ghz": 3.4, "boost_clock_ghz": 5.6,
            "tdp_w": 125, "architecture": "Raptor Lake Refresh",
            "igpu": True,
        },
        "short_description": "20-core (8P+12E) high-end gaming CPU, 5.6 GHz boost, excellent price-to-performance.",
        "stock": 24, "weight_kg": 0.06, "warranty_months": 36,
    },
    {
        "category": "cpu", "brand": "intel",
        "name": "Intel Core i5-14600K Desktop Processor",
        "base_price": Decimal("319.00"),
        "specs": {
            "socket": "LGA1700", "cores": 14, "threads": 20,
            "base_clock_ghz": 3.5, "boost_clock_ghz": 5.3,
            "tdp_w": 125, "architecture": "Raptor Lake Refresh",
            "igpu": True,
        },
        "short_description": "14-core (6P+8E) mainstream gaming sweet spot, 5.3 GHz boost.",
        "stock": 30, "weight_kg": 0.06, "warranty_months": 36,
    },
    {
        "category": "cpu", "brand": "amd",
        "name": "AMD Ryzen 9 7950X3D Desktop Processor",
        "base_price": Decimal("699.00"),
        "specs": {
            "socket": "AM5", "cores": 16, "threads": 32,
            "base_clock_ghz": 4.2, "boost_clock_ghz": 5.7,
            "tdp_w": 120, "architecture": "Zen 4 3D V-Cache",
            "igpu": True,
        },
        "short_description": "16-core Zen 4 with 128MB 3D V-Cache; elite gaming + productivity hybrid.",
        "stock": 12, "weight_kg": 0.06, "warranty_months": 36,
    },
    {
        "category": "cpu", "brand": "amd",
        "name": "AMD Ryzen 7 7800X3D Desktop Processor",
        "base_price": Decimal("439.00"),
        "specs": {
            "socket": "AM5", "cores": 8, "threads": 16,
            "base_clock_ghz": 4.2, "boost_clock_ghz": 5.0,
            "tdp_w": 120, "architecture": "Zen 4 3D V-Cache",
            "igpu": True,
        },
        "short_description": "8-core Zen 4 with 3D V-Cache; widely regarded as the best gaming CPU of its generation.",
        "stock": 22, "weight_kg": 0.06, "warranty_months": 36,
    },

    # --------------------------------------------------------------- GPU --
    {
        "category": "gpu", "brand": "nvidia",
        "name": "NVIDIA GeForce RTX 4090 Founders Edition 24GB",
        "base_price": Decimal("1799.00"),
        "specs": {
            "vram_gb": 24, "memory_type": "GDDR6X", "tdp_w": 450,
            "length_mm": 304, "power_connectors": "1x 16-pin (12VHPWR)",
            "slot_width": 3,
        },
        "short_description": "Flagship Ada Lovelace GPU, 24GB GDDR6X, 4K ultra with ray tracing at high refresh.",
        "stock": 6, "weight_kg": 2.2, "warranty_months": 36,
    },
    {
        "category": "gpu", "brand": "asus",
        "name": "ASUS TUF Gaming GeForce RTX 4070 Ti SUPER 16GB",
        "base_price": Decimal("849.00"),
        "specs": {
            "vram_gb": 16, "memory_type": "GDDR6X", "tdp_w": 285,
            "length_mm": 306, "power_connectors": "1x 16-pin (12VHPWR)",
            "slot_width": 3.25,
        },
        "short_description": "16GB GDDR6X, factory overclocked, military-grade capacitors; 1440p flagship killer.",
        "stock": 14, "weight_kg": 1.6, "warranty_months": 36,
    },
    {
        "category": "gpu", "brand": "msi",
        "name": "MSI Ventus 3X OC GeForce RTX 4060 8GB",
        "base_price": Decimal("329.00"),
        "specs": {
            "vram_gb": 8, "memory_type": "GDDR6", "tdp_w": 115,
            "length_mm": 308, "power_connectors": "1x 8-pin",
            "slot_width": 2.5,
        },
        "short_description": "DLSS 3 frame generation, 8GB GDDR6, 1080p ultra / 1440p high; efficient 115W TDP.",
        "stock": 28, "weight_kg": 0.9, "warranty_months": 36,
    },
    {
        "category": "gpu", "brand": "sapphire",
        "name": "Sapphire Nitro+ Radeon RX 7900 XTX Vapor-X 24GB",
        "base_price": Decimal("999.00"),
        "specs": {
            "vram_gb": 24, "memory_type": "GDDR6", "tdp_w": 420,
            "length_mm": 320, "power_connectors": "3x 8-pin",
            "slot_width": 3.5,
        },
        "short_description": "24GB GDDR6 RDNA 3 flagship with vapor-chamber cooling; unmatched rasterization at 4K.",
        "stock": 9, "weight_kg": 1.9, "warranty_months": 36,
    },
    {
        "category": "gpu", "brand": "gigabyte",
        "name": "Gigabyte Eagle Radeon RX 7800 XT 16GB",
        "base_price": Decimal("499.00"),
        "specs": {
            "vram_gb": 16, "memory_type": "GDDR6", "tdp_w": 263,
            "length_mm": 292, "power_connectors": "2x 8-pin",
            "slot_width": 2.5,
        },
        "short_description": "16GB GDDR6 RDNA 3, excellent 1440p value play; triple-fan WindForce cooling.",
        "stock": 16, "weight_kg": 1.3, "warranty_months": 36,
    },

    # ------------------------------------------------------- Motherboard --
    {
        "category": "motherboard", "brand": "asus",
        "name": "ASUS ROG Strix Z790-E Gaming WiFi Motherboard",
        "base_price": Decimal("479.00"),
        "specs": {
            "socket": "LGA1700", "chipset": "Intel Z790",
            "form_factor": "ATX", "ram_slots": 4, "ram_type": ["DDR5"],
            "max_ram_gb": 128, "max_ram_speed_mhz": 8000,
            "pcie_slots": 4, "m2_slots": 5,
        },
        "short_description": "ASUS ROG flagship Z790 ATX: DDR5-8000, 5x M.2, WiFi 6E, Thunderbolt 4.",
        "stock": 11, "weight_kg": 1.8, "warranty_months": 36,
    },
    {
        "category": "motherboard", "brand": "msi",
        "name": "MSI MAG B650 Tomahawk WiFi Motherboard",
        "base_price": Decimal("229.00"),
        "specs": {
            "socket": "AM5", "chipset": "AMD B650",
            "form_factor": "ATX", "ram_slots": 4, "ram_type": ["DDR5"],
            "max_ram_gb": 128, "max_ram_speed_mhz": 6000,
            "pcie_slots": 3, "m2_slots": 3,
        },
        "short_description": "Mid-range AM5 workhorse; 12+2+1 phase VRM, PCIe 4.0, WiFi 6E, USB 3.2 Gen 2.",
        "stock": 19, "weight_kg": 1.5, "warranty_months": 36,
    },
    {
        "category": "motherboard", "brand": "gigabyte",
        "name": "Gigabyte X670E AORUS Master Motherboard",
        "base_price": Decimal("499.00"),
        "specs": {
            "socket": "AM5", "chipset": "AMD X670E",
            "form_factor": "EATX", "ram_slots": 4, "ram_type": ["DDR5"],
            "max_ram_gb": 192, "max_ram_speed_mhz": 8000,
            "pcie_slots": 5, "m2_slots": 4,
        },
        "short_description": "X670E EATX flagship: DDR5-8000, 18+2+2 phase VRM, PCIe 5.0 GPU + M.2, 10GbE.",
        "stock": 7, "weight_kg": 2.1, "warranty_months": 36,
    },
    {
        "category": "motherboard", "brand": "asus",
        "name": "ASUS TUF Gaming B650-Plus WiFi Motherboard",
        "base_price": Decimal("219.00"),
        "specs": {
            "socket": "AM5", "chipset": "AMD B650",
            "form_factor": "ATX", "ram_slots": 4, "ram_type": ["DDR5"],
            "max_ram_gb": 128, "max_ram_speed_mhz": 6400,
            "pcie_slots": 3, "m2_slots": 3,
        },
        "short_description": "TUF-grade durability with military components; reliable AM5 mainboard for the mid-range.",
        "stock": 22, "weight_kg": 1.4, "warranty_months": 36,
    },
    {
        "category": "motherboard", "brand": "asrock",
        "name": "ASRock X670E PG-ITX/TB4 Mini-ITX Motherboard",
        "base_price": Decimal("449.00"),
        "specs": {
            "socket": "AM5", "chipset": "AMD X670E",
            "form_factor": "Mini-ITX", "ram_slots": 2, "ram_type": ["DDR5"],
            "max_ram_gb": 96, "max_ram_speed_mhz": 8000,
            "pcie_slots": 1, "m2_slots": 2,
        },
        "short_description": "SFF powerhouse: X670E ITX, Thunderbolt 4, DDR5-8000; built for high-end compact builds.",
        "stock": 8, "weight_kg": 1.1, "warranty_months": 36,
    },

    # ---------------------------------------------------------------- RAM --
    {
        "category": "ram", "brand": "corsair",
        "name": "Corsair Vengeance RGB 32GB (2x16GB) DDR5-6000 CL30",
        "base_price": Decimal("134.00"),
        "specs": {
            "capacity_gb": 32, "speed_mhz": 6000, "type": "DDR5",
            "form_factor": "DIMM", "cas_latency": "CL30",
        },
        "short_description": "Optimized for AMD EXPO / Intel XMP, dynamic 10-zone RGB, anodized aluminum heatspreader.",
        "stock": 35, "weight_kg": 0.15, "warranty_months": 60,
    },
    {
        "category": "ram", "brand": "gskill",
        "name": "G.SKILL Trident Z5 RGB 32GB (2x16GB) DDR5-6400 CL32",
        "base_price": Decimal("159.00"),
        "specs": {
            "capacity_gb": 32, "speed_mhz": 6400, "type": "DDR5",
            "form_factor": "DIMM", "cas_latency": "CL32",
        },
        "short_description": "Flagship DDR5-6400 with hair-line brushed aluminum + RGB bar; Intel XMP 3.0 certified.",
        "stock": 20, "weight_kg": 0.18, "warranty_months": 60,
    },
    {
        "category": "ram", "brand": "kingston",
        "name": "Kingston FURY Beast 32GB (2x16GB) DDR5-5600 CL36",
        "base_price": Decimal("109.00"),
        "specs": {
            "capacity_gb": 32, "speed_mhz": 5600, "type": "DDR5",
            "form_factor": "DIMM", "cas_latency": "CL36",
        },
        "short_description": "Plug-N-Play DDR5-5600; low-profile heat spreader for big air coolers.",
        "stock": 40, "weight_kg": 0.13, "warranty_months": 60,
    },
    {
        "category": "ram", "brand": "corsair",
        "name": "Corsair Dominator Platinum RGB 32GB (2x16GB) DDR5-7200",
        "base_price": Decimal("299.00"),
        "specs": {
            "capacity_gb": 32, "speed_mhz": 7200, "type": "DDR5",
            "form_factor": "DIMM", "cas_latency": "CL34",
        },
        "short_description": "DHX cooling + patented DHX caps; ultimate DDR5 speed bin for benchmarks & overclocking.",
        "stock": 8, "weight_kg": 0.22, "warranty_months": 60,
    },
    {
        "category": "ram", "brand": "teamgroup",
        "name": "TeamGroup T-Force Delta RGB 32GB (2x16GB) DDR5-6000 CL30",
        "base_price": Decimal("124.00"),
        "specs": {
            "capacity_gb": 32, "speed_mhz": 6000, "type": "DDR5",
            "form_factor": "DIMM", "cas_latency": "CL30",
        },
        "short_description": "Value-priced DDR5-6000 with wide-angled 120° RGB bar; XMP/EXPO ready.",
        "stock": 28, "weight_kg": 0.14, "warranty_months": 60,
    },

    # ---------------------------------------------------------------- SSD --
    {
        "category": "ssd", "brand": "samsung",
        "name": "Samsung 990 PRO 2TB PCIe 4.0 NVMe M.2 SSD",
        "base_price": Decimal("189.00"),
        "specs": {
            "capacity_gb": 2000, "interface": "PCIe 4.0 x4 NVMe",
            "form_factor": "M.2 2280", "read_mbps": 7450, "write_mbps": 6900,
        },
        "short_description": "Samsung's top-tier PCIe 4.0 SSD: 7,450 / 6,900 MB/s, ideal for PS5 / content creation.",
        "stock": 22, "weight_kg": 0.03, "warranty_months": 60,
    },
    {
        "category": "ssd", "brand": "western-digital",
        "name": "WD_BLACK SN850X 1TB PCIe 4.0 NVMe M.2 SSD",
        "base_price": Decimal("129.00"),
        "specs": {
            "capacity_gb": 1000, "interface": "PCIe 4.0 x4 NVMe",
            "form_factor": "M.2 2280", "read_mbps": 7300, "write_mbps": 6300,
        },
        "short_description": "WD_BLACK gaming SSD with Game Mode 2.0; pre-optimized for DirectStorage workloads.",
        "stock": 30, "weight_kg": 0.03, "warranty_months": 60,
    },
    {
        "category": "ssd", "brand": "crucial",
        "name": "Crucial T700 2TB PCIe 5.0 NVMe M.2 SSD",
        "base_price": Decimal("349.00"),
        "specs": {
            "capacity_gb": 2000, "interface": "PCIe 5.0 x4 NVMe",
            "form_factor": "M.2 2280", "read_mbps": 12400, "write_mbps": 11800,
        },
        "short_description": "Cutting-edge PCIe 5.0: up to 12,400 MB/s sequential read; future-proof for AI / 8K workflows.",
        "stock": 8, "weight_kg": 0.03, "warranty_months": 60,
    },
    {
        "category": "ssd", "brand": "kingston",
        "name": "Kingston KC3000 1TB PCIe 4.0 NVMe M.2 SSD",
        "base_price": Decimal("119.00"),
        "specs": {
            "capacity_gb": 1000, "interface": "PCIe 4.0 x4 NVMe",
            "form_factor": "M.2 2280", "read_mbps": 7000, "write_mbps": 6000,
        },
        "short_description": "Graphene-aluminum heatsink bundled; consistent sustained-write performance for creators.",
        "stock": 26, "weight_kg": 0.03, "warranty_months": 60,
    },
    {
        "category": "ssd", "brand": "seagate",
        "name": "Seagate FireCuda 530 1TB PCIe 4.0 NVMe M.2 SSD",
        "base_price": Decimal("139.00"),
        "specs": {
            "capacity_gb": 1000, "interface": "PCIe 4.0 x4 NVMe",
            "form_factor": "M.2 2280", "read_mbps": 7300, "write_mbps": 6000,
        },
        "short_description": "Validated for PS5; Seagate's gaming-tier endurance with 640 TBW and Rescue data recovery.",
        "stock": 18, "weight_kg": 0.03, "warranty_months": 60,
    },

    # ----------------------------------------------------------------- HDD --
    {
        "category": "hdd", "brand": "seagate",
        "name": "Seagate IronWolf 8TB NAS Internal Hard Drive",
        "base_price": Decimal("179.00"),
        "specs": {
            "capacity_gb": 8000, "rpm": 7200, "interface": "SATA 6 Gb/s", "cache_mb": 256,
        },
        "short_description": "NAS-optimized HDD with AgileArray firmware, RV sensors, and 180 TB/yr workload rating.",
        "stock": 14, "weight_kg": 0.72, "warranty_months": 36,
    },
    {
        "category": "hdd", "brand": "seagate",
        "name": "Seagate Exos 16TB Enterprise 3.5\" HDD",
        "base_price": Decimal("289.00"),
        "specs": {
            "capacity_gb": 16000, "rpm": 7200, "interface": "SATA 6 Gb/s", "cache_mb": 256,
        },
        "short_description": "Hyperscale-class helium-drive enterprise HDD; 550 TB/yr workload, 2.5M-hour MTBF.",
        "stock": 8, "weight_kg": 0.69, "warranty_months": 60,
    },
    {
        "category": "hdd", "brand": "western-digital",
        "name": "WD_BLACK 8TB 3.5\" Gaming Internal Hard Drive",
        "base_price": Decimal("199.00"),
        "specs": {
            "capacity_gb": 8000, "rpm": 7200, "interface": "SATA 6 Gb/s", "cache_mb": 256,
        },
        "short_description": "Performance gaming HDD with StableTrac + Dynamic Cache; ideal large-library game storage.",
        "stock": 18, "weight_kg": 0.72, "warranty_months": 60,
    },
    {
        "category": "hdd", "brand": "western-digital",
        "name": "WD Blue 4TB 3.5\" Desktop Internal Hard Drive",
        "base_price": Decimal("79.00"),
        "specs": {
            "capacity_gb": 4000, "rpm": 5400, "interface": "SATA 6 Gb/s", "cache_mb": 256,
        },
        "short_description": "Everyday-compute desktop HDD; quiet operation, low power, NoTouch ramp-load tech.",
        "stock": 32, "weight_kg": 0.64, "warranty_months": 24,
    },
    {
        "category": "hdd", "brand": "seagate",
        "name": "Seagate Barracuda 2TB 3.5\" Desktop HDD",
        "base_price": Decimal("59.00"),
        "specs": {
            "capacity_gb": 2000, "rpm": 7200, "interface": "SATA 6 Gb/s", "cache_mb": 256,
        },
        "short_description": "Mainstream SATA desktop drive; dependable secondary storage for builds and upgrades.",
        "stock": 40, "weight_kg": 0.62, "warranty_months": 24,
    },

    # ---------------------------------------------------------- Power Supply --
    {
        "category": "power-supply", "brand": "corsair",
        "name": "Corsair RM850x 850W 80+ Gold Fully Modular PSU",
        "base_price": Decimal("149.00"),
        "specs": {
            "wattage": 850, "efficiency_rating": "80+ Gold", "modular": "Fully Modular",
        },
        "short_description": "Gold-rated quiet PSU with magnetic levitation fan; ideal for high-end single-GPU builds.",
        "stock": 20, "weight_kg": 1.65, "warranty_months": 120,
    },
    {
        "category": "power-supply", "brand": "seasonic",
        "name": "Seasonic Focus GX-750 750W 80+ Gold Modular PSU",
        "base_price": Decimal("129.00"),
        "specs": {
            "wattage": 750, "efficiency_rating": "80+ Gold", "modular": "Fully Modular",
        },
        "short_description": "Compact 140mm depth, Fluid Dynamic Bearing fan, premium Japanese capacitors.",
        "stock": 22, "weight_kg": 1.55, "warranty_months": 120,
    },
    {
        "category": "power-supply", "brand": "evga",
        "name": "EVGA SuperNOVA 850 G7 850W 80+ Gold Modular PSU",
        "base_price": Decimal("139.00"),
        "specs": {
            "wattage": 850, "efficiency_rating": "80+ Gold", "modular": "Fully Modular",
        },
        "short_description": "LLC + DC-DC topology in a 130mm-short chassis; HDB fan with ECO mode for silent idle.",
        "stock": 16, "weight_kg": 1.59, "warranty_months": 120,
    },
    {
        "category": "power-supply", "brand": "be-quiet",
        "name": "be quiet! Straight Power 12 1000W 80+ Platinum PSU",
        "base_price": Decimal("219.00"),
        "specs": {
            "wattage": 1000, "efficiency_rating": "80+ Platinum", "modular": "Fully Modular",
        },
        "short_description": "Platinum efficiency with silent 135mm FDB fan; future-proof for RTX 4080-class GPUs.",
        "stock": 12, "weight_kg": 1.85, "warranty_months": 120,
    },
    {
        "category": "power-supply", "brand": "thermaltake",
        "name": "Thermaltake Toughpower GF3 1200W 80+ Gold PSU",
        "base_price": Decimal("249.00"),
        "specs": {
            "wattage": 1200, "efficiency_rating": "80+ Gold", "modular": "Fully Modular",
        },
        "short_description": "Native 12VHPWR 600W cable for RTX 4090; 140mm hydraulic-bearing silent fan.",
        "stock": 10, "weight_kg": 2.10, "warranty_months": 120,
    },

    # ----------------------------------------------------------- CPU Cooler --
    {
        "category": "cpu-cooler", "brand": "noctua",
        "name": "Noctua NH-D15 chromax.black Dual-Tower CPU Cooler",
        "base_price": Decimal("129.00"),
        "specs": {
            "socket_support": ["LGA1700", "AM5", "AM4"],
            "tdp_rating_w": 250, "cooler_type": "Air",
            "fan_size_mm": 140, "height_mm": 165,
        },
        "short_description": "Reference-class air cooler; all-black chromax edition, 6 heatpipes, dual NF-A15 fans.",
        "stock": 16, "weight_kg": 1.32, "warranty_months": 72,
    },
    {
        "category": "cpu-cooler", "brand": "deepcool",
        "name": "DeepCool AK620 Dual-Tower CPU Air Cooler",
        "base_price": Decimal("65.00"),
        "specs": {
            "socket_support": ["LGA1700", "AM5", "AM4"],
            "tdp_rating_w": 260, "cooler_type": "Air",
            "fan_size_mm": 120, "height_mm": 160,
        },
        "short_description": "260W TDP class; 6 copper heatpipes, dual PWM fans, near-silent at 28 dBA max.",
        "stock": 28, "weight_kg": 1.20, "warranty_months": 36,
    },
    {
        "category": "cpu-cooler", "brand": "corsair",
        "name": "Corsair iCUE H150i Elite Capellix XT 360mm AIO",
        "base_price": Decimal("249.00"),
        "specs": {
            "socket_support": ["LGA1700", "AM5", "AM4"],
            "tdp_rating_w": 360, "cooler_type": "AIO Liquid",
            "fan_size_mm": 120, "height_mm": 360,
        },
        "short_description": "360mm AIO with AF RGB Elite fans + Capellix LEDs; iCUE COMMANDER CORE controller.",
        "stock": 14, "weight_kg": 1.85, "warranty_months": 60,
    },
    {
        "category": "cpu-cooler", "brand": "cooler-master",
        "name": "Cooler Master Hyper 212 Black Edition CPU Cooler",
        "base_price": Decimal("39.00"),
        "specs": {
            "socket_support": ["LGA1700", "AM5", "AM4"],
            "tdp_rating_w": 180, "cooler_type": "Air",
            "fan_size_mm": 120, "height_mm": 158,
        },
        "short_description": "Legendary budget air cooler; black aluminum fins, 4 direct-contact heatpipes.",
        "stock": 35, "weight_kg": 0.78, "warranty_months": 24,
    },
    {
        "category": "cpu-cooler", "brand": "be-quiet",
        "name": "be quiet! Dark Rock Pro 5 Dual-Tower CPU Cooler",
        "base_price": Decimal("89.00"),
        "specs": {
            "socket_support": ["LGA1700", "AM5", "AM4"],
            "tdp_rating_w": 300, "cooler_type": "Air",
            "fan_size_mm": 120, "height_mm": 168,
        },
        "short_description": "Silent 24.3 dBA max, 7 heatpipes, front Silent Wings 4 + rear Silent Wings 4 fan.",
        "stock": 12, "weight_kg": 1.30, "warranty_months": 36,
    },

    # -------------------------------------------------------------- PC Case --
    {
        "category": "pc-case", "brand": "nzxt",
        "name": "NZXT H7 Flow Mid-Tower ATX Case",
        "base_price": Decimal("129.00"),
        "specs": {
            "form_factors_supported": ["ATX", "mATX", "ITX"],
            "max_gpu_length_mm": 400, "max_cooler_height_mm": 185,
            "drive_bays": {"2.5in": 2, "3.5in": 2},
        },
        "short_description": "Perforated front panel for max airflow; tempered glass, 2 included 140mm fans.",
        "stock": 12, "weight_kg": 8.5, "warranty_months": 24,
    },
    {
        "category": "pc-case", "brand": "fractal-design",
        "name": "Fractal Design Meshify 2 Compact Mid-Tower Case",
        "base_price": Decimal("109.00"),
        "specs": {
            "form_factors_supported": ["ATX", "mATX", "ITX"],
            "max_gpu_length_mm": 360, "max_cooler_height_mm": 169,
            "drive_bays": {"2.5in": 4, "3.5in": 2},
        },
        "short_description": "Iconic angular mesh front; open interior, Nexus 9P fan hub, Type-C front I/O.",
        "stock": 14, "weight_kg": 8.4, "warranty_months": 24,
    },
    {
        "category": "pc-case", "brand": "lian-li",
        "name": "Lian Li O11 Dynamic EVO Mid-Tower Case",
        "base_price": Decimal("179.00"),
        "specs": {
            "form_factors_supported": ["E-ATX", "ATX", "mATX", "ITX"],
            "max_gpu_length_mm": 422, "max_cooler_height_mm": 167,
            "drive_bays": {"2.5in": 4, "3.5in": 2},
        },
        "short_description": "Dual-chamber showcase chassis; reversible motherboard tray, fits 420mm AIO top or side.",
        "stock": 10, "weight_kg": 12.6, "warranty_months": 24,
    },
    {
        "category": "pc-case", "brand": "phanteks",
        "name": "Phanteks Eclipse G360A Mid-Tower Case",
        "base_price": Decimal("89.00"),
        "specs": {
            "form_factors_supported": ["ATX", "mATX", "ITX"],
            "max_gpu_length_mm": 380, "max_cooler_height_mm": 163,
            "drive_bays": {"2.5in": 2, "3.5in": 2},
        },
        "short_description": "D-RGB strip + mesh front; 3x 120mm D-RGB PWM fans preinstalled out of the box.",
        "stock": 18, "weight_kg": 7.4, "warranty_months": 24,
    },
    {
        "category": "pc-case", "brand": "corsair",
        "name": "Corsair 4000D Airflow Mid-Tower ATX Case",
        "base_price": Decimal("104.00"),
        "specs": {
            "form_factors_supported": ["ATX", "mATX", "ITX"],
            "max_gpu_length_mm": 360, "max_cooler_height_mm": 170,
            "drive_bays": {"2.5in": 2, "3.5in": 2},
        },
        "short_description": "High-airflow steel front panel; 2x 120mm AirGuide fans, full-length PSU shroud.",
        "stock": 22, "weight_kg": 7.8, "warranty_months": 24,
    },

    # --------------------------------------------------------------- Monitor --
    {
        "category": "monitor", "brand": "lg",
        "name": "LG UltraGear 27GR95QE-B 27\" 240Hz QHD OLED Gaming Monitor",
        "base_price": Decimal("999.00"),
        "specs": {
            "size_inch": 26.5, "resolution": "2560x1440", "panel_type": "OLED",
            "refresh_rate_hz": 240, "response_time_ms": 0.03,
            "ports": ["HDMI 2.1", "DisplayPort 1.4", "USB-C", "3.5mm"],
        },
        "short_description": "27\" QHD OLED, 240Hz, 0.03ms GtG; HDR400 True Black, NVIDIA G-SYNC Compatible.",
        "stock": 8, "weight_kg": 6.4, "warranty_months": 36,
    },
    {
        "category": "monitor", "brand": "asus",
        "name": "ASUS ROG Swift PG27AQDM 27\" 240Hz QHD OLED Monitor",
        "base_price": Decimal("1099.00"),
        "specs": {
            "size_inch": 26.5, "resolution": "2560x1440", "panel_type": "OLED",
            "refresh_rate_hz": 240, "response_time_ms": 0.03,
            "ports": ["HDMI 2.1", "DisplayPort 1.4", "USB", "3.5mm"],
        },
        "short_description": "Custom heatsink for cooler OLED, 1000-nit peak HDR, smart KVM switch built in.",
        "stock": 6, "weight_kg": 6.7, "warranty_months": 36,
    },
    {
        "category": "monitor", "brand": "samsung",
        "name": "Samsung Odyssey G7 32\" 240Hz QHD Curved Gaming Monitor",
        "base_price": Decimal("649.00"),
        "specs": {
            "size_inch": 32.0, "resolution": "2560x1440", "panel_type": "VA",
            "refresh_rate_hz": 240, "response_time_ms": 1.0,
            "ports": ["HDMI 2.0", "DisplayPort 1.4", "USB", "3.5mm"],
        },
        "short_description": "1000R curved VA panel, 240Hz, 1ms, QLED with HDR600, G-SYNC Compatible.",
        "stock": 12, "weight_kg": 8.2, "warranty_months": 36,
    },
    {
        "category": "monitor", "brand": "lg",
        "name": "LG UltraGear 34GP950G-B 34\" 144Hz UWQHD Nano IPS Monitor",
        "base_price": Decimal("799.00"),
        "specs": {
            "size_inch": 34.0, "resolution": "3440x1440", "panel_type": "Nano IPS",
            "refresh_rate_hz": 144, "response_time_ms": 1.0,
            "ports": ["HDMI 2.1", "DisplayPort 1.4", "USB-C", "USB", "3.5mm"],
        },
        "short_description": "Ultrawide Nano IPS, 1ms GtG, NVIDIA G-SYNC ULTIMATE, HDR600, 1900R curve.",
        "stock": 7, "weight_kg": 9.1, "warranty_months": 36,
    },
    {
        "category": "monitor", "brand": "benq",
        "name": "BenQ MOBIUZ EX2710Q 27\" 165Hz QHD IPS Gaming Monitor",
        "base_price": Decimal("429.00"),
        "specs": {
            "size_inch": 27.0, "resolution": "2560x1440", "panel_type": "IPS",
            "refresh_rate_hz": 165, "response_time_ms": 1.0,
            "ports": ["HDMI 2.0", "DisplayPort 1.4", "USB-C", "USB", "3.5mm"],
        },
        "short_description": "HDRi intelligent HDR, treVolo 2.1 speakers, 1ms MPRT, FreeSync Premium Pro.",
        "stock": 14, "weight_kg": 7.3, "warranty_months": 36,
    },

    # -------------------------------------------------------------- Laptop --
    {
        "category": "laptop", "brand": "asus",
        "name": "ASUS ROG Strix G16 (G614JV-AS73) 16\" Gaming Laptop",
        "base_price": Decimal("1399.00"),
        "specs": {
            "processor_brand": "Intel", "processor_model": "Core i7-13650HX",
            "processor_series": "13th Gen Raptor Lake HX", "cores": 14, "threads": 20,
            "memory_size": "16GB", "memory_type": "DDR5-4800",
            "memory_slot": "2x SO-DIMM", "max_memory_size": "64GB",
            "storage": "1TB PCIe 4.0 NVMe SSD", "storage_slots": "2x M.2 PCIe",
            "screen_size": "16\"", "display_type": "IPS-Level",
            "resolution": "1920x1200 (WUXGA)", "brightness": "250 nits",
            "refresh_rate": "165Hz", "display_touch": False,
            "color_gamut": "100% sRGB", "color_support": "16.7M",
            "gpu_brand": "NVIDIA", "gpu_memory_type": "GDDR6",
            "graphics": "GeForce RTX 4060 Laptop 8GB",
            "keyboard": "Per-key RGB backlit chiclet", "touchpad": "Precision glass",
            "webcam": "720P HD", "built_in_mic": True,
            "audio_technology": "Smart Amp + Dolby Atmos",
            "lan": "2.5G RJ-45", "wifi": "Wi-Fi 6E (802.11ax)",
            "bluetooth": "Bluetooth 5.2", "dp_port": "— (via USB-C)",
            "hdmi": "HDMI 2.1", "usb": "2x USB-A 3.2 Gen 2",
            "type_c": "1x USB-C 3.2 Gen 2 (DP+PD)", "card_reader": "—",
            "power_connector": "Barrel + USB-C PD",
            "operating_system": "Windows 11 Home", "fingerprint": False,
            "special_features": "ROG Intelligent Cooling, MUX Switch, Armoury Crate",
            "color": "Eclipse Gray", "weight_kg": 2.5, "warranty": "1 Year",
        },
        "short_description": "14-core i7-13650HX + RTX 4060 laptop GPU at 140W; 16\" WUXGA 165Hz panel.",
        "stock": 8, "weight_kg": 2.5, "warranty_months": 12,
    },
    {
        "category": "laptop", "brand": "razer",
        "name": "Razer Blade 14 (RZ09-0483) 14\" QHD Gaming Laptop",
        "base_price": Decimal("2499.00"),
        "specs": {
            "processor_brand": "AMD", "processor_model": "Ryzen 9 8945HS",
            "processor_series": "Ryzen 8000 HS", "cores": 8, "threads": 16,
            "npu": "AMD Ryzen AI (XDNA, 39 TOPS)",
            "memory_size": "32GB", "memory_type": "DDR5-5600",
            "memory_slot": "Onboard (dual-channel)", "max_memory_size": "64GB",
            "storage": "1TB PCIe 4.0 NVMe SSD", "storage_slots": "1x M.2 PCIe",
            "screen_size": "14\"", "display_type": "IPS",
            "resolution": "2560x1600 (QHD+)", "brightness": "500 nits",
            "refresh_rate": "240Hz", "display_touch": False,
            "color_gamut": "100% DCI-P3", "color_support": "16.8M",
            "gpu_brand": "NVIDIA", "gpu_memory_type": "GDDR6",
            "graphics": "GeForce RTX 4070 Laptop 8GB",
            "keyboard": "Per-key RGB Chroma", "touchpad": "Precision glass",
            "webcam": "1080P IR (Windows Hello)", "built_in_mic": True,
            "audio_technology": "THX Spatial Audio",
            "lan": "—", "wifi": "Wi-Fi 7 (802.11be)",
            "bluetooth": "Bluetooth 5.4", "dp_port": "— (via USB-C)",
            "hdmi": "HDMI 2.1", "usb": "2x USB-A 3.2 Gen 2",
            "type_c": "1x USB4 (DP+PD)", "card_reader": "—",
            "power_connector": "230W USB-C adapter",
            "operating_system": "Windows 11 Home", "fingerprint": False,
            "special_features": "Vapor chamber cooling, CNC aluminum unibody",
            "color": "Black", "weight_kg": 1.84, "warranty": "1 Year",
        },
        "short_description": "AMD Ryzen 9 AI + RTX 4070 in a 14\" CNC aluminum chassis; 240Hz QHD+ 500-nit panel.",
        "stock": 6, "weight_kg": 1.84, "warranty_months": 12,
    },
    {
        "category": "laptop", "brand": "asus",
        "name": "ASUS ZenBook 14 OLED (UX3405MA) 14\" OLED Ultraportable",
        "base_price": Decimal("1399.00"),
        "specs": {
            "processor_brand": "Intel", "processor_model": "Core Ultra 7 155H",
            "processor_series": "Intel Core Ultra (Meteor Lake)", "cores": 16, "threads": 22,
            "npu": "Intel AI Boost NPU (11 TOPS)",
            "memory_size": "32GB", "memory_type": "LPDDR5x-7467",
            "memory_slot": "Onboard", "max_memory_size": "32GB",
            "storage": "1TB PCIe 4.0 NVMe SSD", "storage_slots": "1x M.2 PCIe",
            "screen_size": "14\"", "display_type": "OLED (ASUS Lumina)",
            "resolution": "2880x1800 (3K)", "brightness": "600 nits HDR peak",
            "refresh_rate": "120Hz", "display_touch": True,
            "color_gamut": "100% DCI-P3, Pantone Validated",
            "color_support": "1.07B (10-bit)",
            "gpu_brand": "Intel", "gpu_memory_type": "Shared",
            "graphics": "Intel Arc integrated GPU",
            "keyboard": "White backlit chiclet", "touchpad": "NumberPad 2.0",
            "webcam": "1080P IR (Windows Hello)", "built_in_mic": True,
            "audio_technology": "Harman Kardon + Dolby Atmos",
            "lan": "—", "wifi": "Wi-Fi 6E (802.11ax)",
            "bluetooth": "Bluetooth 5.3", "dp_port": "— (via USB-C)",
            "hdmi": "HDMI 2.1 (TMDS)", "usb": "1x USB-A 3.2 Gen 2",
            "type_c": "2x Thunderbolt 4 (DP+PD)", "card_reader": "—",
            "power_connector": "USB-C PD 65W",
            "operating_system": "Windows 11 Home", "fingerprint": False,
            "special_features": "MIL-STD-810H, AI noise cancellation",
            "color": "Ponder Blue", "weight_kg": 1.28, "warranty": "1 Year",
        },
        "short_description": "Core Ultra 7 + 3K OLED 120Hz in a 1.28kg ultraportable; Intel AI Boost NPU onboard.",
        "stock": 10, "weight_kg": 1.28, "warranty_months": 12,
    },
    {
        "category": "laptop", "brand": "msi",
        "name": "MSI Stealth 16 Studio (A13VG-208) 16\" QHD+ Creator Laptop",
        "base_price": Decimal("2299.00"),
        "specs": {
            "processor_brand": "Intel", "processor_model": "Core i9-13900H",
            "processor_series": "13th Gen Raptor Lake H", "cores": 14, "threads": 20,
            "memory_size": "32GB", "memory_type": "DDR5-5600",
            "memory_slot": "2x SO-DIMM", "max_memory_size": "64GB",
            "storage": "1TB PCIe 4.0 NVMe SSD", "storage_slots": "2x M.2 PCIe",
            "screen_size": "16\"", "display_type": "IPS-Level (Mini-LED zones)",
            "resolution": "2560x1600 (QHD+)", "brightness": "1000 nits peak HDR",
            "refresh_rate": "240Hz", "display_touch": False,
            "color_gamut": "100% DCI-P3", "color_support": "1.07B (10-bit)",
            "gpu_brand": "NVIDIA", "gpu_memory_type": "GDDR6",
            "graphics": "GeForce RTX 4070 Laptop 8GB (Studio)",
            "keyboard": "Per-key RGB by SteelSeries", "touchpad": "Precision glass",
            "webcam": "1080P IR (Windows Hello)", "built_in_mic": True,
            "audio_technology": "Dynaudio + Nahimic 3",
            "lan": "2.5G RJ-45", "wifi": "Wi-Fi 6E (802.11ax)",
            "bluetooth": "Bluetooth 5.2", "dp_port": "— (via USB-C)",
            "hdmi": "HDMI 2.1", "usb": "2x USB-A 3.2 Gen 2",
            "type_c": "1x Thunderbolt 4 (DP+PD)", "card_reader": "1x SD Express",
            "power_connector": "240W barrel",
            "operating_system": "Windows 11 Pro", "fingerprint": False,
            "special_features": "Vapor chamber, True Pixel Mini-LED, Webcam kill switch",
            "color": "Core Black", "weight_kg": 2.0, "warranty": "1 Year",
        },
        "short_description": "14-core i9 + RTX 4070 (Studio); Mini-LED 240Hz QHD+ for creators and gamers alike.",
        "stock": 5, "weight_kg": 2.0, "warranty_months": 12,
    },
    {
        "category": "laptop", "brand": "acer",
        "name": "Acer Predator Helios 16 (PH16-71-94PP) 16\" Gaming Laptop",
        "base_price": Decimal("1899.00"),
        "specs": {
            "processor_brand": "Intel", "processor_model": "Core i9-14900HX",
            "processor_series": "14th Gen Raptor Lake HX", "cores": 24, "threads": 32,
            "memory_size": "32GB", "memory_type": "DDR5-5600",
            "memory_slot": "2x SO-DIMM", "max_memory_size": "64GB",
            "storage": "1TB PCIe 4.0 NVMe SSD", "storage_slots": "2x M.2 PCIe",
            "screen_size": "16\"", "display_type": "IPS (Mini-LED zones)",
            "resolution": "2560x1600 (WQXGA)", "brightness": "1000 nits peak",
            "refresh_rate": "250Hz", "display_touch": False,
            "color_gamut": "100% DCI-P3", "color_support": "1.07B (10-bit)",
            "gpu_brand": "NVIDIA", "gpu_memory_type": "GDDR6",
            "graphics": "GeForce RTX 4080 Laptop 12GB",
            "keyboard": "Per-key RGB 1.8mm travel", "touchpad": "Precision glass",
            "webcam": "1080P", "built_in_mic": True,
            "audio_technology": "DTS:X Ultra, 6 speakers",
            "lan": "2.5G RJ-45 (Killer)", "wifi": "Wi-Fi 6E (Killer)",
            "bluetooth": "Bluetooth 5.2", "dp_port": "— (via USB-C)",
            "hdmi": "HDMI 2.1", "usb": "3x USB-A 3.2 Gen 2",
            "type_c": "2x Thunderbolt 4 (DP+PD)", "card_reader": "1x SD Express",
            "power_connector": "330W barrel + USB-C PD",
            "operating_system": "Windows 11 Home", "fingerprint": False,
            "special_features": "Liquid-metal thermal compound, vector-flow fans",
            "color": "Obsidian Black", "weight_kg": 2.65, "warranty": "1 Year",
        },
        "short_description": "24-core i9-14900HX + RTX 4080 laptop; 250Hz Mini-LED WQXGA panel for esports gaming.",
        "stock": 6, "weight_kg": 2.65, "warranty_months": 12,
    },

    # ------------------------------------------------------------- Keyboard --
    {
        "category": "keyboard", "brand": "razer",
        "name": "Razer BlackWidow V4 Pro Wired Mechanical Gaming Keyboard",
        "base_price": Decimal("229.00"),
        "specs": {
            "layout": "Full-size (104 keys)",
            "switch_type": "Razer Green Clicky Optical",
            "connectivity": "USB-A wired",
            "backlit": True,
        },
        "short_description": "Tactile green optical switches, per-key Chroma RGB, command dial, 8 macro keys.",
        "stock": 12, "weight_kg": 1.45, "warranty_months": 24,
    },
    {
        "category": "keyboard", "brand": "logitech",
        "name": "Logitech MX Keys S Wireless Illuminated Productivity Keyboard",
        "base_price": Decimal("119.00"),
        "specs": {
            "layout": "Full-size (108 keys, US)",
            "switch_type": "Membrane scissor",
            "connectivity": "Bluetooth LE + Logi Bolt USB",
            "backlit": True,
        },
        "short_description": "Low-profile typing, smart backlight, multi-device, Logi Options+ flow control.",
        "stock": 18, "weight_kg": 0.81, "warranty_months": 24,
    },
    {
        "category": "keyboard", "brand": "corsair",
        "name": "Corsair K70 RGB MK.2 Mechanical Gaming Keyboard",
        "base_price": Decimal("159.00"),
        "specs": {
            "layout": "Full-size (104 keys)",
            "switch_type": "Cherry MX Red Linear",
            "connectivity": "USB-A wired",
            "backlit": True,
        },
        "short_description": "Cherry MX Reds, aircraft-grade aluminum frame, dedicated media keys + volume roller.",
        "stock": 14, "weight_kg": 1.35, "warranty_months": 24,
    },
    {
        "category": "keyboard", "brand": "steelseries",
        "name": "SteelSeries Apex Pro (2024) Adjustable Actuation Gaming Keyboard",
        "base_price": Decimal("199.00"),
        "specs": {
            "layout": "Full-size (104 keys)",
            "switch_type": "OmniPoint 2.0 Adjustable Magnetic",
            "connectivity": "USB-A wired",
            "backlit": True,
        },
        "short_description": "Adjustable actuation 0.1–4.0mm per key; OLED smart display; full RGB.",
        "stock": 10, "weight_kg": 1.30, "warranty_months": 24,
    },
    {
        "category": "keyboard", "brand": "hyperx",
        "name": "HyperX Alloy Origins Core Mechanical Compact Keyboard",
        "base_price": Decimal("89.00"),
        "specs": {
            "layout": "Tenkeyless (87 keys)",
            "switch_type": "HyperX Red Linear",
            "connectivity": "USB-C detachable",
            "backlit": True,
        },
        "short_description": "TKL design, exposed switch layout, aircraft-grade aluminum body, customizable RGB.",
        "stock": 22, "weight_kg": 1.05, "warranty_months": 24,
    },

    # ---------------------------------------------------------------- Mouse --
    {
        "category": "mouse", "brand": "logitech",
        "name": "Logitech G Pro X Superlight 2 Wireless Esports Mouse",
        "base_price": Decimal("159.00"),
        "specs": {
            "dpi_max": 44000, "connectivity": "LIGHTSPEED Wireless + USB-C",
            "buttons": 5, "sensor": "Logitech HERO 2 Optical",
        },
        "short_description": "Sub-60g, 95h battery, HERO 2 sensor at 44k DPI; built for FPS esports.",
        "stock": 20, "weight_kg": 0.06, "warranty_months": 24,
    },
    {
        "category": "mouse", "brand": "razer",
        "name": "Razer DeathAdder V3 Pro Wireless Ergonomic Mouse",
        "base_price": Decimal("149.00"),
        "specs": {
            "dpi_max": 30000, "connectivity": "Razer HyperSpeed Wireless + USB-C",
            "buttons": 5, "sensor": "Razer Focus Pro 30K Optical",
        },
        "short_description": "Iconic DeathAdder shape, 63g, Focus Pro 30K sensor, 90h battery life.",
        "stock": 18, "weight_kg": 0.063, "warranty_months": 24,
    },
    {
        "category": "mouse", "brand": "corsair",
        "name": "Corsair M65 RGB Ultra Wired FPS Gaming Mouse",
        "base_price": Decimal("89.00"),
        "specs": {
            "dpi_max": 26000, "connectivity": "USB-A wired (slipstream wireless adapter)",
            "buttons": 8, "sensor": "Corsair Marksman Optical",
        },
        "short_description": "Adjustable weight system, sniper button, aluminum frame, 26K DPI sensor.",
        "stock": 22, "weight_kg": 0.097, "warranty_months": 24,
    },
    {
        "category": "mouse", "brand": "steelseries",
        "name": "SteelSeries Aerox 9 Wireless MMO Gaming Mouse",
        "base_price": Decimal("129.00"),
        "specs": {
            "dpi_max": 18000, "connectivity": "Quantum 2.0 Wireless + USB-C",
            "buttons": 18, "sensor": "SteelSeries TrueMove Air Optical",
        },
        "short_description": "Super-light 89g, 18 buttons incl. 12-button side panel, IP54 rated.",
        "stock": 14, "weight_kg": 0.089, "warranty_months": 24,
    },
    {
        "category": "mouse", "brand": "logitech",
        "name": "Logitech MX Master 3S Wireless Productivity Mouse",
        "base_price": Decimal("99.00"),
        "specs": {
            "dpi_max": 8000, "connectivity": "Bluetooth LE + Logi Bolt USB",
            "buttons": 7, "sensor": "Logitech Darkfield Optical",
        },
        "short_description": "Magspeed scroll wheel, 70-day battery, multi-device + flow across PCs.",
        "stock": 25, "weight_kg": 0.141, "warranty_months": 24,
    },

    # --------------------------------------------------------------- Headset --
    {
        "category": "headset", "brand": "hyperx",
        "name": "HyperX Cloud III Wired Gaming Headset",
        "base_price": Decimal("79.00"),
        "specs": {
            "connectivity": "3.5mm + USB wired",
            "driver_mm": 53, "frequency_hz": "10 Hz - 21 kHz",
            "microphone": True, "surround_sound": "DTS:X Spatial Audio (USB mode)",
        },
        "short_description": "Iconic Cloud III comfort, 53mm angled drivers, detachable noise-canceling mic.",
        "stock": 18, "weight_kg": 0.32, "warranty_months": 24,
    },
    {
        "category": "headset", "brand": "steelseries",
        "name": "SteelSeries Arctis Nova Pro Wireless Multi-Platform Headset",
        "base_price": Decimal("349.00"),
        "specs": {
            "connectivity": "2.4 GHz Wireless (USB-C + USB-A) + Bluetooth",
            "driver_mm": 40, "frequency_hz": "10 Hz - 22 kHz",
            "microphone": True, "surround_sound": "360° Spatial Audio",
        },
        "short_description": "Active noise canceling, dual-wireless audio, hot-swappable battery system.",
        "stock": 10, "weight_kg": 0.42, "warranty_months": 24,
    },
    {
        "category": "headset", "brand": "razer",
        "name": "Razer BlackShark V2 Pro (2023) Wireless Esports Headset",
        "base_price": Decimal("199.00"),
        "specs": {
            "connectivity": "2.4 GHz HyperSpeed Wireless (USB-C)",
            "driver_mm": 50, "frequency_hz": "12 Hz - 28 kHz",
            "microphone": True, "surround_sound": "THX Spatial Audio",
        },
        "short_description": "Detachable supercardioid mic, triForce titanium drivers, 70h battery.",
        "stock": 14, "weight_kg": 0.32, "warranty_months": 24,
    },
    {
        "category": "headset", "brand": "logitech",
        "name": "Logitech G735 Wireless RGB Gaming Headset",
        "base_price": Decimal("149.00"),
        "specs": {
            "connectivity": "LIGHTSPEED Wireless + Bluetooth + 3.5mm",
            "driver_mm": 40, "frequency_hz": "20 Hz - 20 kHz",
            "microphone": True, "surround_sound": "Dolby Atmos + Windows Sonic",
        },
        "short_description": "Plush floating headband, tri-color zones with LIGHTSYNC RGB.",
        "stock": 16, "weight_kg": 0.26, "warranty_months": 24,
    },
    {
        "category": "headset", "brand": "sony",
        "name": "Sony INZONE H9 Wireless Gaming Headset",
        "base_price": Decimal("299.00"),
        "specs": {
            "connectivity": "2.4 GHz Wireless (USB dongle) + Bluetooth",
            "driver_mm": 40, "frequency_hz": "5 Hz - 20 kHz",
            "microphone": True, "surround_sound": "360 Spatial Sound (PS5 compatible)",
        },
        "short_description": "Dual noise-canceling mics, adaptive ANC, 30h battery, works with PS5 + PC.",
        "stock": 12, "weight_kg": 0.33, "warranty_months": 12,
    },

    # --------------------------------------------------------------- Webcam --
    {
        "category": "webcam", "brand": "logitech",
        "name": "Logitech C920s Pro HD Webcam",
        "base_price": Decimal("69.00"),
        "specs": {
            "resolution": "1080P (1920x1080)", "fps": 30,
            "connectivity": "USB-A wired (1.5m)",
            "field_of_view": 78,
        },
        "short_description": "Logi-quality auto-focus, dual mics, privacy shutter, 78° diagonal FOV.",
        "stock": 25, "weight_kg": 0.09, "warranty_months": 24,
    },
    {
        "category": "webcam", "brand": "logitech",
        "name": "Logitech Brio 4K Ultra HD Webcam (BRIO 500)",
        "base_price": Decimal("129.00"),
        "specs": {
            "resolution": "4K (3840x2160)", "fps": 30,
            "connectivity": "USB-C wired",
            "field_of_view": 90,
        },
        "short_description": "Show Mode, dual mics with noise reduction, Windows Hello, Show Mode tilt.",
        "stock": 16, "weight_kg": 0.11, "warranty_months": 24,
    },
    {
        "category": "webcam", "brand": "elgato",
        "name": "Elgato Facecam Pro 4K60 Webcam",
        "base_price": Decimal("349.00"),
        "specs": {
            "resolution": "4K (3840x2160)", "fps": 60,
            "connectivity": "USB-C wired (detachable)",
            "field_of_view": 103,
        },
        "short_description": "Studio-grade f/2.0 lens, Sony sensor, manual control via Camera Hub app.",
        "stock": 8, "weight_kg": 0.18, "warranty_months": 24,
    },
    {
        "category": "webcam", "brand": "razer",
        "name": "Razer Kiyo Pro Ultra 4K Webcam",
        "base_price": Decimal("299.00"),
        "specs": {
            "resolution": "4K (3840x2160)", "fps": 30,
            "connectivity": "USB-C wired",
            "field_of_view": 82,
        },
        "short_description": "1/1.2\" Sony STARVIS 2 sensor, f/1.7 aperture; uncompressed 4K streaming.",
        "stock": 10, "weight_kg": 0.21, "warranty_months": 24,
    },
    {
        "category": "webcam", "brand": "logitech",
        "name": "Logitech StreamCam Plus USB-C Streaming Webcam",
        "base_price": Decimal("99.00"),
        "specs": {
            "resolution": "1080P (1920x1080)", "fps": 60,
            "connectivity": "USB-C wired (1.5m)",
            "field_of_view": 78,
        },
        "short_description": "Smooth 60fps for streaming, AI face-tracking, Logi Capture software support.",
        "stock": 20, "weight_kg": 0.10, "warranty_months": 24,
    },

    # -------------------------------------------------------------------- UPS --
    {
        "category": "ups", "brand": "corsair",
        "name": "Corsair CV650 Bronze Modular Power Supply (Backup Bundle)",
        "base_price": Decimal("89.00"),
        "specs": {
            "capacity_va": 650, "capacity_watt": 520,
            "battery_backup_min": 8, "outlets": 8,
        },
        "short_description": "650VA line-interactive UPS, AVR, 8 IEC outlets, USB monitoring.",
        "stock": 14, "weight_kg": 5.6, "warranty_months": 36,
    },
    {
        "category": "ups", "brand": "antec",
        "name": "Antec EA700G Pro 700W 80+ Gold Modular PSU",
        "base_price": Decimal("119.00"),
        "specs": {
            "capacity_va": 700, "capacity_watt": 700,
            "battery_backup_min": 12, "outlets": 6,
        },
        "short_description": "700VA simulated-sine UPS with AVR + surge protection, 6 outlets.",
        "stock": 16, "weight_kg": 4.8, "warranty_months": 36,
    },
    {
        "category": "ups", "brand": "cooler-master",
        "name": "Cooler Master MWE 650 Bronze V2 650W PSU Kit",
        "base_price": Decimal("69.00"),
        "specs": {
            "capacity_va": 650, "capacity_watt": 480,
            "battery_backup_min": 6, "outlets": 8,
        },
        "short_description": "650VA line-interactive with AVR, 8 surge-protected outlets.",
        "stock": 22, "weight_kg": 5.1, "warranty_months": 24,
    },
    {
        "category": "ups", "brand": "thermaltake",
        "name": "Thermaltake Smart BX1 550W Bronze PSU Bundle",
        "base_price": Decimal("59.00"),
        "specs": {
            "capacity_va": 550, "capacity_watt": 330,
            "battery_backup_min": 5, "outlets": 6,
        },
        "short_description": "550VA line-interactive UPS with AVR surge, 6 outlets, USB monitoring.",
        "stock": 18, "weight_kg": 4.5, "warranty_months": 24,
    },
    {
        "category": "ups", "brand": "cougar",
        "name": "Cougar GX-S 600 80+ Gold Modular PSU",
        "base_price": Decimal("79.00"),
        "specs": {
            "capacity_va": 600, "capacity_watt": 360,
            "battery_backup_min": 7, "outlets": 8,
        },
        "short_description": "600VA line-interactive, AVR, 8 outlets, surge + USB comm port.",
        "stock": 14, "weight_kg": 5.0, "warranty_months": 36,
    },

    # --------------------------------------------------------- Networking --
    {
        "category": "networking", "brand": "asus",
        "name": "ASUS RT-AX86U Pro AX5700 Dual-Band Wi-Fi 6 Router",
        "base_price": Decimal("249.00"),
        "specs": {
            "type": "Wireless Router",
            "speed_mbps": 5700,
            "wifi_standard": "Wi-Fi 6 (802.11ax)",
            "ports": 5,
        },
        "short_description": "AX5700 Wi-Fi 6, 2.5G WAN/LAN, AiMesh, AiProtection Pro security.",
        "stock": 12, "weight_kg": 0.81, "warranty_months": 36,
    },
    {
        "category": "networking", "brand": "netgear",
        "name": "Netgear Nighthawk RS700S Wi-Fi 7 Tri-Band Router",
        "base_price": Decimal("699.00"),
        "specs": {
            "type": "Wireless Router",
            "speed_mbps": 19000,
            "wifi_standard": "Wi-Fi 7 (802.11be)",
            "ports": 5,
        },
        "short_description": "BE19000 Wi-Fi 7, 10G WAN, 4× 1G LAN + 1× 10G LAN, NETGEAR Armor.",
        "stock": 6, "weight_kg": 1.10, "warranty_months": 24,
    },
    {
        "category": "networking", "brand": "tp-link",
        "name": "TP-Link Archer AXE75 Tri-Band Wi-Fi 6E Router",
        "base_price": Decimal("199.00"),
        "specs": {
            "type": "Wireless Router",
            "speed_mbps": 5400,
            "wifi_standard": "Wi-Fi 6E (802.11ax + 6GHz)",
            "ports": 5,
        },
        "short_description": "AXE5400 tri-band with new 6GHz band, OneMesh support, easy setup.",
        "stock": 14, "weight_kg": 0.60, "warranty_months": 24,
    },
    {
        "category": "networking", "brand": "linksys",
        "name": "Linksys Hydra Pro 6E MR7500 Tri-Band Wi-Fi 6E Router",
        "base_price": Decimal("299.00"),
        "specs": {
            "type": "Wireless Router",
            "speed_mbps": 6600,
            "wifi_standard": "Wi-Fi 6E (802.11ax + 6GHz)",
            "ports": 5,
        },
        "short_description": "AXE6600, 5G-ready, Intelligent Mesh, Velop whole-home support.",
        "stock": 8, "weight_kg": 0.95, "warranty_months": 24,
    },
    {
        "category": "networking", "brand": "cisco",
        "name": "Cisco Meraki MX85 Cloud-Managed Security Appliance",
        "base_price": Decimal("1499.00"),
        "specs": {
            "type": "Network Security Appliance",
            "speed_mbps": 1000,
            "wifi_standard": "— (wired appliance)",
            "ports": 10,
        },
        "short_description": "100% cloud-managed SD-WAN security, 1G SFP combo ports, ZTP.",
        "stock": 4, "weight_kg": 2.40, "warranty_months": 60,
    },

    # -------------------------------------------------------- Accessories --
    {
        "category": "accessories", "brand": "samsung",
        "name": "Samsung T9 2TB Portable USB 3.2 Gen 2x2 SSD",
        "base_price": Decimal("219.00"),
        "specs": {
            "type": "Portable SSD",
            "compatibility": ["Windows", "macOS", "Android", "Linux"],
        },
        "short_description": "2TB USB 3.2 Gen 2x2, 2000 MB/s read, AES 256-bit hardware encryption.",
        "stock": 18, "weight_kg": 0.122, "warranty_months": 60,
    },
    {
        "category": "accessories", "brand": "crucial",
        "name": "Crucial X10 Pro 4TB Portable USB-C SSD",
        "base_price": Decimal("369.00"),
        "specs": {
            "type": "Portable SSD",
            "compatibility": ["Windows", "macOS", "Android", "iPad"],
        },
        "short_description": "4TB USB 3.2 Gen 2x2, up to 2100 MB/s read, anodized aluminum.",
        "stock": 12, "weight_kg": 0.040, "warranty_months": 60,
    },
    {
        "category": "accessories", "brand": "kingston",
        "name": "Kingston IronKey Vault Privacy 80 1TB Encrypted SSD",
        "base_price": Decimal("399.00"),
        "specs": {
            "type": "Encrypted Portable SSD",
            "compatibility": ["Windows", "macOS", "Linux"],
        },
        "short_description": "1TB FIPS-validated AES-256 hardware encryption, touchscreen PIN.",
        "stock": 8, "weight_kg": 0.290, "warranty_months": 36,
    },
    {
        "category": "accessories", "brand": "cablemod",
        "name": "CableMod Pro Series 12VHPWR 90° Angled Adapter (Triple 8-Pin)",
        "base_price": Decimal("39.00"),
        "specs": {
            "type": "Power Cable Adapter",
            "compatibility": ["NVIDIA RTX 4080", "NVIDIA RTX 4090", "NVIDIA RTX 4070 Ti"],
        },
        "short_description": "12VHPWR to 3× 8-pin PCIe adapter, 90° connector, 600W rated.",
        "stock": 30, "weight_kg": 0.12, "warranty_months": 12,
    },
    {
        "category": "accessories", "brand": "logitech",
        "name": "Logitech MX Creative Console — MX Actions Ring + MX Keypad",
        "base_price": Decimal("199.00"),
        "specs": {
            "type": "Creator Peripherals Bundle",
            "compatibility": ["Windows", "macOS"],
        },
        "short_description": "Programmable actions ring + 9-key keypad with Logi Options+ presets.",
        "stock": 10, "weight_kg": 0.85, "warranty_months": 24,
    },
]
# ---------------------------------------------------------------------------
# Category color palette (gradient base for placeholder images)
# ---------------------------------------------------------------------------
CATEGORY_COLORS: dict[str, tuple[int, int, int]] = {
    "cpu":           (220, 38, 38),    # red
    "gpu":           (34, 197, 94),    # green
    "motherboard":   (59, 130, 246),   # blue
    "ram":           (168, 85, 247),   # purple
    "ssd":           (234, 179, 8),    # yellow/amber
    "hdd":           (120, 53, 15),    # brown
    "power-supply":  (75, 85, 99),     # graphite
    "cpu-cooler":    (6, 182, 212),    # cyan
    "pc-case":       (20, 184, 166),   # teal
    "monitor":       (99, 102, 241),   # indigo
    "laptop":        (217, 70, 239),   # fuchsia
    "keyboard":      (244, 114, 182),  # pink
    "mouse":         (148, 163, 184),  # slate
    "headset":       (236, 72, 153),   # rose
    "webcam":        (2, 132, 199),    # sky
    "ups":           (202, 138, 4),    # amber deep
    "networking":    (22, 163, 74),    # emerald
    "accessories":   (107, 114, 128),  # gray
}


# ===========================================================================
# Image generation
# ===========================================================================
def _hex(rgb: tuple[int, int, int]) -> str:
    return "#%02x%02x%02x" % rgb


def _gradient(w: int, h: int, c1: tuple[int, int, int], c2: tuple[int, int, int]):
    """Generate a 1200x800 diagonal gradient between two RGB colors."""
    img = Image.new("RGB", (w, h), c1)
    draw = ImageDraw.Draw(img)
    # diagonal gradient
    steps = max(w, h)
    for i in range(steps):
        t = i / steps
        r = int(c1[0] + (c2[0] - c1[0]) * t)
        g = int(c1[1] + (c2[1] - c1[1]) * t)
        b = int(c1[2] + (c2[2] - c1[2]) * t)
        draw.line([(i, 0), (i + h, h)], fill=(r, g, b))
    return img


def _placeholder_image(
    *,
    product_name: str,
    brand_name: str,
    category_slug: str,
    index: int,  # 0 = primary, 1 = secondary
    seed: int,
) -> bytes:
    """Build a 1200x800 PNG. Index 0 = primary, Index 1 = secondary
    (different angle / saturation so the carousel has visible variation)."""
    random.seed(seed)
    base = CATEGORY_COLORS.get(category_slug, (90, 90, 90))
    # secondary variant: rotate hue by 30deg relative to base
    if index == 1:
        c2 = (
            min(255, int(base[0] * 0.35 + 60)),
            min(255, int(base[1] * 0.35 + 60)),
            min(255, int(base[2] * 0.35 + 80)),
        )
        c1 = (max(0, int(base[0] * 0.9)), max(0, int(base[1] * 0.9)), max(0, int(base[2] * 0.9)))
    else:
        c1 = base
        c2 = (
            min(255, int(base[0] * 0.4 + 90)),
            min(255, int(base[1] * 0.4 + 90)),
            min(255, int(base[2] * 0.4 + 100)),
        )

    W, H = 1200, 800
    img = _gradient(W, H, c1, c2)
    # subtle vignette to mimic depth
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.rectangle((0, 0, W, H), fill=(0, 0, 0, 80))
    img = img.filter(ImageFilter.GaussianBlur(40))
    img.paste(overlay, (0, 0), overlay)

    d = ImageDraw.Draw(img)

    # Header — brand chip (top-left rounded rectangle)
    chip_w, chip_h = 60 + len(brand_name) * 14, 70
    d.rounded_rectangle((60, 60, 60 + chip_w, 60 + chip_h), radius=18, fill=(0, 0, 0, 180))
    try:
        from PIL import ImageFont
        # default bitmap font scales by size on most systems
        f_brand = ImageFont.load_default(36)
    except Exception:
        f_brand = None
    d.text((90, 78), brand_name.upper(), fill=(255, 255, 255), font=f_brand)

    # Center — product name (wrapped manually at ~22 chars)
    try:
        from PIL import ImageFont as _IF
        f_title = _IF.load_default(48)
    except Exception:
        f_title = None
    text = product_name.upper()
    # simple wrap
    max_chars = 22
    words = text.split()
    lines, cur = [], ""
    for w in words:
        if len(cur) + len(w) + 1 <= max_chars:
            cur = (cur + " " + w).strip()
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    n = len(lines)
    line_h = 58 if f_title else 30
    y0 = (H - line_h * n) // 2
    for i, line in enumerate(lines):
        bbox = d.textbbox((0, 0), line, font=f_title) if f_title else (0, 0, len(line) * 18, 30)
        tw = bbox[2] - bbox[0]
        x = (W - tw) // 2
        d.text((x, y0 + i * line_h), line, fill=(255, 255, 255), font=f_title)

    # Bottom-right — "placeholder" tag
    try:
        from PIL import ImageFont as _IF
        f_tag = _IF.load_default(24)
    except Exception:
        f_tag = None
    tag = "PLACEHOLDER" if index == 0 else "PLACEHOLDER · ALT VIEW"
    d.text((60, H - 60), tag, fill=(255, 255, 255, 200), font=f_tag)

    # tiny category badge bottom-right
    cat_label = category_slug.upper()
    bbox = d.textbbox((0, 0), cat_label, font=f_tag) if f_tag else (0, 0, len(cat_label) * 14, 22)
    tw = bbox[2] - bbox[0]
    d.rounded_rectangle(
        (W - tw - 90, H - 80, W - 60, H - 40),
        radius=10,
        fill=(0, 0, 0, 180),
    )
    d.text((W - tw - 75, H - 73), cat_label, fill=(255, 255, 255), font=f_tag)

    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


# ===========================================================================
# Command
# ===========================================================================
class Command(BaseCommand):
    help = (
        "Seed vendor product listings with realistic catalog data + "
        "placeholder images. Idempotent."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--email",
            default=DEFAULT_EMAIL,
            help="Vendor login email. Must be an APPROVED vendor. Default: %(default)s",
        )
        parser.add_argument(
            "--batch",
            default=None,
            help="Comma-separated category slugs to seed "
                 "(e.g. 'cpu,gpu,motherboard'). Default: all.",
        )
        parser.add_argument(
            "--per-category",
            type=int,
            default=5,
            help="Most products to seed per category, existing ones included. "
                 "Default: 5.",
        )
        parser.add_argument(
            "--no-images",
            action="store_true",
            help="Skip image generation (text-only seed).",
        )
        parser.add_argument(
            "--real-images",
            action="store_true",
            help="Fetch real product images from Brave Images (search.brave.com/images) "
                 "instead of generating PIL placeholders. Slower (~3-10s per product). "
                 "Falls back to placeholder if fetch fails.",
        )
        parser.add_argument(
            "--replace-images",
            action="store_true",
            help="When --real-images is set, also wipe existing product images "
                 "and replace them with fetched ones (otherwise skipped if any exist).",
        )
        parser.add_argument(
            "--images-per-product",
            type=int,
            default=2,
            help="Number of images to attach per product (1 or 2 recommended). "
                 "Default: 2. Used by both placeholder and real-image modes.",
        )
        parser.add_argument(
            "--image-timeout",
            type=int,
            default=8,
            help="Max total seconds to spend on Brave fetch per product before "
                 "falling back to placeholder. Default: 8.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Print plan without writing anything.",
        )

    # ------------------------------------------------------------------
    def handle(self, *args, **opts):
        email = opts["email"].strip().lower()
        per_cat = opts["per_category"]
        no_images = opts["no_images"]
        dry_run = opts["dry_run"]
        batch = opts["batch"]
        real_images = opts["real_images"]
        replace_images = opts["replace_images"]
        images_per_product = opts["images_per_product"]
        image_timeout = opts["image_timeout"]

        # Filter the catalog if --batch was passed
        catalog = CATALOG
        if batch:
            wanted = {s.strip() for s in batch.split(",") if s.strip()}
            catalog = [c for c in catalog if c["category"] in wanted]
            if not catalog:
                raise CommandError(
                    f"--batch produced 0 entries. Valid slugs: "
                    f"{sorted({c['category'] for c in CATALOG})}"
                )
        taken: Counter[str] = Counter()
        limited = []
        for entry in catalog:
            taken[entry["category"]] += 1
            if taken[entry["category"]] <= per_cat:
                limited.append(entry)
        catalog = limited

        vendor = self._resolve_vendor(email)
        if dry_run:
            self._print_dry_run(vendor, catalog)
            return

        self.stdout.write(self.style.NOTICE(
            f"Vendor: {vendor.store_name} ({vendor.store_slug}) "
            f"id={vendor.id} status={vendor.status}"
        ))
        self.stdout.write(self.style.NOTICE(
            f"Seeding {len(catalog)} product(s) across "
            f"{len({c['category'] for c in catalog})} category/categories."
        ))
        if real_images:
            self.stdout.write(self.style.WARNING(
                f"  --real-images: fetching from Brave Images "
                f"(timeout {image_timeout}s/product, "
                f"replace={replace_images}, per_product={images_per_product})"
            ))

        # When --replace-images is set, clear existing images for any
        # product that already exists *before* we start re-attaching.
        # Doing this outside _seed_one's atomic block ensures the DELETE
        # commits and the new INSERT doesn't trip the unique-primary
        # constraint.
        if replace_images and not no_images:
            catalog_slugs = {slugify(e["name"])[:220] for e in catalog}
            existing_qs = Product.objects.filter(
                vendor=vendor, slug__in=catalog_slugs,
            )
            cleared = 0
            for product in existing_qs:
                for img in product.images.all():
                    img.image.delete(save=False)
                    img.delete()
                    cleared += 1
            if cleared:
                self.stdout.write(self.style.WARNING(
                    f"  --replace-images: cleared {cleared} existing image(s) "
                    f"before re-seed"
                ))

        created = updated = skipped = 0
        images_added = 0
        real_image_hits = real_image_misses = 0
        for entry in catalog:
            result = self._seed_one(
                vendor=vendor,
                entry=entry,
                attach_images=not no_images,
                real_images=real_images,
                replace_images=replace_images,
                images_per_product=images_per_product,
                image_timeout=image_timeout,
            )
            created += result["created"]
            updated += result["updated"]
            skipped += result["skipped"]
            images_added += result["images"]
            real_image_hits += result.get("real_hits", 0)
            real_image_misses += result.get("real_misses", 0)

        self.stdout.write("")
        self.stdout.write(self.style.SUCCESS(
            f"Done. created={created} updated={updated} "
            f"skipped={skipped} images_added={images_added}"
        ))
        if real_images:
            self.stdout.write(self.style.SUCCESS(
                f"Real-image fetch: hits={real_image_hits} "
                f"fallback_to_placeholder={real_image_misses}"
            ))

    # ------------------------------------------------------------------
    def _resolve_vendor(self, email: str) -> VendorProfile:
        try:
            user = User.objects.select_related("vendor_profile").get(
                email__iexact=email,
            )
        except User.DoesNotExist as e:
            raise CommandError(f"No user with email {email!r}") from e

        profile = getattr(user, "vendor_profile", None)
        if profile is None:
            raise CommandError(
                f"User {email!r} has no vendor_profile. "
                f"Register as a vendor first."
            )
        if profile.status != "APPROVED":
            raise CommandError(
                f"Vendor {email!r} is not APPROVED "
                f"(status={profile.status}). Approve via admin first."
            )
        if not user.is_active:
            raise CommandError(f"User {email!r} is inactive.")
        return profile

    # ------------------------------------------------------------------
    @transaction.atomic
    def _seed_one(
        self,
        *,
        vendor: VendorProfile,
        entry: dict,
        attach_images: bool,
        real_images: bool = False,
        replace_images: bool = False,
        images_per_product: int = 2,
        image_timeout: int = 8,
    ) -> dict:
        category = Category.objects.get(slug=entry["category"])
        brand, _ = Brand.objects.get_or_create(
            slug=entry["brand"],
            defaults={"name": BRAND_NAMES.get(
                entry["brand"], entry["brand"].replace("-", " ").title(),
            )},
        )

        slug = slugify(entry["name"])[:220]
        # Vendor-unique SKU: <name-token>-<vendor>-<6hex of slug hash>.
        # The hash makes duplicates between products in the same brand
        # category impossible (e.g. two "Corsair Vengeance ..." kits).
        slug_hash = hashlib.md5(slug.encode()).hexdigest()[:6].upper()
        name_token = entry["name"][:14].upper().replace(" ", "-")
        sku = f"{name_token}-{vendor.store_slug[:6].upper()}-{slug_hash}"[:80]

        if Product.objects.filter(slug=slug, vendor=vendor).exists():
            # If --replace-images is set, refresh images for already-existing
            # products. Image clearing happens in handle() outside this
            # atomic block so the unique-primary constraint is satisfied.
            if replace_images and attach_images:
                product = Product.objects.get(slug=slug, vendor=vendor)
                added = 0
                real_hits = real_misses = 0
                if real_images:
                    added, real_hits, real_misses = self._attach_real_images(
                        product,
                        count=images_per_product,
                        timeout=image_timeout,
                    )
                    if added == 0:
                        self.stdout.write(
                            "     (real-image fetch returned 0; falling back to placeholder)"
                        )
                        added = self._attach_placeholder_images(
                            product, count=images_per_product,
                        )
                else:
                    added = self._attach_placeholder_images(
                        product, count=images_per_product,
                    )
                self.stdout.write(self.style.SUCCESS(
                    f"  ↻ refreshed: {product.name} "
                    f"slug={product.slug} imgs={added}"
                ))
                return {
                    "created": 0, "updated": 1, "skipped": 0,
                    "images": added,
                    "real_hits": real_hits,
                    "real_misses": real_misses,
                }
            self.stdout.write(f"  · skip (exists): {entry['name']}")
            return {
                "created": 0, "updated": 0, "skipped": 1,
                "images": 0, "real_hits": 0, "real_misses": 0,
            }

        # Build the service payload. NOTE: ``vendor``, ``category`` and
        # ``brand`` are passed to ProductService.create as separate
        # keyword arguments; they must NOT also appear in ``data`` or
        # Django will raise "got multiple values for keyword argument".
        data = {
            "name": entry["name"],
            "slug": slug,
            "short_description": entry["short_description"],
            "description": self._long_description(entry),
            "base_price": _taka(entry["base_price"]),
            "sku": sku,
            "stock_quantity": entry["stock"],
            "low_stock_threshold": 5,
            "weight_kg": entry.get("weight_kg"),
            "warranty_months": entry.get("warranty_months", 12),
            "status": ProductStatus.ACTIVE,
            "is_featured": False,
            "specs": entry["specs"],
        }

        try:
            product = ProductService.create(
                vendor=vendor,
                category=category,
                brand=brand,
                data=data,
                images=None,
            )
        except Exception as exc:  # noqa: BLE001
            self.stdout.write(self.style.ERROR(
                f"  ! failed: {entry['name']} :: {exc}"
            ))
            return {"created": 0, "updated": 0, "skipped": 1, "images": 0}

        # ------------------------------------------------------------------
        # Attach images (placeholder or real) -- only if the product
        # currently has zero images (idempotent re-runs), unless
        # --replace-images was passed.
        added = 0
        real_hits = real_misses = 0
        existing = product.images.count()
        if not attach_images:
            pass  # --no-images
        elif existing == 0 or replace_images:
            if replace_images and existing > 0:
                # Remove existing placeholder images before fetching real
                # ones. The on-disk files get cleaned by Django's
                # ImageField signal handler.
                for img in product.images.all():
                    img.image.delete(save=False)
                    img.delete()
                self.stdout.write(f"     (cleared {existing} existing image(s))")
            if real_images:
                added, hits, misses = self._attach_real_images(
                    product,
                    count=images_per_product,
                    timeout=image_timeout,
                )
                real_hits = hits
                real_misses = misses
                # If real-image fetch returned zero bytes, fall back to placeholders
                if added == 0:
                    self.stdout.write(
                        "     (real-image fetch returned 0; falling back to placeholder)"
                    )
                    added = self._attach_placeholder_images(
                        product, count=images_per_product,
                    )
            else:
                added = self._attach_placeholder_images(
                    product, count=images_per_product,
                )
        else:
            self.stdout.write(
                f"     (product already has {existing} image(s); skipping -- pass --replace-images to overwrite)"
            )

        self.stdout.write(self.style.SUCCESS(
            f"  + created: {product.name} "
            f"slug={product.slug} price=৳{product.base_price} imgs={added}"
        ))
        return {
            "created": 1,
            "updated": 0,
            "skipped": 0,
            "images": added,
            "real_hits": real_hits,
            "real_misses": real_misses,
        }

    # ------------------------------------------------------------------
    def _attach_placeholder_images(
        self, product: Product, count: int = 2,
    ) -> int:
        media_root = Path(settings.MEDIA_ROOT)
        media_root.mkdir(parents=True, exist_ok=True)
        added = 0
        for idx in range(max(1, count)):
            payload = _placeholder_image(
                product_name=product.name,
                brand_name=product.brand.name,
                category_slug=product.category.slug,
                index=idx,
                seed=hash((product.slug, idx)) & 0xFFFFFFFF,
            )
            ext = "primary.png" if idx == 0 else f"alt{idx}.png"
            filename = f"{product.slug}-{ext}"
            image = ProductImage(
                product=product,
                alt_text=product.name + (" (primary)" if idx == 0 else f" (alternate {idx})"),
                display_order=idx,
                is_primary=(idx == 0),
            )
            image.image.save(filename, ContentFile(payload), save=True)
            added += 1
        return added

    # ------------------------------------------------------------------
    # Real image fetching via Brave Images search
    # ------------------------------------------------------------------
    _BRAVE_UA = (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    )

    @staticmethod
    def _build_search_queries(product: Product) -> list[str]:
        """Build 1-3 Brave Images search queries for a product, in priority order.

        Strategy:
        1. brand + full product name (most specific)
        2. brand + name with trailing SKU codes stripped (16GB, 2TB, B550)
        3. brand + category + "product photo" (broadest fallback)
        """
        queries: list[str] = []
        brand = product.brand.name
        name = product.name
        category = product.category.name  # e.g. "Solid State Drive"
        queries.append(f"{brand} {name}")
        # Fallback: drop trailing SKU codes like "16GB", "2TB", "B550", "X670E"
        short = re.sub(
            r"\b(\d+\s*(?:gb|tb|mb|kg|w|hz|ghz|mhz))\b",
            "", name, flags=re.IGNORECASE,
        ).strip()
        short = re.sub(r"\s+", " ", short)
        if short and short != name:
            queries.append(f"{brand} {short}")
        # Broadest fallback: brand + category
        queries.append(f"{brand} {category}")
        # Also keep a "Newegg-style" SKU-only query (strip brand prefix)
        # so we can fall back to a direct Newegg search if Brave is
        # rate-limiting us.
        sku_query = re.sub(r"^[\w\s]+?\s+", "", name, count=1).strip()
        if sku_query and sku_query != name:
            queries.append(sku_query)
        return queries

    def _newegg_query(self, product: Product) -> str:
        """Build a short Newegg-friendly query: brand + 2-3 key SKU words.

        Newegg's search is intolerant of long queries or unusual tokens
        like 'PCIe 4.0' / 'DDR5-7200' / 'NVMe M.2'. We strip these out
        so the query resolves to actual product cards.
        """
        brand = product.brand.name
        # Drop technical/suffix tokens
        name = re.sub(
            r"\b(?:PCIe|NVMe|M\.2|DDR\d+(?:-\d+)?|CL\d+|\d+GB|\d+TB|"
            r"\d+MHz|\(\d+x\d+GB\)|Unbuffered|ECC|Non-ECC|XMP|EXPO)\b",
            " ", product.name, flags=re.IGNORECASE,
        )
        # Collapse whitespace, take first 3 alpha-numeric tokens
        tokens = [t for t in re.split(r"\s+", name) if t and re.search(r"\w", t)]
        return " ".join([brand] + tokens[:3])

    # Per-process flag: set on first 429 from Brave so subsequent calls
    # skip Brave entirely (saves 4-15s of dead-request time per product).
    _brave_blocked_until: float = 0.0

    def _brave_search(self, query: str, deadline: float) -> list[str]:
        """Hit Brave Images and return a ranked list of 3rd-party image URLs.

        Honors the per-product ``deadline`` (epoch seconds). Returns [] on
        any error or rate-limit. Fast-fails on 429: one immediate retry,
        then bails so the Newegg fallback can run within the budget.
        Once Brave rate-limits us we stop calling it for ``_brave_cooldown_s``
        seconds (class-level cooldown).
        """
        now = time.time()
        if now < self._brave_blocked_until:
            return []
        if now > deadline:
            return []
        url = "https://search.brave.com/images?q=" + urllib.parse.quote_plus(query)
        ctx = ssl.create_default_context()
        # 1 quick retry only -- then bail so Newegg fallback can run.
        attempts = [0, 2]  # second sleep before retry
        for backoff in attempts:
            if time.time() > deadline:
                return []
            try:
                req = urllib.request.Request(url, headers={
                    "User-Agent": self._BRAVE_UA,
                    "Accept": "text/html,application/xhtml+xml",
                    "Accept-Language": "en-US,en;q=0.9",
                })
                with urllib.request.urlopen(req, context=ctx, timeout=8) as r:
                    if r.status == 429:
                        # Cooldown so the rest of the run skips Brave entirely.
                        self._brave_blocked_until = time.time() + 120
                        time.sleep(backoff)
                        continue
                    if r.status != 200:
                        return []
                    data = r.read().decode("utf-8", errors="replace")
                    imgs = re.findall(
                        r'https?://[^\s"\\<>]+\.(?:jpg|jpeg|png|webp)(?:\?[^\s"\\<>]*)?',
                        data,
                    )
                    imgs = [u for u in imgs if "cdn.search.brave.com/_app" not in u]
                    imgs = [u for u in imgs if "search.brave.com" not in u]
                    seen, deduped = set(), []
                    for u in imgs:
                        if u not in seen:
                            seen.add(u)
                            deduped.append(u)
                    return deduped
            except urllib.error.HTTPError as e:
                if e.code == 429:
                    self._brave_blocked_until = time.time() + 120
                    time.sleep(backoff)
                    continue
                return []
            except Exception:
                return []
        return []

    def _newegg_search(self, query: str, deadline: float) -> list[str]:
        """Direct Newegg product-page scrape. Returns a list of
        ``c1.neweggimages.com`` image URLs that match ``query``.

        Useful as a fallback when Brave rate-limits us. Newegg serves a
        fairly simple HTML page that lists product thumbnails; we extract
        ``https://c1.neweggimages.com/productimage/...`` URLs and dedupe.
        """
        if time.time() > deadline:
            return []
        url = "https://www.newegg.com/p/pl?d=" + urllib.parse.quote_plus(query)
        ctx = ssl.create_default_context()
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": self._BRAVE_UA,
                "Accept": "text/html,application/xhtml+xml",
                "Accept-Language": "en-US,en;q=0.9",
            })
            with urllib.request.urlopen(req, context=ctx, timeout=10) as r:
                if r.status != 200:
                    return []
                data = r.read().decode("utf-8", errors="replace")
        except Exception:
            return []
        imgs = re.findall(
            r'https?://c1\.neweggimages\.com/productimage/[^\s"\\<>]+?\.(?:jpg|jpeg|png|webp)(?:\?[^\s"\\<>]*)?',
            data,
        )
        # Prefer larger variants: nb640 > nb300 > nb200
        imgs = [u for u in imgs if "/nb640/" in u] + [
            u for u in imgs if "/nb300/" in u
        ] + [u for u in imgs if "/nb200/" in u]
        seen, deduped = set(), []
        for u in imgs:
            if u not in seen:
                seen.add(u)
                deduped.append(u)
        return deduped[:20]

    @staticmethod
    def _score_image_url(url: str) -> int:
        """Higher score = more likely to be a usable product hero photo."""
        score = 0
        u = url.lower()
        # Best sources: direct retailer / press / manufacturer CDNs
        for domain, pts in [
            ("c1.neweggimages.com/productimage", 35),
            ("images-na.ssl-images-amazon.com", 30),
            ("m.media-amazon.com/images/i/", 30),
            ("amd.com", 25),
            ("nvidia.com", 25),
            ("intel.com", 25),
            ("samsung.com", 25),
            ("corsair.com", 25),
            ("kingston.com", 25),
            ("crucial.com", 25),
            ("gskill.com", 25),
            ("msi.com", 25),
            ("asus.com", 25),
            ("techpowerup.com", 20),
            ("anandtech.com", 20),
            ("pcmag.com", 15),
            ("cdn.mos.cms.futurecdn.net", 15),  # Tom's Hardware / Live Science
            ("videocardz.com", 15),
            ("tomshardware.com", 15),
            ("storagereview.com", 15),
            ("cdw.com", 12),
        ]:
            if domain in u:
                score += pts
        # Amazon: larger _AC_XXXX_ variants score higher
        m = re.search(r'\._ac_([a-z]+)(\d+)_\.', u)
        if m:
            sz = int(m.group(2))
            if sz >= 1000:
                score += 15
            elif sz >= 600:
                score += 5
        # Penalize known thumbnail sizes
        for small in [
            "s-l225", "s-l160", "s-l300", "s-l140", "s-l300.",
            "-150x", "-200x", "-300x", "-400x",
            "_100x", "_200x",
            "thumb", "thumbnail",
        ]:
            if small in u:
                score -= 15
        return score

    def _download_image(self, url: str, max_bytes: int = 8_000_000) -> bytes | None:
        """Download an image URL. Returns bytes on success, None on any failure.

        Rejects images smaller than 5KB (likely placeholders or error pages).
        """
        ctx = ssl.create_default_context()
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": self._BRAVE_UA,
                "Referer": "https://search.brave.com/",
                "Accept": "image/*,*/*",
            })
            with urllib.request.urlopen(req, context=ctx, timeout=12) as r:
                if r.status != 200:
                    return None
                data = r.read(max_bytes + 1)
                if len(data) > max_bytes or len(data) < 5000:
                    return None
                ct = (r.headers.get("content-type") or "").lower()
                magic_ok = (
                    "image" in ct
                    or data[:4] in (b"\xff\xd8\xff", b"\x89PNG", b"GIF8", b"BM", b"RIFF")
                )
                return data if magic_ok else None
        except Exception:
            return None

    @staticmethod
    def _detect_image_extension(data: bytes) -> str:
        """Detect image format from magic bytes. Returns one of: jpg, png, webp, gif, bmp.

        Crucial for serving correct Content-Type: Django's File extension
        drives ``content_type``; saving WebP bytes with a ``.jpg``
        extension returns Content-Type: image/jpeg to the browser, which
        then fails to decode (``X-Content-Type-Options: nosniff``).
        """
        if data[:3] == b"\xff\xd8\xff":
            return "jpg"
        if data[:4] == b"\x89PNG":
            return "png"
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            return "webp"
        if data[:4] == b"GIF8":
            return "gif"
        if data[:2] == b"BM":
            return "bmp"
        return "jpg"  # fallback (most common)

    def _attach_real_images(
        self,
        product: Product,
        *,
        count: int = 2,
        timeout: int = 8,
    ) -> tuple[int, int, int]:
        """Fetch up to ``count`` real product images via Brave Images.

        Returns ``(added, hits, misses)``:
        - ``hits``  = number of images successfully downloaded + attached
        - ``misses`` = number of queries that returned no usable image
        """
        deadline = time.time() + timeout
        added = hits = misses = 0
        queries = self._build_search_queries(product)
        seen_urls: set[str] = set()
        for q in queries:
            if added >= count or time.time() > deadline:
                break
            self.stdout.write(f"     🔎 brave: {q!r}")
            candidates = self._brave_search(q, deadline)
            # Fallback to Newegg direct search when Brave gives nothing
            # (often because Brave rate-limited us).
            if not candidates and time.time() < deadline:
                newegg_q = self._newegg_query(product)
                self.stdout.write(f"     🔎 newegg: {newegg_q!r}")
                candidates = self._newegg_search(newegg_q, deadline)
            if not candidates:
                misses += 1
                continue
            # Score + rank
            ranked = sorted(
                [(self._score_image_url(u), u) for u in candidates if u not in seen_urls],
                key=lambda x: -x[0],
            )
            # Try top candidates until one downloads (max 12 attempts per query)
            for _score, url in ranked[:12]:
                if added >= count or time.time() > deadline:
                    break
                if url in seen_urls:
                    continue
                seen_urls.add(url)
                # Be polite between downloads
                time.sleep(0.4)
                data = self._download_image(url)
                if not data:
                    continue
                # Detect actual format from magic bytes -- CDN URLs
                # often lie about their .jpg extension and serve WebP.
                ext = self._detect_image_extension(data)
                # Sanity: if URL ends in jpg/png/etc, prefer that only
                # when the magic bytes agree.
                url_ext_match = re.search(r"\.(jpg|jpeg|png|webp)(?:\?|$)", url.lower())
                if url_ext_match:
                    url_ext = url_ext_match.group(1)
                    if url_ext == "jpeg":
                        url_ext = "jpg"
                    if url_ext != ext:
                        # Trust magic bytes over the URL hint
                        pass
                idx = added
                suffix = "primary" if idx == 0 else f"alt{idx}"
                filename = f"{product.slug}-{suffix}.{ext}"
                img = ProductImage(
                    product=product,
                    alt_text=product.name + (" (primary)" if idx == 0 else f" (alternate {idx})"),
                    display_order=idx,
                    is_primary=(idx == 0),
                )
                img.image.save(filename, ContentFile(data), save=True)
                added += 1
                hits += 1
                self.stdout.write(
                    f"        ✓ fetched {len(data):>7d} bytes  "
                    f"score={_score}  from {url[:60]}..."
                )
                break  # one image per query
        if added == 0:
            misses = max(misses, 1)  # count the overall failure
        return added, hits, misses

    # ------------------------------------------------------------------
    @staticmethod
    def _long_description(entry: dict) -> str:
        s = entry["short_description"]
        brand = entry["brand"].upper()
        cat = entry["category"].replace("-", " ").upper()
        return (
            f"{entry['name']}\n\n"
            f"Brand: {brand}\n"
            f"Category: {cat}\n\n"
            f"{s}\n\n"
            f"Backed by PCCraft's standard warranty and 30-day return policy. "
            f"Every unit ships in manufacturer sealed packaging with full "
            f"documentation and serial number tracking.\n"
        )

    # ------------------------------------------------------------------
    def _print_dry_run(self, vendor: VendorProfile, catalog: list[dict]):
        cnt = Counter(c["category"] for c in catalog)
        self.stdout.write(self.style.NOTICE(
            f"[DRY RUN] {vendor.store_name} ({vendor.store_slug}) -- {vendor.id}"
        ))
        for cat, n in sorted(cnt.items()):
            self.stdout.write(f"  · {cat:<14s} {n} products")
        for entry in catalog:
            self.stdout.write(
                f"      - {entry['brand']:<14s} {entry['name']:<60s} ৳{_taka(entry['base_price'])}"
            )
