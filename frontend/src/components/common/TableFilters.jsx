// TableFilters — the controls above the order and return tables.
import { ArrowDown, ArrowUp, Calendar, Search } from 'lucide-react';

export const SearchField = ({ value, onChange, placeholder }) => (
  <div className="relative min-w-[220px] flex-1">
    <Search
      aria-hidden="true"
      className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-text-secondary"
    />
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="w-full rounded-md border border-border bg-surface py-1.5 pl-8 pr-3 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
    />
  </div>
);

export const DateField = ({ label, value, onChange }) => (
  <label className="flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-text-secondary">
    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
    <span>{label}</span>
    <input
      type="date"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="border-0 bg-transparent p-0 text-xs text-text-primary focus:outline-none focus:ring-0"
    />
  </label>
);

export const SortToggle = ({ oldestFirst, onChange }) => {
  const Icon = oldestFirst ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onChange(!oldestFirst)}
      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-100"
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {oldestFirst ? 'Oldest first' : 'Newest first'}
    </button>
  );
};

export const FilterTabs = ({ tabs, value, onChange, label }) => (
  <div
    role="group"
    aria-label={label}
    className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1 shadow-sm"
  >
    {tabs.map((tab) => (
      <button
        key={tab.value}
        type="button"
        aria-pressed={tab.value === value}
        onClick={() => onChange(tab.value)}
        className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
          tab.value === value
            ? 'bg-accent-500 text-white shadow-sm'
            : 'text-text-secondary hover:bg-surface-100 hover:text-text-primary'
        }`}
      >
        {tab.label}
      </button>
    ))}
  </div>
);
