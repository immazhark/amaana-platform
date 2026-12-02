import { test, expect } from '@playwright/test';

async function openNoPadCarousel(page, width) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width, height: 844 });
  expect((await page.goto('/browser-acceptance/body-carousel')).ok()).toBe(true);
  const carousel = page.getByRole('region', { name: 'Body carousel acceptance' });
  const viewport = carousel.locator('[id^="carousel-"]');
  const progress = carousel.getByRole('progressbar');
  // Prove the client fixture is hydrated before changing its geometry.
  await page.getByRole('button', { name: 'Show two records' }).click();
  await expect(progress).toHaveAttribute('aria-valuemax', '2');
  await page.getByRole('button', { name: 'Restore seven records' }).click();
  await expect(progress).toHaveAttribute('aria-valuemax', '7');
  await expect(progress).toHaveAttribute('aria-valuenow', '1');
  // Fix the actual slide boxes, not just an inherited variable that can be replaced.
  await viewport.locator(':scope > div').evaluate(track => {
    track.style.setProperty('padding-right', '0px', 'important');
    track.style.setProperty('gap', '16px', 'important');
    for (const slide of track.querySelectorAll('[aria-roledescription="slide"]')) {
      slide.style.setProperty('width', '240px', 'important');
      slide.style.setProperty('flex', '0 0 240px', 'important');
      slide.style.setProperty('min-width', '0px', 'important');
      slide.style.setProperty('max-width', '240px', 'important');
    }
  });
  await expect.poll(() => viewport.evaluate(node => [...node.querySelectorAll('[aria-roledescription="slide"]')].map(slide => slide.getBoundingClientRect().width))).toEqual(Array(7).fill(240));
  const bounds = await viewport.evaluate(node => ({
    max: node.scrollWidth - node.clientWidth,
    offsets: [...node.querySelectorAll('[aria-roledescription="slide"]')].map(slide => slide.offsetLeft),
  }));
  expect(bounds.offsets).toHaveLength(7);
  expect(bounds.max).toBeGreaterThan(0);
  expect(bounds.offsets.at(-1)).toBeGreaterThan(bounds.max + 5);
  return { carousel, viewport, progress, bounds };
}

async function expectNativeEdge(viewport, progress, carousel) {
  await viewport.evaluate(node => node.scrollTo({ left: node.scrollWidth, behavior: 'instant' }));
  await expect.poll(() => viewport.evaluate(node => Math.abs(node.scrollLeft - (node.scrollWidth - node.clientWidth)))).toBeLessThan(2);
  await expect(progress).toHaveAttribute('aria-valuenow', '7');
  await expect(carousel.locator('[data-active="true"]')).toHaveAttribute('aria-label', '7 of 7');
  await viewport.evaluate(node => node.scrollTo({ left: 0, behavior: 'instant' }));
  await expect.poll(() => viewport.evaluate(node => node.scrollLeft)).toBeLessThan(2);
  await expect(progress).toHaveAttribute('aria-valuenow', '1');
}

for (const width of [768, 1200]) {
  test(`manual scroll reports final carousel card at clamped edge (${width}px)`, async ({ page }) => {
    const { carousel, viewport, progress } = await openNoPadCarousel(page, width);
    await expectNativeEdge(viewport, progress, carousel);
  });
}

test('explicit shared-edge selection survives scrollend and native scrolling recovers', async ({ page }) => {
  const { carousel, viewport, progress, bounds } = await openNoPadCarousel(page, 1200);
  expect(bounds.offsets[4]).toBeGreaterThan(bounds.max + 5);
  await viewport.focus();
  for (let index = 2; index <= 6; index++) {
    await page.keyboard.press('ArrowRight');
    await expect(progress).toHaveAttribute('aria-valuenow', String(index));
    // Scrollend may be emitted more than once for the same physical position.
    await viewport.evaluate(node => new Promise(resolve => {
      node.dispatchEvent(new Event('scrollend'));
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
    await expect(progress).toHaveAttribute('aria-valuenow', String(index));
    await expect(carousel.locator('[data-active="true"]')).toHaveAttribute('aria-label', `${index} of 7`);
  }
  await viewport.evaluate(node => node.scrollTo({ left: 0, behavior: 'instant' }));
  await expect.poll(() => viewport.evaluate(node => node.scrollLeft)).toBeLessThan(2);
  await expect(progress).toHaveAttribute('aria-valuenow', '1');
  await expectNativeEdge(viewport, progress, carousel);
});


test.describe('server-rendered carousel progress motion', () => {
  test.use({ javaScriptEnabled: false });
  for (const [preference, duration] of [['reduce', 0.001], ['no-preference', 0.24]]) {
    test(`respects ${preference} before hydration`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: preference });
      expect((await page.goto('/browser-acceptance/body-carousel')).ok()).toBe(true);
      const progress = page.getByRole('region', { name: 'Body carousel acceptance' }).getByRole('progressbar');
      await expect(progress).toHaveAttribute('aria-valuenow', '1');
      await expect(progress).toHaveAttribute('aria-valuemax', '7');
      // accessibility.css clamps reduced motion to 0.01ms, which computes to 1e-05s, never exactly 0s.
      const seconds = await progress.locator('span').evaluate(node => parseFloat(getComputedStyle(node).transitionDuration));
      if (preference === 'reduce') expect(seconds).toBeLessThanOrEqual(duration);
      else expect(seconds).toBe(duration);
    });
  }
});
