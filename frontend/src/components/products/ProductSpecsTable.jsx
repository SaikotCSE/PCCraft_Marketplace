// The specifications of a product as tables, one per section of its category
// (see utils/specGroups). Labels come from the category's `spec_template`.
import { groupSpecs } from '@utils/specGroups';

const formatKey = (key) =>
  key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

const renderValue = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([key, part]) => `${formatKey(key)}: ${part}`)
      .join(', ');
  }
  return String(value);
};

const SpecTable = ({ keys, labels, specs }) => (
  <div className="overflow-hidden rounded-xl border border-border bg-surface">
    <table className="w-full text-sm">
      <tbody className="divide-y divide-border">
        {keys.map((key) => (
          <tr key={key}>
            <th
              scope="row"
              className="w-2/5 bg-bg-muted px-4 py-2.5 text-left font-medium text-text-secondary"
            >
              {labels.get(key) || formatKey(key)}
            </th>
            <td className="break-words px-4 py-2.5 text-text-primary">{renderValue(specs[key])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const ProductSpecsTable = ({ product }) => {
  const specs = product.specs ?? {};
  const keys = Object.keys(specs);
  if (!keys.length) {
    return (
      <p className="text-sm text-text-secondary">No specifications provided for this product.</p>
    );
  }

  const labels = new Map(
    (product.category?.spec_template ?? []).map(({ key, label }) => [key, label]),
  );
  const sections = groupSpecs(keys, product.category?.slug);
  if (sections.length === 1) return <SpecTable keys={sections[0].keys} labels={labels} specs={specs} />;

  return (
    <div className="-mb-6 gap-6 md:columns-2">
      {sections.map((section, index) => (
        <section
          key={section.title}
          className="break-inside-avoid pb-6"
          aria-labelledby={`specs-section-${index}`}
        >
          <h3
            id={`specs-section-${index}`}
            className="mb-2 text-sm font-semibold text-text-primary"
          >
            {section.title}
          </h3>
          <SpecTable keys={section.keys} labels={labels} specs={specs} />
        </section>
      ))}
    </div>
  );
};

export default ProductSpecsTable;
