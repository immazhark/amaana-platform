import { expect, test } from '@playwright/test';
import { setTextScale } from './helpers/set-text-scale.mjs';

const widths = [320, 360, 375, 390, 414, 430, 600, 699, 700, 768, 901, 1024, 1199, 1200, 1440];
for (const route of ['/our-work/dates-distribution', '/our-work/eid-gift-kits']) {
  test(`${route}: carousel navigation stays reachable with enlarged text`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
    await page.setViewportSize({ width: 320, height: 900 });
    expect((await page.goto(route)).ok()).toBe(true);
    const carousel = page.locator('.campaign-pathway-carousel.body-carousel--timeline-impact');
    await expect(carousel).toHaveCount(1);
    const previous = carousel.getByRole('button', { name: 'Previous slide', exact: true });
    const next = carousel.getByRole('button', { name: 'Next slide', exact: true });
    const status = carousel.locator('[aria-live="polite"][aria-atomic="true"]');
    await expect(previous).toHaveCount(1);
    await expect(next).toHaveCount(1);
    await expect(status).toHaveCount(1);
    const count = await carousel.locator('[data-body-card]').count();
    expect(count).toBeGreaterThan(1);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const scale of [1, 2]) {
        await setTextScale(page, scale);
        const failures = await carousel.evaluate(root => {
          const bounds = root.getBoundingClientRect();
          const nodes = root.querySelectorAll('button[aria-label="Previous slide"], button[aria-label="Next slide"], [aria-live="polite"][aria-atomic="true"]');
          return Array.from(nodes).flatMap(node => {
            const rect = node.getBoundingClientRect();
            const outside = !rect.width || !rect.height || rect.left < bounds.left - 1 || rect.right > Math.min(bounds.right, document.documentElement.clientWidth) + 1;
            const small = node.tagName === 'BUTTON' && (rect.width < 47.99 || rect.height < 47.99);
            return outside || small ? [node.getAttribute('aria-label') ?? 'slide position'] : [];
          });
        });
        expect(failures, `${route} ${width}px / ${scale * 100}%`).toEqual([]);
        await expect(next).toBeEnabled();
      }
    }
    await page.setViewportSize({ width: 320, height: 900 });
    await setTextScale(page, 2);
    // Reload at the narrow width for a deterministic initial position.
    expect((await page.reload()).ok()).toBe(true);
    await setTextScale(page, 2);
    await expect(status).toContainText(`1 / ${count}`);
    await next.focus();
    await expect(next).toBeFocused();
    await next.press('Enter');
    await expect(status).toContainText(`2 / ${count}`);
    await previous.focus();
    await expect(previous).toBeFocused();
    await previous.press('Enter');
    await expect(status).toContainText(`1 / ${count}`);
  });
}
