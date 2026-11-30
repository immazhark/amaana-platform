/** Reconcile native scroll against reachable positions while retaining a reached explicit selection. */
export function resolveCarouselPosition(
  slides: readonly ({ offsetLeft: number } | null)[],
  count: number,
  scrollLeft: number,
  max: number,
  explicit: { offsetLeft: number } | null,
) {
  let index = 0;
  let best = Infinity;
  const atEnd = max > 0 && Math.abs(max - scrollLeft) <= 2;
  for (let i = 0; i < count; i++) {
    const slide = slides[i];
    if (!slide) continue;
    const target = Math.min(Math.max(0, slide.offsetLeft), max);
    const distance = Math.abs(target - scrollLeft);
    if (slide === explicit && distance <= 2) return { index: i, retainExplicit: true };
    if (max > 0 && (distance < best || (atEnd && target === max && distance === best))) {
      best = distance;
      index = i;
    }
  }
  return { index, retainExplicit: false };
}
