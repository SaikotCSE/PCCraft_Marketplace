// useElementWidth — the width of an element in pixels, kept up to date.
import { useCallback, useState } from 'react';

/**
 * @param {number} initial  Used until the element is on the page.
 * @returns {[(node: Element | null) => void, number]}  A ref and the width.
 */
export function useElementWidth(initial) {
  const [width, setWidth] = useState(initial);

  const ref = useCallback((node) => {
    if (!node) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return [ref, width];
}

export default useElementWidth;
