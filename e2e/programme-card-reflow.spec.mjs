import { expect, test } from '@playwright/test';
import { setTextScale } from './helpers/set-text-scale.mjs';

const widths = [320, 360, 375, 390, 414, 430, 600, 699, 700, 768, 901, 1024, 1199, 1200, 1440];
for (const route of ['/our-work/dates-distribution', '/our-work/eid-gift-kits']) {
  test(`${route} programme-year cards preserve enlarged text inside each slide`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
    await page.setViewportSize({ width: 320, height: 1000 });
    expect((await page.goto(route)).ok()).toBe(true);
    const carousel = page.locator('.campaign-pathway-carousel.body-carousel--timeline-impact');
    await expect(carousel).toHaveCount(1);
    const cards = carousel.locator('[data-body-card] .campaign-pathway-card');
    expect(await cards.count()).toBeGreaterThan(1);
    const originalTitles = await cards.locator('h3 a').allTextContents();
    const originalMetrics = await cards.locator('.canonical-pathway-metric strong').allTextContents();
    expect(originalMetrics.length).toBeGreaterThan(0);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 1000 });
      for (const scale of [1, 2]) {
        await setTextScale(page, scale);
        const failures = await cards.evaluateAll(items => items.flatMap(card => {
          const bounds = card.getBoundingClientRect();
          const slide = card.closest('[data-body-card]');
          const viewport = slide?.closest('[aria-label^="Slide viewport."]');
          if (!slide || !viewport) return ['missing slide or viewport'];
          const failures = [];
          if (slide.getBoundingClientRect().width > viewport.clientWidth + 1) failures.push('slide wider than viewport');
          for (const node of card.querySelectorAll('h3 a, p, .canonical-pathway-metric strong, .canonical-pathway-metric span, .v2-text-link')) {
            const range = document.createRange();
            range.selectNodeContents(node);
            const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0);
            if (!rects.length || rects.some(rect => rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1)) failures.push(node.textContent);
          }
          return failures;
        }));
        expect(failures, `${route}: ${width}px / ${scale * 100}%`).toEqual([]);
        expect(await cards.locator('h3 a').allTextContents()).toEqual(originalTitles);
        expect(await cards.locator('.canonical-pathway-metric strong').allTextContents()).toEqual(originalMetrics);
      }
    }
  });
}
