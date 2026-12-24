// ProductImage — a product's picture, or the icon of its category when there
// is no picture or it doesn't load.
//
//   src       the picture's address, if any
//   alt       leave empty where the product's name is next to it
//   category  the product's category, for the icon
//   main      the picture the page is about: load it first
import { useState } from 'react';

import { categoryLook } from '@utils/categoryLooks';
import { cn } from '@utils/cn';

const ProductImage = ({
  src,
  alt = '',
  category,
  main = false,
  className = 'h-full w-full object-cover',
}) => {
  const [failedSrc, setFailedSrc] = useState(null);

  if (src && src !== failedSrc) {
    return (
      <img
        src={src}
        alt={alt}
        {...(main ? { fetchPriority: 'high' } : { loading: 'lazy', decoding: 'async' })}
        onError={() => setFailedSrc(src)}
        className={className}
      />
    );
  }

  const { icon: Icon, text, tile } = categoryLook(category?.slug);
  return (
    <span
      {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}
      className={cn('grid place-items-center bg-gradient-to-br', tile, text, className)}
    >
      <Icon
        className="h-auto w-2/5 max-w-28 opacity-80 [&_*]:[vector-effect:non-scaling-stroke]"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </span>
  );
};

export default ProductImage;
