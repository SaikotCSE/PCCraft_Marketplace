"""Seed the categories, brands and compatibility rules from spec §2.7.

Usage::

    python manage.py seed_catalog            # idempotent — only creates rows that don't exist
    python manage.py seed_catalog --reset     # wipes categories/brands/products first (DEV ONLY)

Safe to re-run: rows are matched by slug, and what an admin has changed stays.
New spec fields for existing categories come from ``backfill_category_templates``.
"""
from __future__ import annotations

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.text import slugify

from apps.brands.models import Brand
from apps.categories.models import Category
from apps.compatibility.rules import seed_standard_rules

CATEGORY_TREE: list[dict] = [
    {
        "name": "CPU",
        "slug": "cpu",
        "description": "Processors for desktops, workstations and servers.",
        "spec_template": [
            {"key": "socket", "label": "Socket", "type": "str", "filter": True},
            {"key": "cores", "label": "Cores", "type": "int", "filter": True},
            {"key": "threads", "label": "Threads", "type": "int"},
            {"key": "base_clock_ghz", "label": "Base Clock (GHz)", "type": "float"},
            {"key": "boost_clock_ghz", "label": "Boost Clock (GHz)", "type": "float"},
            {"key": "tdp_w", "label": "TDP (W)", "type": "int", "filter": True},
            {"key": "architecture", "label": "Architecture", "type": "str"},
            {"key": "igpu", "label": "Integrated GPU", "type": "bool", "filter": True},
            {"key": "supported_memory_type", "label": "Supported Memory", "type": "list[str]", "filter": True},
            {"key": "max_memory_speed_mhz", "label": "Max Memory Speed (MHz)", "type": "int"},
            {"key": "pcie_version", "label": "PCIe Version", "type": "str"},
            {"key": "total_cache_mb", "label": "Cache (MB)", "type": "int"},
            {"key": "process_node_nm", "label": "Process (nm)", "type": "int"},
            {"key": "unlocked_multiplier", "label": "Unlocked for Overclocking", "type": "bool"},
            {"key": "cooler_included", "label": "Cooler Included", "type": "bool", "filter": True},
        ],
        "children": [],
    },
    {
        "name": "GPU",
        "slug": "gpu",
        "description": "Discrete graphics cards for gaming and pro workloads.",
        "spec_template": [
            {"key": "vram_gb", "label": "VRAM (GB)", "type": "int", "filter": True},
            {"key": "memory_type", "label": "Memory Type", "type": "str", "filter": True},
            {"key": "tdp_w", "label": "TDP (W)", "type": "int", "filter": True},
            {"key": "length_mm", "label": "Length (mm)", "type": "int", "filter": True},
            {"key": "power_connectors", "label": "Power Connectors", "type": "str"},
            {"key": "slot_width", "label": "Slot Width", "type": "float"},
            {"key": "boost_clock_mhz", "label": "Boost Clock (MHz)", "type": "int"},
            {"key": "memory_bus_width_bit", "label": "Memory Bus (bit)", "type": "int"},
            {"key": "cuda_cores", "label": "CUDA Cores", "type": "int"},
            {"key": "stream_processors", "label": "Stream Processors", "type": "int"},
            {"key": "pcie_version", "label": "PCIe Version", "type": "str"},
            {"key": "outputs", "label": "Video Outputs", "type": "str"},
            {"key": "recommended_psu_w", "label": "Recommended Power Supply (W)", "type": "int"},
        ],
        "children": [],
    },
    {
        "name": "Motherboard",
        "slug": "motherboard",
        "description": "Mainboards for Intel and AMD platforms.",
        "spec_template": [
            {"key": "socket", "label": "Socket", "type": "str", "filter": True},
            {"key": "chipset", "label": "Chipset", "type": "str", "filter": True},
            {"key": "form_factor", "label": "Form Factor", "type": "str", "filter": True},
            {"key": "ram_slots", "label": "RAM Slots", "type": "int"},
            {"key": "ram_type", "label": "RAM Type", "type": "list[str]", "filter": True},
            {"key": "max_ram_gb", "label": "Max RAM (GB)", "type": "int"},
            {"key": "max_ram_speed_mhz", "label": "Max RAM Speed (MHz)", "type": "int"},
            {"key": "pcie_slots", "label": "PCIe Slots", "type": "int"},
            {"key": "m2_slots", "label": "M.2 Slots", "type": "int"},
            {"key": "m2_slot_details", "label": "M.2 Slot Details", "type": "str"},
            {"key": "sata_ports", "label": "SATA Ports", "type": "int"},
            {"key": "wifi_bluetooth", "label": "Wi-Fi and Bluetooth", "type": "bool", "filter": True},
            {"key": "lan_speed_gbps", "label": "LAN Speed (Gbps)", "type": "float"},
            {"key": "audio_codec", "label": "Audio Codec", "type": "str"},
        ],
        "children": [],
    },
    {
        "name": "RAM",
        "slug": "ram",
        "description": "DDR4 / DDR5 memory modules.",
        "spec_template": [
            {"key": "capacity_gb", "label": "Capacity (GB)", "type": "int", "filter": True},
            {"key": "speed_mhz", "label": "Speed (MHz)", "type": "int", "filter": True},
            {"key": "type", "label": "Type", "type": "str", "filter": True},
            {"key": "form_factor", "label": "Form Factor", "type": "str"},
            {"key": "cas_latency", "label": "CAS Latency", "type": "str"},
            {"key": "modules_in_kit", "label": "Modules in the Kit", "type": "int", "filter": True},
            {"key": "voltage_v", "label": "Voltage (V)", "type": "float"},
            {"key": "xmp_expo_profile", "label": "XMP / EXPO Profile", "type": "str"},
            {"key": "ecc_support", "label": "ECC", "type": "bool"},
            {"key": "rgb", "label": "RGB Lighting", "type": "bool", "filter": True},
        ],
        "children": [],
    },
    {
        "name": "SSD",
        "slug": "ssd",
        "description": "Solid-state drives — SATA, NVMe M.2, U.2.",
        "spec_template": [
            {"key": "capacity_gb", "label": "Capacity (GB)", "type": "int", "filter": True},
            {"key": "interface", "label": "Interface", "type": "str", "filter": True},
            {"key": "form_factor", "label": "Form Factor", "type": "str", "filter": True},
            {"key": "read_mbps", "label": "Read (MB/s)", "type": "int"},
            {"key": "write_mbps", "label": "Write (MB/s)", "type": "int"},
            {"key": "nand_type", "label": "NAND Type", "type": "str"},
            {"key": "dram_cache", "label": "DRAM Cache", "type": "bool"},
            {"key": "tbw", "label": "Endurance (TBW)", "type": "int"},
            {"key": "warranty_years", "label": "Warranty (Years)", "type": "int"},
        ],
        "children": [],
    },
    {
        "name": "HDD",
        "slug": "hdd",
        "description": "Hard disk drives for bulk storage.",
        "spec_template": [
            {"key": "capacity_gb", "label": "Capacity (GB)", "type": "int", "filter": True},
            {"key": "rpm", "label": "RPM", "type": "int", "filter": True},
            {"key": "interface", "label": "Interface", "type": "str", "filter": True},
            {"key": "cache_mb", "label": "Cache (MB)", "type": "int"},
            {"key": "form_factor", "label": "Form Factor", "type": "str", "filter": True},
            {"key": "recording_tech", "label": "Recording (CMR / SMR)", "type": "str"},
            {"key": "workload_rating_tb_y", "label": "Workload (TB per Year)", "type": "int"},
            {"key": "noise_level_db", "label": "Noise (dB)", "type": "float"},
        ],
        "children": [],
    },
    {
        "name": "Power Supply",
        "slug": "power-supply",
        "description": "ATX power supplies from 450W to 1300W+.",
        "spec_template": [
            {"key": "wattage", "label": "Wattage (W)", "type": "int", "filter": True},
            {"key": "efficiency_rating", "label": "Efficiency", "type": "str", "filter": True},
            {"key": "modular", "label": "Modularity", "type": "str", "filter": True},
            {"key": "form_factor", "label": "Form Factor", "type": "str", "filter": True},
            {"key": "pcie_connectors_count", "label": "PCIe Connectors", "type": "int"},
            {"key": "eps_8pin_count", "label": "CPU Connectors (8-pin)", "type": "int"},
            {"key": "sata_connectors", "label": "SATA Connectors", "type": "int"},
            {"key": "fan_size_mm", "label": "Fan Size (mm)", "type": "int"},
            {"key": "protections", "label": "Protections", "type": "list[str]"},
            {"key": "warranty_years", "label": "Warranty (Years)", "type": "int"},
        ],
        "children": [],
    },
    {
        "name": "CPU Cooler",
        "slug": "cpu-cooler",
        "description": "Air tower and AIO liquid coolers.",
        "spec_template": [
            {"key": "socket_support", "label": "Sockets Supported", "type": "list[str]", "filter": True},
            {"key": "tdp_rating_w", "label": "TDP Rating (W)", "type": "int", "filter": True},
            {"key": "cooler_type", "label": "Cooler Type", "type": "str", "filter": True},
            {"key": "fan_size_mm", "label": "Fan Size (mm)", "type": "int"},
            {"key": "height_mm", "label": "Height (mm)", "type": "int", "filter": True},
            {"key": "radiator_mm", "label": "Radiator (mm)", "type": "int", "filter": True},
            {"key": "fan_count", "label": "Fans", "type": "int"},
            {"key": "rpm_range", "label": "Fan Speed (RPM)", "type": "str"},
            {"key": "noise_level_db", "label": "Noise (dB)", "type": "float"},
            {"key": "rgb", "label": "RGB Lighting", "type": "bool"},
        ],
        "children": [],
    },
    {
        "name": "PC Case",
        "slug": "pc-case",
        "description": "Mid-tower, full-tower, ITX and open-air chassis.",
        "spec_template": [
            {"key": "form_factors_supported", "label": "Form Factors Supported",
             "type": "list[str]", "filter": True},
            {"key": "max_gpu_length_mm", "label": "Max GPU Length (mm)", "type": "int", "filter": True},
            {"key": "max_cooler_height_mm", "label": "Max Cooler Height (mm)",
             "type": "int", "filter": True},
            {"key": "drive_bays", "label": "Drive Bays", "type": "dict"},
            {"key": "color", "label": "Colour", "type": "str", "filter": True},
            {"key": "side_panel_material", "label": "Side Panel", "type": "str"},
            {"key": "fan_mounts_count", "label": "Fan Mounts", "type": "int"},
            {"key": "radiator_support_mm", "label": "Largest Radiator (mm)", "type": "int"},
            {"key": "front_panel_io", "label": "Front Panel", "type": "str"},
            {"key": "dimensions_mm", "label": "Dimensions (mm)", "type": "str"},
            {"key": "weight_kg", "label": "Weight (kg)", "type": "float"},
        ],
        "children": [],
    },
    {
        "name": "Monitor",
        "slug": "monitor",
        "description": "1080p, 1440p, 4K and ultrawide panels.",
        "spec_template": [
            {"key": "size_inch", "label": "Size (in)", "type": "float", "filter": True},
            {"key": "resolution", "label": "Resolution", "type": "str", "filter": True},
            {"key": "panel_type", "label": "Panel Type", "type": "str", "filter": True},
            {"key": "refresh_rate_hz", "label": "Refresh Rate (Hz)", "type": "int", "filter": True},
            {"key": "response_time_ms", "label": "Response Time (ms)", "type": "float"},
            {"key": "ports", "label": "Ports", "type": "list[str]"},
            {"key": "curved", "label": "Curved", "type": "bool", "filter": True},
            {"key": "adaptive_sync", "label": "Adaptive Sync", "type": "str", "filter": True},
            {"key": "hdr", "label": "HDR", "type": "str"},
            {"key": "brightness_nits", "label": "Brightness (nits)", "type": "int"},
            {"key": "color_gamut_dci_p3_percent", "label": "DCI-P3 Coverage (%)", "type": "int"},
            {"key": "height_adjustable", "label": "Height Adjustable", "type": "bool"},
            {"key": "vesa_mount_mm", "label": "VESA Mount (mm)", "type": "str"},
        ],
        "children": [],
    },
    {
        "name": "Laptop",
        "slug": "laptop",
        "description": "Ultrabooks, gaming laptops and mobile workstations.",
        "spec_template": [
            # Processor ----------------------------------------------------------
            {"group": "Processor", "key": "processor_brand", "label": "Processor Brand", "type": "str", "filter": True},
            {"group": "Processor", "key": "processor_model", "label": "Processor Model", "type": "str"},
            {"group": "Processor", "key": "processor_series", "label": "Processor Series", "type": "str"},
            {"group": "Processor", "key": "cores", "label": "Cores", "type": "int"},
            {"group": "Processor", "key": "threads", "label": "Threads", "type": "int"},
            {"group": "Processor", "key": "npu", "label": "NPU / AI Engine", "type": "str"},
            # Memory --------------------------------------------------------------
            {"group": "Memory", "key": "memory_size", "label": "Memory Size", "type": "str", "filter": True},
            {"group": "Memory", "key": "memory_type", "label": "Memory Type", "type": "str"},
            {"group": "Memory", "key": "memory_slot", "label": "Memory Slot", "type": "str"},
            {"group": "Memory", "key": "max_memory_size", "label": "Max Memory Size", "type": "str"},
            # Storage -------------------------------------------------------------
            {"group": "Storage", "key": "storage", "label": "Storage", "type": "str", "filter": True},
            {"group": "Storage", "key": "storage_slots", "label": "Storage Slots", "type": "str"},
            # Display -------------------------------------------------------------
            {"group": "Display", "key": "screen_size", "label": "Screen Size", "type": "str", "filter": True},
            {"group": "Display", "key": "display_type", "label": "Display Type", "type": "str"},
            {"group": "Display", "key": "resolution", "label": "Resolution", "type": "str"},
            {"group": "Display", "key": "brightness", "label": "Brightness", "type": "str"},
            {"group": "Display", "key": "refresh_rate", "label": "Refresh Rate", "type": "str"},
            {"group": "Display", "key": "display_touch", "label": "Touchscreen", "type": "bool"},
            {"group": "Display", "key": "color_gamut", "label": "Color Gamut", "type": "str"},
            {"group": "Display", "key": "color_support", "label": "Color Support", "type": "str"},
            # Graphics ------------------------------------------------------------
            {"group": "Graphics", "key": "gpu_brand", "label": "GPU Chipset", "type": "str", "filter": True},
            {"group": "Graphics", "key": "gpu_memory_type", "label": "GPU Memory Type", "type": "str"},
            {"group": "Graphics", "key": "graphics", "label": "Graphics Model", "type": "str"},
            # Keyboard / Touch ----------------------------------------------------
            {"group": "Keyboard", "key": "keyboard", "label": "Keyboard", "type": "str"},
            {"group": "Touchpad", "key": "touchpad", "label": "Touchpad", "type": "str"},
            # Camera / Audio ------------------------------------------------------
            {"group": "Camera", "key": "webcam", "label": "Webcam", "type": "str"},
            {"group": "Audio", "key": "built_in_mic", "label": "Built-in Mic", "type": "bool"},
            {"group": "Audio", "key": "audio_technology", "label": "Audio Technology", "type": "str"},
            # Networking ----------------------------------------------------------
            {"group": "Networking", "key": "lan", "label": "LAN", "type": "str"},
            {"group": "Networking", "key": "wifi", "label": "Wi-Fi", "type": "str"},
            {"group": "Networking", "key": "bluetooth", "label": "Bluetooth", "type": "str"},
            # Ports ---------------------------------------------------------------
            {"group": "Ports", "key": "dp_port", "label": "DisplayPort", "type": "str"},
            {"group": "Ports", "key": "hdmi", "label": "HDMI", "type": "str"},
            {"group": "Ports", "key": "usb", "label": "USB", "type": "str"},
            {"group": "Ports", "key": "type_c", "label": "USB Type-C / Thunderbolt", "type": "str"},
            {"group": "Ports", "key": "card_reader", "label": "Card Reader", "type": "str"},
            {"group": "Ports", "key": "power_connector", "label": "Power Connector", "type": "str"},
            # Software / Security ------------------------------------------------
            {"group": "Software", "key": "operating_system", "label": "Operating System", "type": "str"},
            {"group": "Security", "key": "fingerprint", "label": "Fingerprint Sensor", "type": "bool"},
            {"group": "Special Features", "key": "special_features", "label": "Special Features", "type": "str"},
            # Physical & Warranty ------------------------------------------------
            {"group": "Physical", "key": "color", "label": "Color", "type": "str"},
            {"group": "Physical", "key": "weight_kg", "label": "Weight (kg)", "type": "float"},
            {"group": "Warranty", "key": "warranty", "label": "Warranty", "type": "str"},
        ],
        "children": [],
    },
    {
        "name": "Keyboard",
        "slug": "keyboard",
        "description": "Mechanical, membrane and wireless keyboards.",
        "spec_template": [
            {"key": "layout", "label": "Layout", "type": "str", "filter": True},
            {"key": "switch_type", "label": "Switch Type", "type": "str", "filter": True},
            {"key": "connectivity", "label": "Connectivity", "type": "str", "filter": True},
            {"key": "backlit", "label": "Backlit", "type": "bool"},
            {"key": "hot_swap", "label": "Hot-Swappable Switches", "type": "bool", "filter": True},
            {"key": "keycap_material", "label": "Keycaps", "type": "str"},
            {"key": "polling_rate_hz", "label": "Polling Rate (Hz)", "type": "int"},
        ],
        "children": [],
    },
    {
        "name": "Mouse",
        "slug": "mouse",
        "description": "Wired, wireless and ergo mice.",
        "spec_template": [
            {"key": "dpi_max", "label": "Max DPI", "type": "int", "filter": True},
            {"key": "connectivity", "label": "Connectivity", "type": "str", "filter": True},
            {"key": "buttons", "label": "Buttons", "type": "int"},
            {"key": "sensor", "label": "Sensor", "type": "str"},
            {"key": "weight_g", "label": "Weight (g)", "type": "int", "filter": True},
            {"key": "polling_rate_hz", "label": "Polling Rate (Hz)", "type": "int"},
        ],
        "children": [],
    },
    {
        "name": "Headset",
        "slug": "headset",
        "description": "Gaming, studio and conference headsets.",
        "spec_template": [
            {"key": "connectivity", "label": "Connectivity", "type": "str", "filter": True},
            {"key": "driver_mm", "label": "Driver (mm)", "type": "int"},
            {"key": "frequency_hz", "label": "Frequency Response", "type": "str"},
            {"key": "microphone", "label": "Microphone", "type": "bool"},
            {"key": "surround_sound", "label": "Surround Sound", "type": "str", "filter": True},
            {"key": "detachable_mic", "label": "Detachable Microphone", "type": "bool"},
            {"key": "wireless_battery_hr", "label": "Battery Life (Hours)", "type": "int"},
            {"key": "impedance_ohm", "label": "Impedance (Ohm)", "type": "int"},
        ],
        "children": [],
    },
    {
        "name": "Webcam",
        "slug": "webcam",
        "description": "1080p and 4K streaming / conferencing cameras.",
        "spec_template": [
            {"key": "resolution", "label": "Resolution", "type": "str", "filter": True},
            {"key": "fps", "label": "FPS", "type": "int", "filter": True},
            {"key": "connectivity", "label": "Connectivity", "type": "str", "filter": True},
            {"key": "field_of_view", "label": "FOV", "type": "int"},
            {"key": "autofocus", "label": "Autofocus", "type": "bool", "filter": True},
            {"key": "microphone_built_in", "label": "Built-in Microphone", "type": "bool"},
        ],
        "children": [],
    },
    {
        "name": "UPS",
        "slug": "ups",
        "description": "Uninterruptible power supplies.",
        "spec_template": [
            {"key": "capacity_va", "label": "Capacity (VA)", "type": "int", "filter": True},
            {"key": "capacity_watt", "label": "Capacity (W)", "type": "int"},
            {"key": "battery_backup_min", "label": "Battery Backup (min)",
             "type": "int"},
            {"key": "outlets", "label": "Outlets", "type": "int", "filter": True},
            {"key": "transfer_time_ms", "label": "Transfer Time (ms)", "type": "int"},
            {"key": "surge_protection_joules", "label": "Surge Protection (J)", "type": "int"},
        ],
        "children": [],
    },
    {
        "name": "Networking",
        "slug": "networking",
        "description": "WiFi routers, switches, NICs and mesh systems.",
        "spec_template": [
            {"key": "type", "label": "Type", "type": "str", "filter": True},
            {"key": "speed_mbps", "label": "Speed (Mbps)", "type": "int", "filter": True},
            {"key": "wifi_standard", "label": "Wi-Fi Standard", "type": "str", "filter": True},
            {"key": "ports", "label": "Ports", "type": "int"},
            {"key": "mesh_compatible", "label": "Mesh", "type": "bool", "filter": True},
            {"key": "poe_budget_w", "label": "PoE Budget (W)", "type": "int"},
        ],
        "children": [],
    },
    {
        "name": "Accessories",
        "slug": "accessories",
        "description": "Cables, adapters, mounts and other peripherals.",
        "spec_template": [
            {"key": "type", "label": "Type", "type": "str", "filter": True},
            {"key": "compatibility", "label": "Compatibility", "type": "list[str]"},
        ],
        "children": [],
    },
]


