// ProductFilters — everything a product list can be narrowed down by.
//
// Which options there are, and how many products each would leave, comes from
// `GET /products/facets/`. For a single category that includes the specs its
// admin marked as filters: socket, wattage, memory type…
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronLeft, Star } from 'lucide-react';

import Skeleton from '@components/common/Skeleton';
import { cn } from '@utils/cn';
import { formatPrice } from '@utils/formatters';
import {
  MY_BUILD,
  SPEC,
  TOGGLES,
  showSpec,
  valuesOf,
  withChanges,
  without,
} from '@utils/shopFilters';

/** Longer lists start with this many options. */
const SHORT_LIST = 8;
const RATINGS = ['4', '3'];

/**
 * @param {object} props
 * @param {URLSearchParams} props.query   the filters in the address
 * @param {(changes: object) => void} props.update
 * @param {object} [props.facets]         missing while they load
 * @param {object[]} props.tree           the category tree
 * @param {object[]} props.categoryPath   down to the chosen category
 * @param {boolean} props.canFit          there is a build that could decide
 */
const ProductFilters = ({ query, update, facets, tree, categoryPath, canFit }) => {
  if (!facets) {
    return (
      <div className="space-y-3" aria-label="Loading filters" role="status">
        {Array.from({ length: 9 }, (_, i) => (
          <Skeleton key={i} className={cn('h-4', i % 4 === 0 ? 'w-1/2' : 'w-full')} />
        ))}
      </div>
    );
  }

  const brands = valuesOf(query, 'brand');
  return (
    <div className="divide-y divide-border">
      {canFit && (
        <div className="pb-4">
          <Tick
            checked={query.get('fits') === MY_BUILD}
            onChange={(on) => update({ fits: on ? MY_BUILD : '' })}
            className="rounded-lg bg-accent-50 p-3 font-medium text-accent-700"
          >
            Only parts that fit my build
          </Tick>
        </div>
      )}

      <Group title="Category">
        <Categories
          tree={tree}
          path={categoryPath}
          facets={facets.categories}
          hrefFor={(category) => ({ search: `?${withChanges(query, { category })}` })}
        />
      </Group>

      {facets.brands.length > 0 && (
        <Group title="Brand">
          <Choices
            options={facets.brands.map(({ slug, name, count }) => ({
              value: slug,
              label: name,
              count,
            }))}
            chosen={brands}
            onChange={(brand) => update({ brand })}
          />
        </Group>
      )}

      <Group title="Price (BDT)">
        <Range
          name="price"
          from={query.get('min_price')}
          to={query.get('max_price')}
          min={facets.price.min && formatPrice(facets.price.min, NO_DECIMALS)}
          max={facets.price.max && formatPrice(facets.price.max, NO_DECIMALS)}
          onChange={(min_price, max_price) => update({ min_price, max_price })}
        />
      </Group>

      {facets.specs.map((spec) => {
        const name = SPEC + spec.key;
        return (
          <Group key={spec.key} title={spec.label}>
            {spec.kind === 'range' ? (
              <Range
                name={spec.label}
                from={query.get(`${name}__gte`)}
                to={query.get(`${name}__lte`)}
                min={spec.min}
                max={spec.max}
                onChange={(gte, lte) => update({ [`${name}__gte`]: gte, [`${name}__lte`]: lte })}
              />
            ) : (
              <Choices
                options={spec.options.map(({ value, count }) => ({
                  value: String(value),
                  label: showSpec(value),
                  count,
                }))}
                chosen={valuesOf(query, name)}
                onChange={(values) => update({ [name]: values })}
              />
            )}
          </Group>
        );
      })}

      <Group title="Rating">
        <div className="space-y-2">
          {RATINGS.map((rating) => (
            <Tick
              key={rating}
              checked={query.get('min_rating') === rating}
              onChange={(on) => update({ min_rating: on ? rating : '' })}
            >
              <span className="inline-flex items-center gap-1">
                <span className="inline-flex" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={cn(
                        'h-3.5 w-3.5',
                        star <= rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'fill-surface-300 text-surface-300',
                      )}
                    />
                  ))}
                </span>
                <span className="sr-only">{rating} stars</span> and up
              </span>
            </Tick>
          ))}
        </div>
      </Group>

      <Group title="Show only">
        <div className="space-y-2">
          {Object.entries(TOGGLES).map(([name, label]) => (
            <Tick
              key={name}
              checked={Boolean(query.get(name))}
              onChange={(on) => update({ [name]: on ? 'true' : '' })}
            >
              {label}
            </Tick>
          ))}
        </div>
      </Group>
    </div>
  );
};

const NO_DECIMALS = { minimumFractionDigits: 0, maximumFractionDigits: 0 };

