const POSITION_TOLERANCE = 2;

export function boundedCarouselScrollLeft(offset: number, scrollWidth: number, clientWidth: number) {
  return Math.min(Math.max(0, offset), Math.max(0, scrollWidth - clientWidth));
}

/** Reconcile native scrolling against reachable offsets, without discarding an
 * explicit card selection when several cards share the same physical position. */
export function resolveCarouselPosition(
  offsets: readonly (number | null)[],
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number,
  explicitIndex: number,
) {
  const max = Math.max(0, scrollWidth - clientWidth);
  const explicitOffset = offsets[explicitIndex];
  if (explicitOffset != null && Math.abs(boundedCarouselScrollLeft(explicitOffset, scrollWidth, clientWidth) - scrollLeft) <= POSITION_TOLERANCE) {
    return { index: explicitIndex, retainExplicit: true };
  }
  if (max === 0) return { index: 0, retainExplicit: false };
  let closestIndex = 0;
  let closestDistance = Number.POSITIVE_INFINITY;
  offsets.forEach((offset, index) => {
    if (offset === null) return;
    const target = boundedCarouselScrollLeft(offset, scrollWidth, clientWidth);
    const distance = Math.abs(target - scrollLeft);
    // At the physical end, a native scroll selects the final reachable card.
    // Away from the end, retain the ordinary earlier-index tie break.
    if (distance < closestDistance || (distance === closestDistance && target === max && Math.abs(max - scrollLeft) <= POSITION_TOLERANCE)) {
      closestDistance = distance;
      closestIndex = index;
    }
  });
  return { index: closestIndex, retainExplicit: false };
}