BRANDS: list[dict] = [
    {"name": "Intel", "description": "Leading CPU manufacturer.", "is_featured": True},
    {"name": "AMD", "description": "Ryzen CPUs and Radeon GPUs.", "is_featured": True},
    {"name": "NVIDIA", "description": "GeForce and Quadro GPUs.", "is_featured": True},
    {"name": "ASUS", "description": "Motherboards, GPUs, laptops, monitors.", "is_featured": True},
    {"name": "MSI", "description": "Gaming motherboards, GPUs, laptops.", "is_featured": True},
    {"name": "Gigabyte", "description": "Motherboards and GPUs.", "is_featured": False},
    {"name": "ASRock", "description": "Motherboards for every socket.", "is_featured": False},
    {"name": "Corsair", "description": "PSUs, RAM, coolers, cases, peripherals.",
     "is_featured": True},
    {"name": "G.Skill", "description": "Enthusiast-grade RAM kits.", "is_featured": False},
    {"name": "Kingston", "description": "SSDs, RAM and flash drives.", "is_featured": False},
    {"name": "Samsung", "description": "NVMe SSDs and monitors.", "is_featured": True},
    {"name": "WD (Western Digital)", "description": "HDDs, SSDs and storage.",
     "is_featured": False},
    {"name": "Seagate", "description": "Hard drives and NAS storage.", "is_featured": False},
    {"name": "Crucial", "description": "Micron's consumer SSD/RAM brand.",
     "is_featured": False},
    {"name": "NZXT", "description": "PC cases, AIO coolers, PSUs.", "is_featured": True},
    {"name": "Lian Li", "description": "Premium aluminium cases.", "is_featured": False},
    {"name": "Cooler Master", "description": "Coolers, cases, PSUs.", "is_featured": False},
    {"name": "be quiet!", "description": "Silent PSUs and coolers.", "is_featured": False},
    {"name": "Noctua", "description": "Premium air coolers and fans.", "is_featured": True},
    {"name": "Arctic", "description": "Affordable air coolers and thermal paste.",
     "is_featured": False},
    {"name": "Deepcool", "description": "Cases, coolers and PSUs.", "is_featured": False},
    {"name": "EVGA", "description": "GPUs and PSUs.", "is_featured": False},
    {"name": "Zotac", "description": "Compact GPUs and mini PCs.", "is_featured": False},
    {"name": "Sapphire", "description": "AMD GPU AIB partner.", "is_featured": False},
    {"name": "PowerColor", "description": "AMD GPU AIB partner.", "is_featured": False},
    {"name": "Logitech", "description": "Peripherals — mice, keyboards, webcams.",
     "is_featured": True},
    {"name": "Razer", "description": "Gaming peripherals and laptops.", "is_featured": True},
    {"name": "SteelSeries", "description": "Esports peripherals.", "is_featured": False},
    {"name": "HyperX", "description": "Headsets, keyboards and mice.", "is_featured": False},
    {"name": "Sony", "description": "INZONE gaming headsets and monitors.",
     "is_featured": False},
    {"name": "Acer", "description": "Predator gaming monitors and laptops.",
     "is_featured": False},
    {"name": "LG", "description": "Ultragear and UltraFine monitors.", "is_featured": False},
    {"name": "BenQ", "description": "MOBIUZ and ZOWIE monitors.", "is_featured": False},
    {"name": "Dell", "description": "Alienware and UltraSharp monitors.",
     "is_featured": False},
    {"name": "TP-Link", "description": "Networking — routers, switches, mesh.",
     "is_featured": False},
    {"name": "Netgear", "description": "Nighthawk routers and switches.",
     "is_featured": False},
    {"name": "Asus ROG", "description": "Republic of Gamers line.", "is_featured": False},
    {"name": "APC", "description": "Back-UPS and Smart-UPS line.", "is_featured": False},
    {"name": "CyberPower", "description": "UPS systems and PDUs.", "is_featured": False},
]


