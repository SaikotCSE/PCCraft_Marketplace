// WattageDisplay — estimated TDP vs PSU wattage visual gauge.
//
// Shows the API's verdict (`wattage` of a check or a saved build); see
// `CompatibilityService.compute_wattage_summary` for the limits.

import {
  AlertTriangle,
  CheckCircle2,
  Plug,
  ShieldAlert,
  Zap,
} from 'lucide-react';

import { cn } from '@utils/cn';

// Keyed by the `status` the API sends; it decides where the limits are.
const STATES = {
  ok: {
    Icon: CheckCircle2,
    label: 'The power supply has headroom',
    box: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800',
    bar: 'bg-emerald-500',
  },
  warning: {
    Icon: AlertTriangle,
    label: 'Close to what the power supply should carry',
    box: 'border-amber-500/40 bg-amber-500/10 text-amber-800',
    bar: 'bg-amber-500',
  },
  error: {
    Icon: ShieldAlert,
    label: 'Too much for this power supply',
    box: 'border-red-500/40 bg-red-500/10 text-red-800',
    bar: 'bg-red-500',
  },
  none: {
    Icon: Plug,
    label: 'Add a power supply to compare',
    box: 'border-slate-500/30 bg-slate-500/10 text-slate-700',
    bar: 'bg-slate-500',
  },
};

/**
 * @param {object} props
 * @param {{estimated_tdp: string, psu_wattage: string|null, psu_max_load: string|null,
 *          status: string}|null} props.wattage
 * @param {string} [props.className]
 */
const WattageDisplay = ({ wattage, className = '' }) => {
  const state = STATES[wattage?.status] ?? STATES.none;
  const load = Math.round(Number(wattage?.estimated_tdp ?? 0));
  const rating = Math.round(Number(wattage?.psu_wattage ?? 0));
  const ratio = rating > 0 ? Math.round((load / rating) * 100) : 0;
  const { Icon } = state;
  // A chosen power supply can lack a rating; the API's message says so.
  const label = state === STATES.none && wattage ? wattage.message : state.label;

  return (
    <div className={cn('rounded-xl border p-4', state.box, className)} role="status">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Icon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-heading text-sm font-semibold uppercase tracking-wide">
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Power Budget</span>
            </div>
            <p className="mt-1 text-sm">{label}</p>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-heading text-2xl font-bold leading-none">{load} W</div>
          {rating > 0 && <div className="mt-1 text-xs">of {rating} W</div>}
        </div>
      </div>

      {rating > 0 && (
        <>
          <div
            className="mt-4 h-2 w-full overflow-hidden rounded-full bg-black/10"
            role="progressbar"
            aria-label="Load on the power supply"
            aria-valuenow={Math.min(100, ratio)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={cn('h-full transition-all duration-300', state.bar)}
              style={{ width: `${Math.min(100, ratio)}%` }}
            />
          </div>
          <p className="mt-2 text-xs">
            {ratio}% used. Up to {Math.round(Number(wattage.psu_max_load))} W is recommended.
          </p>
        </>
      )}
    </div>
  );
};

export default WattageDisplay;
