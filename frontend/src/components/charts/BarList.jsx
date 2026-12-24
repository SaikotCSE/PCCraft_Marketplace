// BarList — amounts to compare: a name, the amount and a bar per row. The
// bars share one colour and one baseline, so they are easy to compare.

/** The first rows, with all the others taken together as "Other". */
const withOther = (rows, limit) => {
  if (rows.length <= limit) return rows;
  const rest = rows.slice(limit - 1).reduce((sum, { value }) => sum + value, 0);
  return [...rows.slice(0, limit - 1), { key: 'other', label: 'Other', value: rest }];
};

/**
 * @param {object} props
 * @param {{ key: string|number, label: string, value: number }[]} props.rows  largest first
 * @param {number} [props.limit]  how many rows at most
 * @param {boolean} [props.share] also say what part of the whole each row is
 * @param {(value: number) => string} [props.format]
 */
const BarList = ({
  rows,
  limit = Infinity,
  share = false,
  format = (value) => value.toLocaleString('en'),
}) => {
  const shown = withOther(rows, limit);
  const largest = Math.max(...shown.map(({ value }) => value), 0);
  const total = shown.reduce((sum, { value }) => sum + value, 0);

  return (
    <ul className="space-y-3 text-sm">
      {shown.map(({ key, label, value }) => (
        <li key={key}>
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 truncate text-text-primary">{label}</span>
            {share && total > 0 && (
              <span className="shrink-0 text-xs text-text-secondary">
                {Math.round((value / total) * 100)}%
              </span>
            )}
            <span className="ml-auto shrink-0 font-semibold tabular-nums text-text-primary">
              {format(value)}
            </span>
          </div>
          <div
            aria-hidden="true"
            className="mt-1 h-2.5 rounded-r bg-accent-500"
            style={{ width: value > 0 ? `max(3px, ${(value / largest) * 100}%)` : 0 }}
          />
        </li>
      ))}
    </ul>
  );
};

export default BarList;
