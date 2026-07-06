// CompatibilityReport — visual list of rule results emitted by
// `compatibilityService.checkBuild()`.
//
// Layout choice (per product feedback): rather than a single long vertical
// list, rules are *grouped by their category-pair* (CPU↔MOBO, PSU↔GPU,
// CASE↔CPU_COOLER, etc.) and rendered as compact accordion rows. This:
//
//   * shrinks vertical real-estate from N rows to ~3–5 grouped rows,
//   * makes duplicate INFO rows for the same pair collapse visually,
//   * keeps the status-pill summary header (ERROR count, WARNING count,
//     OK count) so the user still sees the headline at a glance.
//
// Spec §2.10 status table:
//
//   status      icon          colour       meaning
//   ─────────────────────────────────────────────────────────────────
//   OK          CheckCircle2  green        rule satisfied
//   WARNING     AlertTriangle amber        under-spec but usable
//   ERROR       ShieldAlert   red          blocked
//   INFO        Info          slate        informational hint

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Info,
  ShieldAlert,
} from 'lucide-react';

import { cn } from '@utils/cn';

const STATUS_META = {
  OK: { Icon: CheckCircle2, tone: 'ok', label: 'Compatible' },
  WARNING: { Icon: AlertTriangle, tone: 'warning', label: 'Caution' },
  ERROR: { Icon: ShieldAlert, tone: 'error', label: 'Incompatible' },
  INFO: { Icon: Info, tone: 'info', label: 'Info' },
};

const TONE_STYLES = {
  ok: {
    dot: 'bg-emerald-500',
    row: 'border-emerald-500/30 bg-emerald-500/5',
    chip: 'bg-emerald-500/15 text-emerald-700',
    icon: 'text-emerald-500',
  },
  warning: {
    dot: 'bg-amber-500',
    row: 'border-amber-500/30 bg-amber-500/5',
    chip: 'bg-amber-500/15 text-amber-700',
    icon: 'text-amber-500',
  },
  error: {
    dot: 'bg-red-500',
    row: 'border-red-500/40 bg-red-500/10',
    chip: 'bg-red-500/20 text-red-700',
    icon: 'text-red-500',
  },
  info: {
    dot: 'bg-slate-400',
    row: 'border-slate-500/30 bg-slate-500/5',
    chip: 'bg-slate-500/15 text-slate-700',
    icon: 'text-slate-500',
  },
};

// Sort order: blockers first, info last.
const SEVERITY_RANK = { ERROR: 0, WARNING: 1, INFO: 2, OK: 3 };

/**
 * Roll up a result list into a small count summary.
 * @param {Array<{status:string}>} results
 */
export function summariseResults(results) {
  const counts = { OK: 0, WARNING: 0, ERROR: 0, INFO: 0 };
  for (const r of results || []) {
    if (counts[r.status] !== undefined) counts[r.status] += 1;
  }
  return counts;
}

/**
 * Group results by their (category_a, category_b) pair. Returns an
 * array of groups sorted by the worst severity first.
 *
 * @param {Array<object>} results
 */
