// ImageGallery — a product's main picture with its other pictures as
// thumbnails: beside it on wide screens, below it on narrow ones. The arrow
// keys step through them.
//
//   images    [{ id, image, thumbnail, alt_text, is_primary, display_order }]
//   category  for the icon that stands in when there are no pictures
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import ProductImage from '@components/products/ProductImage';
import { cn } from '@utils/cn';

const ARROW =
  'absolute top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-text-primary shadow ring-1 ring-border hover:bg-white';

const isTyping = (target) => target.closest?.('input, textarea, select, [role="tab"]');

const ImageGallery = ({ images = [], alt = '', category }) => {
  const sorted = useMemo(
    () =>
      [...images].sort(
        (a, b) =>
          Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)) ||
          (a.display_order ?? 0) - (b.display_order ?? 0),
      ),
    [images],
  );
  const count = sorted.length;
  const [index, setIndex] = useState(0);
  const active = sorted[index];

  useEffect(() => {
    if (count < 2) return undefined;
    const onKey = (e) => {
      if (isTyping(e.target)) return;
      if (e.key === 'ArrowRight') setIndex((i) => (i + 1) % count);
      if (e.key === 'ArrowLeft') setIndex((i) => (i - 1 + count) % count);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count]);

  return (
    <div className="flex min-w-0 flex-col gap-3 lg:flex-row">
      <div className="relative aspect-square min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-surface sm:aspect-[4/3]">
        <ProductImage
          key={active?.id ?? 'none'}
          main
          src={active?.image}
          alt={active?.alt_text || alt}
          category={category}
          className={cn('absolute inset-0 h-full w-full object-contain', active && 'p-3')}
        />
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => setIndex((i) => (i - 1 + count) % count)}
              aria-label="Previous image"
              className={`${ARROW} left-2`}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setIndex((i) => (i + 1) % count)}
              aria-label="Next image"
              className={`${ARROW} right-2`}
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
            <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/65 px-2 py-0.5 text-xs font-medium text-white">
              {index + 1} / {count}
            </span>
          </>
        )}
      </div>

      {count > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1 lg:max-h-[28rem] lg:w-[4.5rem] lg:shrink-0 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:pb-0">
          {sorted.map((image, i) => (
            <button
              key={image.id}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`View image ${i + 1}`}
              aria-pressed={i === index}
              className={cn(
                'h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 transition-colors',
                i === index ? 'border-accent-500' : 'border-border hover:border-accent-300',
              )}
            >
              <ProductImage src={image.thumbnail} category={category} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ImageGallery;
