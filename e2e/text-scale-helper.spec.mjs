import { expect, test } from '@playwright/test';
import { setTextScale } from './helpers/set-text-scale.mjs';

test('repeated viewport and text scale changes do not compound through reduced-motion transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setContent(`<style>
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-delay: 0s !important;
        animation-duration: 0.01ms !important;
        animation-iteration-count: 1 !important;
        scroll-behavior: auto !important;
        transition-delay: 0s !important;
        transition-duration: 0.01ms !important;
      }
    }
    .probe { width: 10rem; }
  </style><div class="probe">Synthetic scale probe</div>`);
  for (const width of [320, 360, 390, 430, 576, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scale of [1, 2]) {
      await setTextScale(page, scale);
      const metrics = await page.locator('.probe').evaluate(node => ({
        root: parseFloat(getComputedStyle(document.documentElement).fontSize),
        width: node.getBoundingClientRect().width,
      }));
      expect(metrics).toEqual({ root: 16 * scale, width: 160 * scale });
    }
  }
});
