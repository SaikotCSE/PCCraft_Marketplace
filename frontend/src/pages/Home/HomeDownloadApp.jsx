// HomeDownloadApp — Newegg-style "Download Our APP" banner that
// sits near the bottom of the homepage, just before the brand strip.
//
// Pure static section — no API call. Renders two mock store buttons
// (App Store / Google Play) and a stylised phone illustration built
// from SVG + tokens.
import { Apple, Play, Smartphone, Bell, ShieldCheck } from 'lucide-react';

const HomeDownloadApp = () => (
  <section
    className="mx-auto w-full max-w-7xl px-4 pb-12 sm:px-6 lg:px-8"
    aria-labelledby="home-download-heading"
  >
    <div className="relative overflow-hidden rounded-2xl border border-surface-300 bg-gradient-to-br from-surface-50 via-surface-100 to-surface-50 px-6 py-10 shadow-sm sm:px-10 sm:py-12">
      {/* Decorative blobs */}
      <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-accent-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-primary-900/10 blur-3xl" />

      <div className="relative grid items-center gap-10 lg:grid-cols-2">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-300 bg-accent-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-700">
            <Smartphone className="h-3 w-3" /> Mobile app
          </span>
          <h2
            id="home-download-heading"
            className="mt-3 font-heading text-2xl font-bold text-text-primary sm:text-3xl"
          >
            Build & shop on the go.
          </h2>
          <p className="mt-2 max-w-md text-sm text-text-secondary sm:text-base">
            Get push notifications for price drops on your wishlist, scan a
            component with your camera to auto-detect the part number, and pick
            up where you left off on the PC Builder.
          </p>

          <ul className="mt-5 space-y-2">
            <li className="flex items-center gap-2 text-sm text-text-secondary">
              <Bell className="h-4 w-4 text-accent-500" />
              Real-time price-drop alerts
            </li>
            <li className="flex items-center gap-2 text-sm text-text-secondary">
              <Smartphone className="h-4 w-4 text-accent-500" />
              Scan-to-find part lookup
            </li>
            <li className="flex items-center gap-2 text-sm text-text-secondary">
              <ShieldCheck className="h-4 w-4 text-accent-500" />
              Verified-vendor storefronts
            </li>
          </ul>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-md bg-primary-900 px-4 py-2.5 text-sm font-semibold text-text-inverse shadow-md shadow-primary-900/20 transition hover:-translate-y-0.5 hover:bg-primary-800"
            >
              <Apple className="h-5 w-5" />
              <span className="text-left leading-tight">
                <span className="block text-[10px] uppercase tracking-wider opacity-70">
                  Download on the
                </span>
                App Store
              </span>
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-md bg-primary-900 px-4 py-2.5 text-sm font-semibold text-text-inverse shadow-md shadow-primary-900/20 transition hover:-translate-y-0.5 hover:bg-primary-800"
            >
              <Play className="h-5 w-5" />
              <span className="text-left leading-tight">
                <span className="block text-[10px] uppercase tracking-wider opacity-70">
                  Get it on
                </span>
                Google Play
              </span>
            </button>
          </div>
        </div>

        {/* Decorative phone illustration */}
        <div className="hidden lg:block">
          <div className="relative mx-auto h-72 w-44">
            <div className="absolute inset-0 rounded-[2rem] border-4 border-primary-900 bg-surface shadow-2xl shadow-primary-900/30">
              <div className="absolute left-1/2 top-2 h-1.5 w-12 -translate-x-1/2 rounded-full bg-primary-900/40" />
              <div className="absolute inset-3 overflow-hidden rounded-2xl bg-gradient-to-br from-primary-900 to-indigo-900 p-3 text-text-inverse">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider opacity-70">
                  <span>PCCraft</span>
                  <span>9:41</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {['CPU', 'GPU', 'RAM', 'SSD'].map((slot) => (
                    <div
                      key={slot}
                      className="grid aspect-square place-items-center rounded-lg bg-white/10 text-[10px] font-bold"
                    >
                      {slot}
                    </div>
                  ))}
                </div>
                <div className="mt-3 rounded-lg bg-accent-500 p-2 text-center text-[10px] font-bold text-primary-900">
                  Compatibility ✓
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
);

export default HomeDownloadApp;