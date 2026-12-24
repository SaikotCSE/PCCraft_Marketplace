// BrandLogo — a brand's logo, or its initials when there is none.
//
// Tries the uploaded logo, the mark bundled in /public/brands/<slug>.svg and
// the icon of the brand's own website, in that order.
import { useState } from 'react';

import { cn } from '@utils/cn';
import { mediaUrl } from '@utils/mediaUrl';

const TILE_COLOURS = [
  { backgroundColor: '#EEF2FF', color: '#4338CA' },
  { backgroundColor: '#F1F5F9', color: '#0F172A' },
  { backgroundColor: '#FEF3C7', color: '#92400E' },
  { backgroundColor: '#FFE4E6', color: '#9F1239' },
  { backgroundColor: '#D1FAE5', color: '#065F46' },
  { backgroundColor: '#EDE9FE', color: '#5B21B6' },
  { backgroundColor: '#CFFAFE', color: '#155E75' },
  { backgroundColor: '#FFEDD5', color: '#9A3412' },
];

/** The same name always gets the same colour. */
const tileColours = (name) => {
  let hash = 0;
  for (const letter of name) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return TILE_COLOURS[hash % TILE_COLOURS.length];
};

/** "Cooler Master" is CM; a short first word stays whole, like WD or APC. */
const initials = (name) => {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words[0]?.length <= 3) return words[0].toUpperCase();
  return words
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');
};

const websiteIcon = (website) => {
  try {
    const { hostname } = new URL(website);
    return `https://www.google.com/s2/favicons?domain=${hostname.replace(/^www\./, '')}&sz=128`;
  } catch {
    return null;
  }
};

/** @param {{ brand: object, className?: string }} props  className sizes the logo. */
const BrandLogo = ({ brand, className = 'h-12 w-12' }) => {
  const sources = [
    brand.logo && mediaUrl(brand.logo),
    brand.slug && `/brands/${brand.slug}.svg`,
    websiteIcon(brand.website),
  ].filter(Boolean);
  const [failed, setFailed] = useState([]);
  const src = sources.find((source) => !failed.includes(source));

  // The brand's name is always written next to the logo.
  return src ? (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setFailed((current) => [...current, src])}
      className={cn('object-contain', className)}
    />
  ) : (
    <span
      aria-hidden="true"
      style={tileColours(brand.name)}
      className={cn('grid place-items-center rounded-md font-heading text-sm font-bold', className)}
    >
      {initials(brand.name)}
    </span>
  );
};

export default BrandLogo;
