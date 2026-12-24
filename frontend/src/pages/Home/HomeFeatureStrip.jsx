// HomeFeatureStrip — what shoppers get from this marketplace.
import { ShieldCheck, Cpu, Truck, RotateCcw } from 'lucide-react';

import { FLAT_SHIPPING_FEE } from '@utils/constants';

const features = [
  {
    icon: ShieldCheck,
    title: 'Verified vendors',
    description: 'We check the trade license of every store before it can sell.',
    tone: 'text-success-700 bg-success/10',
  },
  {
    icon: Cpu,
    title: 'Compatibility checked',
    description: 'The PC builder checks socket, power and size as you pick parts.',
    tone: 'text-accent-700 bg-accent-500/10',
  },
  {
    icon: Truck,
    title: 'One delivery price',
    description: `৳${FLAT_SHIPPING_FEE} per order, however many stores it comes from.`,
    tone: 'text-info-700 bg-info/10',
  },
  {
    icon: RotateCcw,
    title: 'Easy returns',
    description: 'Ask within 7 days of delivery if something is wrong.',
    tone: 'text-warning-700 bg-warning/10',
  },
];

const HomeFeatureStrip = () => (
  <section className="border-y border-surface-300 bg-surface-50">
    <div className="mx-auto grid max-w-7xl gap-4 px-4 py-8 sm:px-6 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4 lg:px-8 lg:py-10">
      {features.map((f) => {
        const Icon = f.icon;
        return (
          <div
            key={f.title}
            className="group flex items-start gap-3 rounded-xl border border-transparent p-3 transition hover:border-surface-300 hover:bg-surface-100"
          >
            <span
              className={`grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg ${f.tone}`}
            >
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="font-heading text-sm font-semibold text-text-primary">
                {f.title}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                {f.description}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  </section>
);

export default HomeFeatureStrip;