function groupByCategoryPair(results) {
  const map = new Map();
  for (const r of results || []) {
    const key = `${r.category_a || '?'}↔${r.category_b || '?'}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        category_a: r.category_a,
        category_b: r.category_b,
        rows: [],
        worstRank: SEVERITY_RANK[r.status] ?? 99,
      });
    }
    const group = map.get(key);
    group.rows.push(r);
    if ((SEVERITY_RANK[r.status] ?? 99) < group.worstRank) {
      group.worstRank = SEVERITY_RANK[r.status];
    }
  }
  // Order groups: worst severity first, then by category name for stability.
  return Array.from(map.values()).sort((a, b) => {
    if (a.worstRank !== b.worstRank) return a.worstRank - b.worstRank;
    return a.key.localeCompare(b.key);
  });
}

/**
 * @param {object} props
 * @param {Array<{
 *   rule_name: string,
 *   status: 'OK'|'WARNING'|'ERROR'|'INFO',
 *   message: string,
 *   category_a: string,
 *   category_b: string,
 * }>} props.results
 * @param {boolean} [props.loading]
 * @param {string} [props.emptyMessage]
 * @param {string} [props.className]
 */
const CompatibilityReport = ({
  results = [],
  loading = false,
  emptyMessage = 'Add components to check compatibility.',
  className = '',
}) => {
  const groups = useMemo(() => groupByCategoryPair(results), [results]);
  const counts = useMemo(() => summariseResults(results), [results]);

  // Auto-expand groups that contain an issue; collapse OK-only groups.
  const [expanded, setExpanded] = useState(() => {
    const init = {};
    for (const g of groupByCategoryPair(results)) {
      init[g.key] = g.worstRank <= SEVERITY_RANK.WARNING;
    }
    return init;
  });

  const toggle = (key) =>
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  if (loading && (!results || results.length === 0)) {
    return (
      <div className={cn('space-y-2', className)} aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-10 w-full animate-pulse rounded-lg bg-surface-200/60"
          />
        ))}
      </div>
    );
  }

  if (!results || results.length === 0) {
    return (
      <div
        className={cn(
          'rounded-xl border border-dashed border-surface-300 bg-surface-50 px-4 py-6 text-center text-sm text-text-secondary',
          className,
        )}
      >
        {emptyMessage}
      </div>
    );
  }

  // Headline status banner — picks the worst severity present.
  const headline =
    counts.ERROR > 0
      ? {
          tone: 'error',
          icon: ShieldAlert,
          title: `${counts.ERROR} compatibility issue${counts.ERROR === 1 ? '' : 's'} to fix`,
          subtitle: 'Swap the affected component to clear the red rules.',
        }
      : counts.WARNING > 0
        ? {
            tone: 'warning',
            icon: AlertTriangle,
            title: `${counts.WARNING} caution${counts.WARNING === 1 ? '' : 's'} to review`,
            subtitle: 'Build will work, but consider addressing the warnings.',
          }
        : counts.OK > 0
          ? {
              tone: 'ok',
              icon: CheckCircle2,
              title: 'All rules passing',
              subtitle: 'Your build is fully compatible.',
            }
          : {
              tone: 'info',
              icon: Info,
              title: 'Awaiting parts',
              subtitle: 'Add components to see rule results.',
            };

  const HeadlineIcon = headline.icon;
  const headlineTone = TONE_STYLES[headline.tone];

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {/* Headline banner */}
      <div
        className={cn(
          'flex items-start gap-3 rounded-xl border px-3 py-2.5',
          headlineTone.row,
        )}
        role="status"
      >
        <HeadlineIcon
          className={cn('mt-0.5 h-5 w-5 shrink-0', headlineTone.icon)}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text-primary">
            {headline.title}
          </p>
          <p className="mt-0.5 text-xs text-text-secondary">
            {headline.subtitle}
          </p>
        </div>
        {/* Mini counts strip */}
        <div className="flex shrink-0 items-center gap-1.5 text-[10px] font-bold">
          {counts.ERROR > 0 && (
            <span
              className={cn(
                'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5',
                TONE_STYLES.error.chip,
              )}
              title="Errors"
            >
              {counts.ERROR}
            </span>
          )}
          {counts.WARNING > 0 && (
            <span
              className={cn(
                'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5',
                TONE_STYLES.warning.chip,
              )}
              title="Warnings"
            >
              {counts.WARNING}
            </span>
          )}
          {counts.OK > 0 && (
            <span
              className={cn(
                'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5',
                TONE_STYLES.ok.chip,
              )}
              title="Compatible"
            >
              {counts.OK}
            </span>
          )}
        </div>
      </div>

      {/* Grouped accordion */}
      <ul className="space-y-1.5" aria-label="Compatibility check results">
        {groups.map((group) => {
          const worstRow =
            group.rows.find(
              (r) => SEVERITY_RANK[r.status] === group.worstRank,
            ) || group.rows[0];
          const meta = STATUS_META[worstRow.status] || STATUS_META.INFO;
          const tone = TONE_STYLES[meta.tone];
          const Icon = meta.Icon;
          const isOpen = !!expanded[group.key];

          return (
            <li
              key={group.key}
              className={cn(
                'overflow-hidden rounded-lg border transition-colors',
                isOpen ? tone.row : 'border-surface-200 bg-surface-50',
              )}
            >
              <button
                type="button"
                onClick={() => toggle(group.key)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-2 px-3 py-2 text-left"
              >
                <span
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                    tone.row,
                  )}
                >
                  <Icon className={cn('h-3.5 w-3.5', tone.icon)} />
                </span>
                <span className="flex-1 truncate text-xs font-semibold uppercase tracking-wide text-text-secondary">
                  <span className="text-text-primary">{group.category_a}</span>
                  <span className="mx-1 opacity-50">↔</span>
                  <span className="text-text-primary">{group.category_b}</span>
                </span>
                <span
                  className={cn(
                    'inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                    tone.chip,
                  )}
                >
                  {meta.label}
                  {group.rows.length > 1 && (
                    <span className="ml-1 opacity-70">· {group.rows.length}</span>
                  )}
                </span>
                <ChevronDown
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 text-text-secondary transition-transform duration-200',
                    isOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>

              {isOpen && (
                <ul className="space-y-1 border-t border-surface-200/70 bg-surface-50/50 px-3 py-2">
                  {group.rows.map((row, idx) => {
                    const rmeta = STATUS_META[row.status] || STATUS_META.INFO;
                    const rtone = TONE_STYLES[rmeta.tone];
                    const RIcon = rmeta.Icon;
                    return (
                      <li
                        key={`${row.rule_name}-${idx}`}
                        className="flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-surface-100"
                      >
                        <RIcon
                          className={cn(
                            'mt-0.5 h-3.5 w-3.5 shrink-0',
                            rtone.icon,
                          )}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          {row.rule_name && (
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                              {row.rule_name}
                            </div>
                          )}
                          {row.message && (
                            <p className="mt-0.5 text-xs leading-snug text-text-primary">
                              {row.message}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

// Avoid an unused-import warning when consumers don't need Check.
export { Check };
export default CompatibilityReport;