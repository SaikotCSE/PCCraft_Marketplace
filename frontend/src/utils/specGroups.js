// The sections of the specification table on a product page, per category.
//
// The keys come from the category's `spec_template`. A key that isn't listed,
// such as one that an admin added later, goes under "More details". Categories
// that aren't listed have few specs and get one plain table.
const GROUPS = {
  cpu: {
    Processor: [
      'socket', 'architecture', 'cores', 'threads', 'base_clock_ghz', 'boost_clock_ghz',
      'total_cache_mb', 'unlocked_multiplier', 'process_node_nm',
    ],
    'Memory and graphics': ['supported_memory_type', 'max_memory_speed_mhz', 'igpu', 'pcie_version'],
    'Power and cooling': ['tdp_w', 'cooler_included'],
  },
  gpu: {
    Graphics: ['boost_clock_mhz', 'cuda_cores', 'stream_processors', 'pcie_version', 'outputs'],
    Memory: ['vram_gb', 'memory_type', 'memory_bus_width_bit'],
    Size: ['length_mm', 'slot_width'],
    Power: ['tdp_w', 'power_connectors', 'recommended_psu_w'],
  },
  motherboard: {
    Board: ['socket', 'chipset', 'form_factor'],
    Memory: ['ram_type', 'ram_slots', 'max_ram_gb', 'max_ram_speed_mhz'],
    'Slots and storage': ['pcie_slots', 'm2_slots', 'm2_slot_details', 'sata_ports'],
    'Network and sound': ['wifi_bluetooth', 'lan_speed_gbps', 'audio_codec'],
  },
  ram: {
    Memory: ['type', 'form_factor', 'capacity_gb', 'modules_in_kit', 'ecc_support', 'rgb'],
    Speed: ['speed_mhz', 'cas_latency', 'voltage_v', 'xmp_expo_profile'],
  },
  ssd: {
    Drive: ['capacity_gb', 'interface', 'form_factor', 'nand_type', 'dram_cache'],
    Speed: ['read_mbps', 'write_mbps'],
    Durability: ['tbw', 'warranty_years'],
  },
  hdd: {
    Drive: ['capacity_gb', 'interface', 'form_factor', 'recording_tech'],
    Speed: ['rpm', 'cache_mb'],
    'Durability and noise': ['workload_rating_tb_y', 'noise_level_db'],
  },
  'power-supply': {
    'Power supply': ['wattage', 'efficiency_rating', 'modular', 'form_factor'],
    Connectors: ['pcie_connectors_count', 'eps_8pin_count', 'sata_connectors'],
    'Cooling and protection': ['fan_size_mm', 'protections', 'warranty_years'],
  },
  'cpu-cooler': {
    Cooler: ['cooler_type', 'socket_support', 'tdp_rating_w'],
    Size: ['height_mm', 'radiator_mm'],
    Fans: ['fan_size_mm', 'fan_count', 'rpm_range', 'noise_level_db', 'rgb'],
  },
  'pc-case': {
    'What fits inside': [
      'form_factors_supported', 'max_gpu_length_mm', 'max_cooler_height_mm', 'radiator_support_mm',
      'drive_bays', 'fan_mounts_count',
    ],
    Case: ['color', 'side_panel_material', 'front_panel_io', 'dimensions_mm', 'weight_kg'],
  },
  monitor: {
    Screen: ['size_inch', 'resolution', 'panel_type', 'curved'],
    'Motion and colour': [
      'refresh_rate_hz', 'response_time_ms', 'adaptive_sync', 'hdr', 'brightness_nits',
      'color_gamut_dci_p3_percent',
    ],
    'Ports and stand': ['ports', 'height_adjustable', 'vesa_mount_mm'],
  },
  laptop: {
    Processor: ['processor_brand', 'processor_model', 'processor_series', 'cores', 'threads', 'npu'],
    'Memory and storage': [
      'memory_size', 'memory_type', 'memory_slot', 'max_memory_size', 'storage', 'storage_slots',
    ],
    Screen: [
      'screen_size', 'display_type', 'resolution', 'brightness', 'refresh_rate', 'display_touch',
      'color_gamut', 'color_support',
    ],
    Graphics: ['gpu_brand', 'gpu_memory_type', 'graphics'],
    'Keyboard, camera and sound': [
      'keyboard', 'touchpad', 'fingerprint', 'webcam', 'built_in_mic', 'audio_technology',
    ],
    Connections: [
      'lan', 'wifi', 'bluetooth', 'dp_port', 'hdmi', 'usb', 'type_c', 'card_reader', 'power_connector',
    ],
  },
};

export const MORE = 'More details';

/**
 * Sorts spec keys into the sections of a category: `[{ title, keys }]`.
 * One section without a title means: show a single plain table.
 */
export function groupSpecs(keys, categorySlug) {
  const sections = Object.entries(GROUPS[categorySlug] ?? {})
    .map(([title, listed]) => ({ title, keys: listed.filter((key) => keys.includes(key)) }))
    .filter((section) => section.keys.length);
  const placed = new Set(sections.flatMap((section) => section.keys));
  const rest = keys.filter((key) => !placed.has(key));

  if (!sections.length) return [{ title: null, keys: rest }];
  return rest.length ? [...sections, { title: MORE, keys: rest }] : sections;
}
