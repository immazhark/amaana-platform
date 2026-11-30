import { test, expect } from '@playwright/test';

for (const width of [768, 1200]) {
  test(`manual scroll reports final carousel card at clamped edge (${width}px)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 844 });
    expect((await page.goto('/browser-acceptance/body-carousel')).ok()).toBe(true);
    const carousel = page.getByRole('region', { name: 'Body carousel acceptance' });
    const viewport = carousel.locator('[id^="carousel-"]');
    const progress = carousel.getByRole('progressbar');
    await expect(progress).toHaveAttribute('aria-valuemax', '7');
    await expect(progress).toHaveAttribute('aria-valuenow', '1');
    // Reuse the existing acceptance scenario for a consumer without trailing padding.
    await viewport.locator(':scope > div').evaluate(track => { track.style.paddingRight = '0px'; });
    const bounds = await viewport.evaluate(node => {
      const slides = [...node.querySelectorAll('[aria-roledescription="slide"]')];
      return { max: node.scrollWidth - node.clientWidth, last: slides.at(-1).offsetLeft };
    });
    expect(bounds.max).toBeGreaterThan(0);
    expect(bounds.last).toBeGreaterThan(bounds.max + 5);
    // Scroll natively instead of selecting End/Next, which updates status directly.
    await viewport.evaluate(node => node.scrollTo({ left: node.scrollWidth, behavior: 'instant' }));
    await expect.poll(() => viewport.evaluate(node => Math.abs(node.scrollLeft - (node.scrollWidth - node.clientWidth)))).toBeLessThan(2);
    await expect(progress).toHaveAttribute('aria-valuenow', '7');
    await expect(carousel.locator('[data-active="true"]')).toHaveAttribute('aria-label', '7 of 7');
    await viewport.evaluate(node => node.scrollTo({ left: 0, behavior: 'instant' }));
    await expect.poll(() => viewport.evaluate(node => node.scrollLeft)).toBeLessThan(2);
    await expect(progress).toHaveAttribute('aria-valuenow', '1');
  });
}
