// ImageGallery — main image + thumbnail strip. Used on ProductDetailPage.
//
// Layout (Newegg-ish):
//
//   ┌─────────────────────────┬──────────┐
//   │                         │  thumb 1 │
//   │                         │  thumb 2 │
//   │       main image        │  thumb 3 │
//   │       (object-contain)  │  thumb 4 │
//   │                         │  thumb 5 │
//   └─────────────────────────┴──────────┘
//
//   * The main image is the only square-ish surface; thumbs stack in a
//     narrow vertical column to the right. Total gallery height stays
//     predictable (~520px on desktop) so the right-rail info column lines
//     up against the bottom of the image instead of leaving a tall
//     whitespace gutter that was visible in the previous stacked design.
//   * Below `lg` we fall back to stacked: main image on top, horizontal
//     thumb strip below (the same shape the older layout had, just with
//     tighter sizing).
//
// Spec §2.7. Receives `images = [{id, image, alt_text, is_primary, display_order}]`.
// ProductImageSerializer exposes `image` as the absolute URL string (DRF's
// ImageField resolves to a URL when `request` is in context). Tolerate the
// alternative `{ url }` shape too so any future serializer tweak stays
// backwards-compatible. Clicking a thumbnail swaps the main image; keyboard
// arrow keys supported.
import { useEffect, useState, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const PLACEHOLDER =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="%23e5e7eb"/></svg>';

const normalize = (img, i) => ({
  id: img.id ?? `placeholder-${i}`,
  url: img.url || img.image || PLACEHOLDER,
  alt_text: img.alt_text,
  is_primary: img.is_primary,
  position: img.position ?? img.display_order ?? i,
});

const ImageGallery = ({ images = [], alt = '' }) => {
  const safe = images.length
    ? images.map(normalize)
    : [
        normalize(
          { id: 'placeholder', image: PLACEHOLDER, alt_text: alt, is_primary: true, position: 0 },
          0,
        ),
      ];
  const sorted = [...safe].sort(
    (a, b) =>
      (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0) ||
      (a.position ?? 0) - (b.position ?? 0),
  );
  const [activeIdx, setActiveIdx] = useState(0);
  const active = sorted[activeIdx] ?? sorted[0];

  const next = useCallback(
    () => setActiveIdx((i) => (i + 1) % sorted.length),
    [sorted.length],
  );
  const prev = useCallback(
    () => setActiveIdx((i) => (i - 1 + sorted.length) % sorted.length),
    [sorted.length],
  );

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev]);

  return (
    <div className="w-full">
      {/* Desktop: main image + vertical thumb strip */}
      <div className="hidden gap-3 lg:flex">
        <div className="relative flex-1 overflow-hidden rounded-lg border border-border bg-surface">
          <div className="relative aspect-[4/3] w-full">
            <img
              src={active.url}
              alt={active.alt_text || alt}
              className="absolute inset-0 h-full w-full object-contain p-3"
            />
          </div>
          {sorted.length > 1 && (
            <>
              <button
                type="button"
                onClick={prev}
                aria-label="Previous image"
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/85 p-1.5 shadow ring-1 ring-border hover:bg-white"
              >
                <ChevronLeft className="h-4 w-4 text-text-primary" />
              </button>
              <button
                type="button"
                onClick={prev}
                aria-hidden="true"
                tabIndex={-1}
                className="hidden"
              />
              <button
                type="button"
                onClick={next}
                aria-label="Next image"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/85 p-1.5 shadow ring-1 ring-border hover:bg-white"
              >
                <ChevronRight className="h-4 w-4 text-text-primary" />
              </button>
            </>
          )}
          <div className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
            {activeIdx + 1} / {sorted.length}
          </div>
        </div>

        {sorted.length > 1 && (
          <div className="flex max-h-[420px] w-16 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {sorted.map((img, i) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setActiveIdx(i)}
                aria-label={`View image ${i + 1}`}
                aria-pressed={i === activeIdx}
                className={`shrink-0 overflow-hidden rounded-md border-2 transition-colors ${
                  i === activeIdx
                    ? 'border-accent-500'
                    : 'border-border hover:border-accent-300'
                }`}
              >
                <div className="aspect-square w-14">
                  <img
                    src={img.url}
                    alt={img.alt_text || ''}
                    className="h-full w-full object-cover"
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mobile/tablet fallback: stacked main + horizontal thumbs */}
      <div className="flex flex-col gap-2 lg:hidden">
        <div className="relative overflow-hidden rounded-lg border border-border bg-surface">
          <div className="relative aspect-square w-full">
            <img
              src={active.url}
              alt={active.alt_text || alt}
              className="absolute inset-0 h-full w-full object-contain p-3"
            />
          </div>
          {sorted.length > 1 && (
            <>
              <button
                type="button"
                onClick={prev}
                aria-label="Previous image"
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/85 p-1.5 shadow ring-1 ring-border hover:bg-white"
              >
                <ChevronLeft className="h-4 w-4 text-text-primary" />
              </button>
              <button
                type="button"
                onClick={next}
                aria-label="Next image"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/85 p-1.5 shadow ring-1 ring-border hover:bg-white"
              >
                <ChevronRight className="h-4 w-4 text-text-primary" />
              </button>
              <div className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
                {activeIdx + 1} / {sorted.length}
              </div>
            </>
          )}
        </div>

        {sorted.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {sorted.map((img, i) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setActiveIdx(i)}
                aria-label={`View image ${i + 1}`}
                aria-pressed={i === activeIdx}
                className={`shrink-0 overflow-hidden rounded-md border-2 transition-colors ${
                  i === activeIdx
                    ? 'border-accent-500'
                    : 'border-border hover:border-accent-300'
                }`}
              >
                <div className="h-12 w-12">
                  <img
                    src={img.url}
                    alt={img.alt_text || ''}
                    className="h-full w-full object-cover"
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ImageGallery;