# Slugs used by earlier versions of this command.
LEGACY_SLUGS = {
    "cpus": "cpu",
    "gpus": "gpu",
    "motherboards": "motherboard",
    "power-supplies": "power-supply",
    "cpu-coolers": "cpu-cooler",
    "pc-cases": "pc-case",
    "monitors": "monitor",
    "laptops": "laptop",
    "keyboards": "keyboard",
    "mice": "mouse",
    "headsets": "headset",
    "webcams": "webcam",
}


class Command(BaseCommand):
    help = "Create the standard categories, brands and compatibility rules that are missing."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Wipe brands, categories and products first (DEV ONLY).",
        )

    @transaction.atomic
    def handle(self, *args, **options) -> None:
        if options.get("reset"):
            if not settings.DEBUG:
                raise CommandError("--reset deletes the whole catalog; it needs DEBUG=True.")
            from apps.products.models import Product
            Product.all_objects.all().delete()
            Category.all_objects.all().delete()
            Brand.all_objects.all().delete()
            self.stdout.write(self.style.WARNING("Catalog wiped."))

        merge_legacy_categories(self.stdout.write)
        created = 0
        for position, entry in enumerate(CATEGORY_TREE):
            parent, is_new = self._category(entry, display_order=position)
            created += is_new
            for idx, child in enumerate(entry["children"]):
                created += self._category(child, parent=parent, display_order=idx)[1]
        self.stdout.write(self.style.SUCCESS("Created %d categories." % created))

        created = 0
        for idx, entry in enumerate(BRANDS):
            slug = slugify(entry["name"])
            if not Brand.all_objects.filter(slug=slug).exists():
                Brand.objects.create(slug=slug, display_order=idx, **entry)
                created += 1
        self.stdout.write(self.style.SUCCESS("Created %d brands." % created))

        # Without these the PC builder would call every build compatible.
        seed_standard_rules()
        self.stdout.write(self.style.SUCCESS("The standard compatibility rules are there."))

    @staticmethod
    def _category(entry: dict, **fields) -> tuple[Category, bool]:
        """The category with this slug, archived or not, and whether it's new."""
        found = Category.all_objects.filter(slug=entry["slug"]).order_by("-is_active").first()
        if found:
            return found, False
        return Category.objects.create(
            slug=entry["slug"],
            name=entry["name"],
            description=entry.get("description", ""),
            spec_template=entry.get("spec_template", []),
            **fields,
        ), True


def merge_legacy_categories(log=lambda message: None) -> None:
    """Fold the plural categories older seeds created into the real ones.

    Products, sub-categories and compatibility rules move over first, so
    nothing is lost with the empty shell.
    """
    from apps.compatibility.models import CompatibilityRule
    from apps.products.models import Product

    for old_slug, slug in LEGACY_SLUGS.items():
        legacy = Category.all_objects.filter(slug=old_slug).first()
        if legacy is None:
            continue
        category = Category.all_objects.filter(slug=slug).first()
        if category is None:
            legacy.slug = slug
            legacy.save(update_fields=["slug", "updated_at"])
            log("Renamed category %s to %s" % (old_slug, slug))
            continue
        Product.all_objects.filter(category=legacy).update(category=category)
        Category.all_objects.filter(parent=legacy).update(parent=category)
        CompatibilityRule.all_objects.filter(category_a=legacy).update(category_a=category)
        CompatibilityRule.all_objects.filter(category_b=legacy).update(category_b=category)
        if not category.spec_template:
            category.spec_template = legacy.spec_template
            category.save(update_fields=["spec_template", "updated_at"])
        legacy.delete()
        log("Merged category %s into %s" % (old_slug, slug))
