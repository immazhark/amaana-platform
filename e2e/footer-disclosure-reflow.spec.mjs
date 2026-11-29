import { expect, test } from '@playwright/test';
import { setTextScale } from './helpers/set-text-scale.mjs';

test('footer contact and privacy disclosures remain readable at enlarged text', async ({ page }) => {
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 900 });
  expect((await page.goto('/about')).ok()).toBe(true);
  const footer = page.locator('.site-footer .footer-note');
  const email = footer.getByRole('link', { name: 'amaanafoundation24@gmail.com', exact: true });
  await expect(email).toHaveAttribute('href', 'mailto:amaanafoundation24@gmail.com');
  await expect(footer.locator(':scope > span')).toHaveCount(3);
  await expect(footer).toContainText('Domestic donations only. Public appeals and outcomes are shared subject to verification, consent and privacy safeguards.');
  for (const width of [320, 360, 375, 390, 414, 430, 576, 600, 601, 768, 900, 901, 1024, 1200, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scale of [1, 2]) {
      await setTextScale(page, scale);
      const failures = await footer.evaluate(note => {
        const bounds = note.getBoundingClientRect();
        const site = note.closest('.site-footer').getBoundingClientRect();
        const fits = rect => rect.left >= Math.max(bounds.left, site.left) - 1 && rect.right <= Math.min(bounds.right, site.right) + 1 && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1;
        const failures = [];
        for (const el of note.querySelectorAll('span,a')) {
          const rect = el.getBoundingClientRect();
          if (!rect.width || !rect.height || !fits(rect)) failures.push(`box: ${el.textContent}`);
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const rects = [...range.getClientRects()].filter(r => r.width && r.height);
            if (!rects.length || rects.some(r => !fits(r))) failures.push(`text: ${node.textContent}`);
          }
        }
        return failures;
      });
      expect(failures, `${width}px / ${scale * 100}% text`).toEqual([]);
      await email.focus();
      await expect(email).toBeFocused();
    }
  }
});
