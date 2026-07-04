// HomePromoStrip — thin utility ribbon rendered at the very top of the
// HomePage (just below the navbar).
//
// Mirrors Newegg's "Free Shipping · Same-day · Trade-licensed" ribbon
// that runs above their hero. Uses the brand's surface tokens; on
// mobile it scrolls horizontally so the same copy fits without
// truncating.
//
// Pure static — no API call.
import { Truck, ShieldCheck, RotateCcw, Zap } from 'lucide-react';

const items = [
  { icon: Truck, label: 'Free Dhaka delivery over ৳5,000' },
  { icon: ShieldCheck, label: 'Trade-licensed verified vendors' },
  { icon: RotateCcw, label: '7-day easy returns on every order' },
  { icon: Zap, label: 'Real-time PC compatibility checks' },
];

const HomePromoStrip = () => (
  <div className="border-b border-primary-900/15 bg-primary-900 text-text-inverse">
    <div className="mx-auto flex max-w-7xl items-center gap-6 overflow-x-auto px-4 py-2 text-xs font-medium sm:px-6 lg:px-8 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
      {items.map(({ icon: Icon, label }) => (
        <span
          key={label}
          className="inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap text-text-inverse/90"
        >
          <Icon className="h-3.5 w-3.5 text-accent-400" />
          {label}
        </span>
      ))}
    </div>
  </div>
);

export default HomePromoStrip;