/** A part of the filters that can be folded away. */
const Group = ({ title, children }) => (
  <details open className="group/filter py-4 first:pt-0 last:pb-0">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-text-primary [&::-webkit-details-marker]:hidden">
      {title}
      <ChevronDown
        className="h-4 w-4 shrink-0 text-text-secondary transition-transform group-open/filter:rotate-180"
        aria-hidden="true"
      />
    </summary>
    <div role="group" aria-label={title} className="mt-3">
      {children}
    </div>
  </details>
);

const Tick = ({ checked, onChange, className, children, count }) => {
  // The address follows a moment later. The tick mustn't blink until then.
  const [shown, setShown] = useState(checked);
  useEffect(() => setShown(checked), [checked]);
  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-2.5 text-sm text-text-primary hover:text-accent-600',
        className,
      )}
    >
      <input
        type="checkbox"
        checked={shown}
        onChange={(event) => {
          setShown(event.target.checked);
          onChange(event.target.checked);
        }}
        className="h-4 w-4 shrink-0 accent-accent-500"
      />
      <span className="min-w-0 flex-1 break-words">{children}</span>
      {count !== undefined && <Count>{count}</Count>}
    </label>
  );
};

const Count = ({ children }) => (
  <span className="shrink-0 text-xs tabular-nums text-text-secondary">
    {children.toLocaleString()}
  </span>
);

const More = ({ total, open, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-expanded={open}
    className="mt-3 text-sm font-medium text-accent-600 hover:underline"
  >
    {open ? 'Show fewer' : `Show all ${total}`}
  </button>
);

/** Options to tick, the first few of them until asked for more. */
const Choices = ({ options, chosen, onChange }) => {
  const [open, setOpen] = useState(false);
  const shown = open
    ? options
    : options.filter(({ value }, i) => i < SHORT_LIST || chosen.includes(value));
  return (
    <>
      <div className="space-y-2">
        {shown.map(({ value, label, count }) => (
          <Tick
            key={value}
            checked={chosen.includes(value)}
            onChange={(on) => onChange(on ? [...chosen, value] : without(chosen, value))}
            count={count}
          >
            {label}
          </Tick>
        ))}
      </div>
      {options.length > SHORT_LIST && (
        <More total={options.length} open={open} onClick={() => setOpen(!open)} />
      )}
    </>
  );
};

/** One step up, where we are, and what is below. */
const Categories = ({ tree, path, facets, hrefFor }) => {
  const [open, setOpen] = useState(false);
  const counts = Object.fromEntries(facets.map(({ slug, count }) => [slug, count]));
  const current = path.at(-1);
  const below = (current ? (current.children ?? []) : tree).filter(({ slug }) => counts[slug]);
  const shown = open ? below : below.slice(0, SHORT_LIST);

  return (
    <div className="text-sm">
      {current && (
        <>
          <Link
            to={hrefFor(path.at(-2)?.slug ?? '')}
            className="-ml-1 inline-flex items-center gap-0.5 text-text-secondary hover:text-accent-600"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {path.at(-2)?.name ?? 'All categories'}
          </Link>
          <p className="mt-2 font-semibold text-accent-700">{current.name}</p>
        </>
      )}
      {shown.length > 0 && (
        <ul className={cn('space-y-2', current && 'ml-3 mt-2')}>
          {shown.map(({ slug, name }) => (
            <li key={slug}>
              <Link
                to={hrefFor(slug)}
                className="flex items-center gap-2 text-text-primary hover:text-accent-600"
              >
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <Count>{counts[slug]}</Count>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {below.length > SHORT_LIST && (
        <More total={below.length} open={open} onClick={() => setOpen(!open)} />
      )}
    </div>
  );
};

/** From … to …; `min` and `max` say what there is. */
const Range = ({ name, from, to, min, max, onChange }) => (
  <div className="flex items-center gap-2">
    <NumberBox label={`Lowest ${name}`} hint={min} value={from} onCommit={(v) => onChange(v, to)} />
    <span className="text-text-secondary" aria-hidden="true">
      –
    </span>
    <NumberBox label={`Highest ${name}`} hint={max} value={to} onCommit={(v) => onChange(from, v)} />
  </div>
);

/** Keeps what is typed until the field is left, or Enter. */
const NumberBox = ({ label, hint, value, onCommit }) => {
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => setDraft(value ?? ''), [value]);
  const commit = () => {
    if (draft !== (value ?? '')) onCommit(draft);
  };
  return (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      step="any"
      aria-label={label}
      placeholder={hint ?? ''}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
      className="w-full min-w-0 rounded-lg border border-border bg-surface px-2.5 py-2 text-sm focus:border-accent-500 focus:outline-none [&::-webkit-inner-spin-button]:appearance-none [appearance:textfield]"
    />
  );
};

export default ProductFilters;
