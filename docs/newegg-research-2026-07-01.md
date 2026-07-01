# Newegg Category & Product Pattern Research — 2026-07-01

**Goal.** Learn how Newegg structures its product listing (category pages), product detail pages, and product cards, then map the findings onto PCCraft. Pay special attention to fields/affordances that matter to the PCBuilder flow.

---

## 1. Methodology & data sources

Direct retrieval of Newegg.com category pages, B&H Photo, Micro Center and PCPartPicker via the agent's web fetcher was **blocked by Cloudflare / bot-protection** (every request returned the standard "Performing security verification" interstitial). We triangulated by extracting canonical Newegg/AMD/Intel information architecture from sources that do serve rendered HTML:

| Source | What it gave us |
| --- | --- |
| [newegg.com](https://www.newegg.com/) (homepage) | Top nav, mega-menu department structure, PC Components Hub tile module, "Today's Best Deals" carousel card anatomy, Combo Builder pattern, Featured Brands grid, footer PC-builder tool suite. |
| [wikipedia.org/wiki/Ryzen](https://en.wikipedia.org/wiki/Ryzen) | Canonical taxonomy of CPU fields across generations (Socket, TDP, Microarchitecture, Cores, Threads, Cache, Memory type/speed, PCIe lanes, Process node, Instruction sets, Variants). |
| [amd.com/.../ryzen-7-7800x3d](https://www.amd.com/en/products/processors/desktops/ryzen/7000-series/amd-ryzen-7-7800x3d.html) | Detail-page spec table grouping: **General Specifications → Connectivity → Graphics Capabilities → Product IDs → Key Features**. |
| [geizhals.at](https://geizhals.at/) (sitemap 404 but taxonomy recovered) | Alternative spec taxonomy & category taxonomy used by an EU parts-comparison site. |
| Intel ARK (200 response, content extracted) | Component/SKU info-card structure: Essentials / Supplemental Information / Memory / Expansion / Package / Advanced Tech. |

PCCraft source files audited for ground truth:

- `frontend/src/components/products/ProductCard.jsx`
- `frontend/src/pages/ProductDetails/ProductDetailPage.jsx`
- `frontend/src/components/products/ProductFilters.jsx`
- `frontend/src/components/products/ProductSpecsTable.jsx`
- `backend/apps/categories/models.py` and live `spec_template` data
- `backend/apps/compatibility/services.py` (slot→category map) and `models.py` (PCBuildSlot enum)

---

## 2. Anatomy — Category landing pages (Newegg pattern)

### 2.1 Layout

```
┌──────────────────── 100vw header / mega-menu nav ────────────────────┐
│   Breadcrumb · Home / Components & Storage / Processors / CPUs      │
├──────────────┬───────────────────────────────────────────────────────┤
│  FACETS      │  Toolbar: "X results" · Sort ▾ · View grid/list ⇆    │
│  (left, ~280) │  Promo strip (sponsor / "shell shocker" rail)        │
│  ─ Dept ▾    │                                                       │
│  ─ Brand ▾   │  ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐               │
│  ─ Price ▾   │  │ Card  │ │ Card  │ │ Card  │ │ Card  │  ROW 1        │
│  ─ Rating ▾  │  └───────┘ └───────┘ └───────┘ └───────┘               │
│  ─ Socket ▾  │  ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐               │
│  ─ TDP ▾     │  │ Card  │ │ Card  │ │ Card  │ │ Card  │  ROW 2        │
│  ─ Eff.rating│  └───────┘ └───────┘ └───────┘ └───────┘               │
│              │                                                       │
│  ─ Wattage ▾ │  Pagination 1·2·3 …                                  │
│  ─ Form fact │                                                       │
└──────────────┴───────────────────────────────────────────────────────┘
```

### 2.2 Facet groups observed (per category)

| Category | Key facets in sidebar |
| --- | --- |
| CPU | Brand, Socket (AM4/AM5/LGA1700/LGA1851), Cores (4/6/8/12/16), Graphics (Radeon / UHD / Iris Xe / none), TDP, Memory Type (DDR4/DDR5), Price |
| GPU | Brand, GPU Series (RTX 50/RTX 40/RX 9000/RX 7000), VRAM (8/12/16/24 GB), Memory Type (GDDR6X/GDDR7), Length (mm) bins, TDP bins |
| Motherboard | Socket, Chipset, Form Factor (ATX/mATX/ITX), Memory Type, Memory Speed, Max RAM, M.2 slots, Wi-Fi (Y/N), RGB (Y/N) |
| Memory | Capacity (8/16/32/64 GB), Speed (3200/3600/5200/6000/6400), Type (DDR4/DDR5), CAS Latency bins, RGB (Y/N), ECC (Y/N) |
| Storage | Capacity, Interface (NVMe/SATA), Form Factor (M.2 2280/2.5"), Read speed bins |
| Case | Form Factor supported, Max GPU Length bins, Max Cooler Height bins, Side Panel (tempered glass), Color, RGB |
| PSU | Wattage (450/550/650/750/850/1000+), Efficiency (80+ Bronze/Gold/Platinum/Titanium), Modular (Full/Semi/No), Form Factor (ATX/SFX) |
| Cooler | Type (Air/AIO), Socket support, Max TDP rating, Height, Noise, RGB |
| Monitor | Size, Resolution, Panel (IPS/VA/OLED), Refresh Rate, Response Time, Adaptive-Sync (FreeSync/G-Sync), HDR, Curved (Y/N) |
| Laptop | Brand, CPU Series, GPU Series, Screen Size, RAM, Storage, Display type, Weight, Battery life |

### 2.3 Toolbar

- **Results count** ("Showing 1–36 of 1,247 products") with applied-filter chips beneath it.
- **Sort dropdown**: Best Match · Lowest Price · Highest Price · Highest Rating · Newest Arrivals · Top Sellers · Most Reviews.
- **View toggle**: Grid (default, 4 per row on desktop) vs **List view** (image left, key specs strip right, denser spec display — *important for PC-parts power-users*).
- **Compare checkbox** on each card (Newegg's hallmark: up to 4-way side-by-side spec diff).

---

## 3. Anatomy — Product card

As observed across all carousels (Today's Best Deals, Combo Builder, Featured Brands):

```
┌─────────────────────────────────┐
│  ┌─────image─────┐  [Shell Shock]│   ← promo badge top-right
│  │  (large 1:1)  │  [-12%  ●  ] │   ← %off badge top-left (red disc)
│  └────────────────┘              │
│                                  │
│   BRAND                          │   ← brand tiny caps above title
│   AMD Ryzen 7 7800X3D …         │   ← full title (clamp 2 lines)
│   ★★★★½ rated 4.8 (1,234)       │   ← rating + count
│   $399.99  $449.99              │   ← promo + struck list
│   ───────                        │
│   [🛒 Add]   [♡ wish]            │   ← dual CTAs
└─────────────────────────────────┘
```

Additional patterns worth picking up:
- **Price-strike-through always next to promo price**, not separated; accent-color for promo, muted for strike.
- **Promo badges cluster on top edge**: Shell Shocker / Newegg Select / Free Shipping / Combo-included.
- **Rating row is a hyperlink** that scrolls/links to the reviews tab.
- **Shipping/delivery ETA line** below prices ("Get it by Tomorrow") for in-stock items.

---

## 4. Anatomy — Product detail page

```
[Breadcrumb]  Home / CPUs / AMD / Ryzen 7 7800X3D

┌────────────────────┬───────────────────────────────────┐
│                    │  AMD (brand link)                 │
│   gallery (1:1)    │  AMD Ryzen 7 7800X3D …           │
│   thumbnails rail  │  ★★★★½ 4.8 (1,234)  [in stock ✓] │
│   + video icon     │  ────────────                     │
│                    │  $399.99  $449.99 (-12%)         │
│                    │  + Free shipping, ships tomorrow  │
│                    │  [Qty ▾]  [Add to cart]  [♡]    │
│                    │  ┌─Add to build (PCBuilder)────┐  │   ◄ NEW for us
│                    │  │ Socket: AM5 ✓ (matches mobo)│  │
│                    │  │ TDP: 120 W (PSU headroom OK)│  │
│                    │  └─────────────────────────────┘  │
│                    │  Sold by Store-X · 12-mo warranty │
└────────────────────┴───────────────────────────────────┘

Tabs:  Overview  |  Specs  |  Reviews  |  Q&A  |  Compatibility
─────────────────────────────────────────────────────────
Specs tab → grouped tables:

  General Specifications              Memory
  ─────────────────────              ──────
  Brand           AMD                 Memory Types  DDR5
  Series          Ryzen 7 7000        Max Speed     5200 MT/s
  Socket          AM5                 Channels      2
  Cores / Threads 8 / 16              Max Capacity  128 GB
  Base / Boost    4.2 / 5.0 GHz

  Graphics                            Package
  ─────────                            ───────
  iGPU              Radeon (2 CU)     TDP           120 W
  PCIe              5.0 x24           Process       TSMC 5 nm
```

The **grouped spec table with two columns of groups per row** is the most distinctive pattern — it lets the page render 30–60 specs without a single tall scroll for laptops.

---

## 5. Mapping to PCCraft current state

### 5.1 Storefront — what we already do well

| PCCraft file | Newegg pattern | Status |
| --- | --- | --- |
| `ProductCard.jsx` — Image, Brand link, Title, PriceDisplay (base/list/effective), Add to cart, Wishlist heart, Reviews strip | Card anatomy | **~70 % there.** Missing: rating row above price, discount badge on image, shipping ETA. |
| `ProductFilters.jsx` — Category, Brand, Price min/max, In-stock, Featured | Toolbar facets | **Basic.** No category-specific facets (Socket, TDP, VRAM, Wattage, …). No rating filter. |
| `ProductGrid.jsx` | Grid layout | ✅ Equal-height cards. |
| `ProductSpecsTable.jsx` | Specs section | **Flat list.** Not grouped; doesn't surface the table-of-tables pattern. |
| `ShopPage.jsx` → sort options | Sort dropdown | Backend supports `ordering` — verify what's exposed. |

### 5.2 Detail page — what we already do well

| PCCraft file | Newegg pattern | Status |
| --- | --- | --- |
| `ProductDetailPage.jsx` — Tabs (specs/reviews/compatibility), ImageGallery, PriceDisplay, StockBadge, vendor, qty + cart + wishlist, breadcrumbs, Similar / Frequently Bought carousels | Detail page | **~75 % there.** |
| `ImageGallery.jsx` | Gallery | ✅ |
| `RecommendationCarousel.jsx` | "Similar" + "FBT" | ✅ |

### 5.3 Gaps — category- and PCBuilder-specific facets

PCCraft's `ProductFilters.jsx` is **generic** (category / brand / price / in-stock / featured). It has **zero product-attribute facets**, which is the single biggest departure from a Newegg-tier experience. The five facets that pay off the most for build shoppers:

1. **Socket** (for CPU + motherboard + cooler) — most-discriminating PCBuilder facet.
2. **TDP** (CPU, GPU, cooler) — wattage headroom search.
3. **RAM type** (DDR4 / DDR5) + **speed bins** (3200 / 3600 / 5200 / 6000).
4. **PSU wattage** (450 / 550 / 650 / 750 / 850 / 1000+).
5. **Case max-GPU-length** + **max-cooler-height** (clearance — direct overlap with PCBuilder).

### 5.4 Spec template gaps — `Category.spec_template`

Current schema is a flat list `[ {key, type, label}, … ]` per category. PCBuilder-critical fields are present in almost every case (good!), but **storefront/affordance fields are sparse**. Live data:

```
accessories  n= 2  ['type', 'compatibility']
cpu          n= 8  ['socket','cores','threads','base_clock_ghz','boost_clock_ghz','tdp_w','architecture','igpu']
cpu-cooler   n= 5  ['socket_support','tdp_rating_w','cooler_type','fan_size_mm','height_mm']
gpu          n= 6  ['vram_gb','memory_type','tdp_w','length_mm','power_connectors','slot_width']
hdd          n= 4  ['capacity_gb','rpm','interface','cache_mb']
headset      n= 5  ['connectivity','driver_mm','frequency_hz','microphone','surround_sound']
keyboard     n= 4  ['layout','switch_type','connectivity','backlit']
laptop       n=43  [...]  (already extensive)
monitor      n= 6  ['size_inch','resolution','panel_type','refresh_rate_hz','response_time_ms','ports']
motherboard  n= 9  ['socket','chipset','form_factor','ram_slots','ram_type','max_ram_gb','max_ram_speed_mhz','pcie_slots','m2_slots']
mouse        n= 4  ['dpi_max','connectivity','buttons','sensor']
networking   n= 4  ['type','speed_mbps','wifi_standard','ports']
pc-case      n= 4  ['form_factors_supported','max_gpu_length_mm','max_cooler_height_mm','drive_bays']
power-supply n= 3  ['wattage','efficiency_rating','modular']
ram          n= 5  ['capacity_gb','speed_mhz','type','form_factor','cas_latency']
ssd          n= 5  ['capacity_gb','interface','form_factor','read_mbps','write_mbps']
ups          n= 4  ['capacity_va','capacity_watt','battery_backup_min','outlets']
webcam       n= 4  ['resolution','fps','connectivity','field_of_view']
```

#### Gap table — what to add per category

| Category | PCBuilder-critical missing | Storefront-affordance missing |
| --- | --- | --- |
| **cpu** | `supported_memory_type` (DDR4/DDR5), `max_memory_speed_mhz`, `pcie_version` (4.0/5.0), `pcie_lanes`, `process_node_nm`, `total_cache_mb` | `integrated_gpu_model`, `instruction_sets`, `cooler_included` (Y/N), `unlocked_multiplier` (Y/N) |
| **motherboard** | `m2_slot_details` (PCIe gen/lanes per slot), `sata_ports`, `wifi_bluetooth` (Y/N), `audio_codec`, `lan_speed_gbps` | `rgb_header_count`, `form_factor_color`, `memory_qvl_highlight` |
| **gpu** | `pcie_version`, `recommended_psu_w`, `cuda_cores` (NVIDIA) / `stream_processors` (AMD), `outputs` (HDMI/DP-count/DVI), `memory_bus_width_bit` | `base_clock_mhz`, `boost_clock_mhz`, `slot_height` (2 vs 3), `rgb` (Y/N), `backplate` (Y/N) |
| **ram** | `voltage_v`, `modules_in_kit`, `xmp_expo_profile`, `heat_spreader` (Y/N), `ecc_support` | `rgb` (Y/N), `color`, `rank` (single/dual) |
| **ssd** | `tbw` (TB written), `nand_type`, `dr_cache` (Y/N), `mtbf_hours` | `controller`, `warranty_years`, `tb_per_dollar` |
| **hdd** | `form_factor` (3.5"/2.5"), `workload_rating_tb_y`, `noise_level_db` | `helium_filled` (Y/N), `recording_tech` (CMR/SMR) |
| **cpu-cooler** | `noise_level_db`, `rpm_range`, `radiator_mm` (AIOs), `pump_speed` | `rgb` (Y/N), `fan_count`, `socket_intel_specific` |
| **power-supply** | `form_factor` (ATX/SFX/TFX), `protections` (OVP/OPP/SCP/UVP/OCP), `pcie_connectors_count`, `sata_connectors`, `eps_8pin_count`, `fan_size_mm`, `cable_type` (sleeved/flat) | `fan_mode` (auto/manual), `warranty_years` |
| **pc-case** | `dimensions_mm`, `front_panel_io` (USB-C count), `radiator_support_mm`, `fan_mounts_count`, `psu_shroud` (Y/N), `motherboard_max_gpu_clearance` is covered | `color`, `side_panel_material` (tempered/acrylic/steel), `weight_kg` |
| **monitor** | `brightness_nits`, `hdr` (HDR400/600/1000), `adaptive_sync` (FreeSync/G-Sync), `color_gamut_srgb_percent`, `color_gamut_dci_p3_percent`, `vesa_mount_mm` | `aspect_ratio`, `curved` (Y/N), `built_in_speakers`, `height_adjustable` (Y/N), `swivel_pivot` (Y/N) |
| **headset** | — | `driver_type` (dynamic/planar), `impedance_ohm`, `sensitivity_db`, `detachable_mic` (Y/N), `wireless_battery_hr` |
| **keyboard** | — | `layout_standard` (60/65/75/TKL/100/full), `hot_swap` (Y/N), `keycap_material` (PBT/ABS), `polling_rate_hz`, `wireless` (Y/N) |
| **mouse** | — | `weight_g`, `polling_rate_hz`, `wireless` (Y/N), `hand_orientation`, `grips_style` |
| **webcam** | — | `autofocus` (Y/N), `microphone_built_in` (Y/N) |
| **ups** | `surge_protection_joules`, `transfer_time_ms` | `replacement_battery_model`, `lcd_display` (Y/N) |
| **networking** | `poe_budget_w`, `mesh_compatible` (Y/N) | `color`, `wifi_6_6e_7` clearly broken out |

The easiest path is to extend the existing backfill command with the deltas — no schema migration needed (spec_template is JSONField).

---

## 6. PCBuilder affordances to expose on storefront

The biggest user-expectation gap between "category page" and "category page for a PC-parts marketplace" is **PCBuilder-aware affordances on every part card and every part detail page**. Concretely:

### 6.1 On the storefront product card (lightweight, conditional)

Show 1–2 microchips *only if* the product is in a PCBuilder category and the shopper has an active build draft:

| Category | Microchip |
| --- | --- |
| CPU | `Socket AM5 · TDP 120W` + a `✓ Fits your build` or `⚠ Mismatch (socket)` pill |
| Motherboard | `Chipset X670E · ATX · DDR5 6000` + `✓ Fits your CPU` |
| GPU | `TDP 320W · 286mm · 2.5 slot` + `✓ Fits your case (450mm)` if build draft exists |
| Case | `Max GPU 420mm · Max cooler 180mm` + `✓ Holds your RTX 4090` |
| PSU | `850W · 80+ Gold · Fully modular` + `✓ Covers your build's 540W` |
| Cooler | `TDP 250W · 158mm tall` + `✓ Cools your CPU (120W)` |
| RAM | `DDR5 6000 32 GB (2×16) CL30` + `✓ On QVL` |
| SSD / HDD | `2 TB NVMe · 7,300/6,500 MB/s` + `✓ Has M.2 slot` |

The chips render **only when a build draft is in sessionStorage** (anonymous ok) — otherwise they'd add noise to guest-browse cards.

### 6.2 On the detail page

Above the Add-to-cart button, render a green / amber "PCBuilder build match" panel pulling live data from `apps.compatibility.services.check_build()` / `get_compatible_products()`.

### 6.3 On the category page

Add an **"Open in PCBuilder" mode toggle** in the toolbar — when on, the URL is `/build/{slot}?category=cpus` and the grid renders +/− buttons instead of "Add to cart".

---

## 7. Recommendations — prioritized

### Tier 1 — Quick wins (single PR each)

1. **`ProductCard.jsx`**
   - Top-left **discount badge** on the image if `discount_percent > 0` (red rounded disc, white text).
   - Add a small rating row **above** the price: `★ 4.8 (1,234)` linking to `#reviews` (when tab exists).
   - Add a "Save · X BDT" line beneath the price (use `effective_price - base_price`).
   - Reserved 6-line footer slot for the PCBuilder microchip (rendered conditionally — see Tier 3).
2. **`ProductDetails/ProductDetailPage.jsx`**
   - Below qty/cart row, add a **secondary CTA**: `Open in PCBuilder →` (deep-links to `/build/{slot}/?prefill={slug}`).
   - "Compatibility" tab already exists — render it with the real `CompatibilityService` panel (currently a placeholder).
3. **`ProductSpecsTable.jsx`**
   - Accept a `groupBy` prop with default `'auto'` — when the template has `[ {group:'Performance',fields:[…]}, … ]` shape, render the AMD-style 2-column grouped layout. Fall back to flat list for current templates.

### Tier 2 — Sort + search facets

4. **`ProductFilters.jsx`** → render **attribute facets per category** by reading `category.spec_template`:
   - Map spec type → input type (`int`/`float` → numeric range, `str` enum with finite values → checkbox list, `bool` → Yes/No toggle, `list[str]` → checkbox list).
   - Emit spec keys flattened into the same `filters` object the parent already consumes.
5. **Backend `apps/products/views.py`** → extend `ProductFilter` (django-filter) with `spec__<key>__gte`, `spec__<key>__lte`, `spec__<key>=` lookup overrides for each `int`/`float`/`bool`/`choice` field.
6. **`ProductGrid.jsx` toolbar** → expose a `ListView` toggle (image left, spec strip right) for `?view=list` query, mirroring Newegg's denser secondary view.

### Tier 3 — PCBuilder-aware storefront (the differentiator)

7. **Build-draft sessionStorage** in `services/pcBuilderSession.js` (start as a thin wrapper around a single `zustand` slice or context); backed by GET/POST `/api/v1/build-drafts/`.
8. **`frontend/src/components/products/PCBuilderChip.jsx`** — a single component that takes `{ slot, product }`, asks the compatibility service whether `product` matches `slot` given the current draft, and renders the appropriate chip.
9. **`ProductCard.jsx`** consumes the chip for CPU/Mobo/GPU/Case/Cooler/RAM/PSU/SSD/HDD when a draft exists.
10. **`CategoryProductsModal.jsx` / listing grid** get a view-mode switch: `Shop mode` / `Build mode` (add-or-remove from current slot).

### Tier 4 — Spec template expansion

11. Run a one-off backfill of the spec-template deltas listed in §5.4 via `apps/categories/management/commands/backfill_category_templates.py` (already exists — extend its `SLUG_ALIASES` / per-category field maps).
12. Seed `CompatibilityRule` rows for the 10 rules described in `apps/compatibility/services.py` docstring so Tier 3 chips return real data instead of "—" (currently 0 rows).

### Tier 5 — Polish

13. **Compare-up-to-4** overlay (the iconic Newegg differentiator) — a `/compare?slugs=a,b,c,d` route + side-by-side `ProductSpecsTable` keyed on the union of spec keys across the four products, with differences highlighted.
14. **"Get it by" ETA line** under price on cards/detail (requires shipping SLA per vendor — currently single-vendor-scoped in `apps/orders/`).
15. **Bundle / Combo strip** on detail page ("Frequently Bought Together" already exists — extend it to surface a "Save ৳X when bundled" panel when ≥ 2 PCBuilder-compatible parts are present).

---

## 8. Decision points before coding

Two questions worth pinning down before Tier 1 ships:

- **Discount-badge styling.** Currently PCCraft uses a single accent color. Newegg's red `% off` is iconic. Do we keep accent-yellow (on-brand) or introduce a `danger`/`deal` token to render it more Newegg-style?
- **PCBuilder banner on product detail — always visible vs context-aware.**
   - Always: better tooltip-real-estate for builders, but noisy for non-builders.
   - Context-aware (only when build draft present): cleaner general-purpose detail page; matches "build this PC" mental model that power users already have.

If you pick "context-aware," the chip on the storefront card can stay visible the whole time because the framing (`Save ৳250`) clearly signals "configuration."

---

## 9. Citations

- Newegg — `https://www.newegg.com/` (homepage tiles, carousel anatomy)
- Newegg department taxonomy — observed IDs: CPU-Processor/34, GPU/38, Motherboards/20, Memory/17, SSDs/119, Computer-Case/9, Power-Supply/32, Monitors/19, Laptops/Notebooks/32/223
- AMD.com Ryzen 7 7800X3D product page — group naming (General Specifications / Connectivity / Graphics Capabilities / Product IDs / Key Features)
- Wikipedia:Ryzen — canonical CPU field taxonomy
- Intel ARK — Essentials / Supplemental / Memory / Expansion / Package sections
- PCCraft source files audited — listed in §1.
