// ProductSpecsTable — renders `product.specs` as labelled rows derived from
// `category.spec_template`.
//
// Two rendering modes (controlled by the `groupBy` prop):
//
//   * flat    (default when `groupBy` is falsy) — single table, all rows
//             in declaration order. Used by the vendor product form's
//             preview and any legacy surface that hasn't opted in.
//
//   * grouped (`groupBy` truthy, typically `groupBy="auto"`) — rows split
//             into AMD/Intel/ATX-style sections (General Specs / Memory /
//             Connectivity / Power / Graphics / Physical / Packaging /
//             Key Features). The group is inferred per row from the spec
//             `key` via a small kebab-case prefix map. Rows that don't
//             match any prefix land in "General Specs".
//
// Per spec §2.7. Falls back to a generic key→value table when no
// spec_template is supplied.
const formatKey = (key) =>
  key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

const renderValue = (value, schema) => {
  if (value === null || value === undefined || value === '') return '—';
  if (schema?.type === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  if (schema?.choices?.length) {
    const match = schema.choices.find((c) => c.value === value);
    if (match) return match.label;
  }
  return String(value);
};

// ---------------------------------------------------------------------------
// Group-inference map. Spec field keys are lower-snake_case ("socket",
// "ram_type_mhz", "max_gpu_length_mm", ...). The first matching prefix
// wins. Order matters — longer prefixes must come first so they aren't
// shadowed by their substring ("max_" before "_", "supported_" before
// nothing, etc.).
// ---------------------------------------------------------------------------
const SPEC_KEY_GROUP_RULES = Object.freeze([
  // Memory
  ['mem_gen', 'Memory'],
  ['memory_gen', 'Memory'],
  ['memory_type', 'Memory'],
  ['memory_speed', 'Memory'],
  ['memory_size', 'Memory'],
  ['memory_capacity', 'Memory'],
  ['memory_modules', 'Memory'],
  ['memory_slots', 'Memory'],
  ['memory_channels', 'Memory'],
  ['ram_type', 'Memory'],
  ['ram_speed', 'Memory'],
  ['ram_capacity', 'Memory'],
  ['ram_size', 'Memory'],
  ['max_ram', 'Memory'],
  ['cache', 'Memory'],

  // Graphics / iGPU / discrete GPU
  ['integrated_graphics', 'Graphics'],
  ['igpu', 'Graphics'],
  ['gpu_chipset', 'Graphics'],
  ['chipset', 'Graphics'],
  ['video', 'Graphics'],
  ['graphics', 'Graphics'],
  ['cuda', 'Graphics'],
  ['stream_processors', 'Graphics'],
  ['gpu_memory', 'Graphics'],
  ['vram', 'Graphics'],
  ['memory_clock', 'Graphics'],
  ['core_clock', 'Graphics'],
  ['boost_clock', 'Graphics'],
  ['gpu_length', 'Graphics'],
  ['gpu_interface', 'Graphics'],
  ['hdmi', 'Connectivity'],
  ['displayport', 'Connectivity'],
  ['dp_version', 'Connectivity'],
  ['usb', 'Connectivity'],
  ['thunderbolt', 'Connectivity'],
  ['wifi', 'Connectivity'],
  ['bluetooth', 'Connectivity'],
  ['ethernet', 'Connectivity'],
  ['lan', 'Connectivity'],
  ['audio', 'Connectivity'],
  ['m_2', 'Connectivity'],
  ['m2_slots', 'Connectivity'],
  ['sata', 'Connectivity'],
  ['pcie', 'Connectivity'],
  ['pci_express', 'Connectivity'],
  ['nvme', 'Connectivity'],

  // Power
  ['wattage', 'Power'],
  ['tdp', 'Power'],
  ['psu', 'Power'],
  ['power', 'Power'],
  ['efficiency', 'Power'],
  ['modular', 'Power'],
  ['power_connector', 'Power'],
  ['power_connectors', 'Power'],

  // Cooling
  ['cooler', 'Cooling'],
  ['cooling', 'Cooling'],
  ['fan', 'Cooling'],
  ['fan_size', 'Cooling'],
  ['noise', 'Cooling'],
  ['tdp_rating', 'Cooling'],
  ['radiator', 'Cooling'],
  ['height_mm', 'Physical'],
  ['length_mm', 'Physical'],
  ['width_mm', 'Physical'],
  ['weight', 'Physical'],
  ['dimension', 'Physical'],
  ['dimensions', 'Physical'],
  ['form_factor', 'Physical'],
  ['socket_support', 'Physical'],
  ['socket', 'Physical'],

  // Cores / architecture (CPU)
  ['core_count', 'Processor'],
  ['core', 'Processor'],
  ['cores', 'Processor'],
  ['threads', 'Processor'],
  ['thread', 'Processor'],
  ['architecture', 'Processor'],
  ['arch', 'Processor'],
  ['process_node', 'Processor'],
  ['lithography', 'Processor'],
  ['base_clock', 'Processor'],
  ['boost_clock_2', 'Processor'],
  ['frequency', 'Processor'],
  ['clock_speed', 'Processor'],

  // Storage specifics
  ['capacity', 'Storage'],
  ['read_speed', 'Storage'],
  ['write_speed', 'Storage'],
  ['read_mbps', 'Storage'],
  ['write_mbps', 'Storage'],
  ['rpm', 'Storage'],
  ['cache_mb', 'Storage'],
  ['interface', 'Storage'],
  ['storage', 'Storage'],
  ['drive_bay', 'Storage'],

  // Display / monitor
  ['screen_size', 'Display'],
  ['panel', 'Display'],
  ['resolution', 'Display'],
  ['refresh_rate', 'Display'],
  ['response_time', 'Display'],
  ['brightness', 'Display'],
  ['aspect_ratio', 'Display'],
  ['color_gamut', 'Display'],
  ['hdr', 'Display'],
  ['display', 'Display'],
  ['monitor', 'Display'],

  // Audio peripherals
  ['driver_size', 'Audio'],
  ['driver', 'Audio'],
  ['impedance', 'Audio'],
  ['sensitivity', 'Audio'],
  ['frequency_response', 'Audio'],
  ['microphone', 'Audio'],
  ['headphone', 'Audio'],
  ['audio_', 'Audio'],

  // Ergonomics / input
  ['switch', 'Input'],
  ['key_switch', 'Input'],
  ['layout', 'Input'],
  ['backlight', 'Input'],
  ['dpi', 'Input'],
  ['polling_rate', 'Input'],
  ['battery_life', 'Input'],
  ['battery', 'Input'],
  ['wireless', 'Input'],
]);

/**
 * Resolve a single spec key to its group label. Defaults to "General
 * Specs" when no prefix matches — mirrors AMD/Intel spec-table fallback
 * rows (Product IDs, Warranty, Package Contents, etc.).
 */
function inferSpecGroup(key) {
  const normalised = String(key).toLowerCase().replace(/-/g, '_');
  for (const [prefix, group] of SPEC_KEY_GROUP_RULES) {
    if (normalised === prefix || normalised.startsWith(`${prefix}_`) || normalised.startsWith(prefix)) {
      return group;
    }
  }
  return 'General Specs';
}

// Canonical display order for grouped tables — earlier = higher on the
// page. Anything not in this list (e.g. fallback groups) sorts after.
const GROUP_ORDER = Object.freeze([
  'General Specs',
  'Processor',
  'Memory',
  'Graphics',
  'Storage',
  'Display',
  'Audio',
  'Input',
  'Connectivity',
  'Power',
  'Cooling',
  'Physical',
  'Other',
]);

const Row = ({ label, value, schema }) => (
  <tr>
    <th className="w-1/3 bg-bg-muted px-3 py-2 text-left text-xs font-medium text-text-secondary">
      {label}
    </th>
    <td className="px-3 py-2 text-xs text-text-primary">
      {renderValue(value, schema)}
      {schema?.unit && typeof value !== 'boolean' && (
        <span className="ml-1 text-text-secondary">{schema.unit}</span>
      )}
    </td>
  </tr>
);

const ProductSpecsTable = ({ specs = {}, specTemplate = null, className = '', groupBy = false }) => {
  const keys = Object.keys(specs);

  if (!keys.length) {
    return (
      <p className="text-xs text-text-secondary">No specifications provided for this product.</p>
    );
  }

  // spec_template shape: { field_key: { type, label, choices?, unit? } }
  const rows = keys.map((k) => ({
    key: k,
    label: specTemplate?.[k]?.label || formatKey(k),
    value: specs[k],
    schema: specTemplate?.[k] ?? null,
  }));

  const wrapperCls = `overflow-hidden rounded-xl border border-border ${className}`;

  if (!groupBy) {
    return (
      <div className={wrapperCls}>
        <table className="w-full text-xs">
          <tbody className="divide-y divide-border">
            {rows.map(({ key, label, value, schema }) => (
              <Row key={key} label={label} value={value} schema={schema} />
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // Grouped mode — bucket each row by inferred group, then render each
  // bucket as its own labelled sub-table. Sub-tables stack vertically
  // with a clear visual separator, matching the AMD/Intel spec-sheet
  // pattern (see docs/newegg-research-2026-07-01.md §3.2).
  const buckets = new Map();
  rows.forEach((row) => {
    const group = inferSpecGroup(row.key);
    if (!buckets.has(group)) buckets.set(group, []);
    buckets.get(group).push(row);
  });

  const orderedGroups = Array.from(buckets.keys()).sort((a, b) => {
    const ai = GROUP_ORDER.indexOf(a);
    const bi = GROUP_ORDER.indexOf(b);
    if (ai === -1 && bi === -1) return a.localeCompare(b);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });

  return (
    <div className="space-y-3">
      {orderedGroups.map((group) => (
        <section key={group} aria-labelledby={`specs-group-${group.replace(/\s+/g, '-')}`}>
          <h4
            id={`specs-group-${group.replace(/\s+/g, '-')}`}
            className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-secondary"
          >
            {group}
          </h4>
          <div className={wrapperCls}>
            <table className="w-full text-xs">
              <tbody className="divide-y divide-border">
                {buckets.get(group).map(({ key, label, value, schema }) => (
                  <Row key={key} label={label} value={value} schema={schema} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
};

export default ProductSpecsTable;