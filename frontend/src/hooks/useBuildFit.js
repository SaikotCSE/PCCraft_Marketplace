// useBuildFit — would these products go with the build in the PC Builder?
//
// Asks nothing while the build is empty, or when none of the products is a
// PC part.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { usePCBuilder } from '@hooks/usePCBuilder';
import { compatibilityService } from '@services/compatibilityService';
import { slotsForCategory } from '@utils/pcSlots';

const NONE = Object.freeze({});

/**
 * @param {object[]} products  product cards
 * @returns {{ [productId: string]: { status: 'IN_BUILD'|'OK'|'WARNING'|'ERROR', message: string } }}
 *   without the products that no rule can judge
 */
export function useBuildFit(products) {
  const parts = usePCBuilder((s) => s.parts);
  const slots = useMemo(
    () => Object.fromEntries(Object.entries(parts).map(([key, part]) => [key, part.id])),
    [parts],
  );
  const chosen = Object.values(slots);
  const candidates = products
    .filter(({ id, category }) => !chosen.includes(id) && slotsForCategory(category).length > 0)
    .map(({ id }) => id);

  const { data } = useQuery({
    queryKey: ['build-fit', slots, candidates],
    queryFn: () => compatibilityService.fit(slots, candidates),
    enabled: chosen.length > 0 && candidates.length > 0,
    staleTime: 60_000,
  });

  if (chosen.length === 0) return NONE;
  const inBuild = products
    .filter(({ id }) => chosen.includes(id))
    .map(({ id }) => [id, { status: 'IN_BUILD', message: 'This part is in your build.' }]);
  return { ...data, ...Object.fromEntries(inBuild) };
}

export default useBuildFit;
