import { expect, test } from '@playwright/test';
import { setTextScale } from './helpers/set-text-scale.mjs';

// Candidate for isolated application verification only. Do not treat a
// source-shaped local fixture as proof of a defect in the hosted application.
for (const [width, height] of [[320, 640], [390, 844], [600, 720]]) {
  for (const scale of [1, 2]) {
    test(`footer email remains reachable at document end (${width}x${height}, ${scale * 100}% text)`, async ({ page }) => {
      await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height });
      expect((await page.goto('/about')).ok()).toBe(true);
      await setTextScale(page, scale);
      const email = page.locator('.site-footer .footer-note').getByRole('link', { name: 'amaanafoundation24@gmail.com', exact: true });
      const group = page.locator('.site-footer .footer-nav-group').filter({ hasText: 'Trust & policies' });
      const disclosure = group.getByRole('button', { name: 'Trust & policies' });
      const terms = group.getByRole('link', { name: 'Terms', exact: true });
      // The existing footer disclosure is closed on smaller viewports. Its
      // toggle is the preceding keyboard stop; on wider layouts use Terms.
      const previous = await disclosure.isVisible() && await disclosure.getAttribute('aria-expanded') === 'false' ? disclosure : terms;
      await expect(previous).toBeVisible();
      await previous.focus();
      await expect(previous).toBeFocused();
      await page.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight));
      await expect(page.locator('.amaana-back-to-top')).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(email).toBeFocused();
      await expect.poll(() => email.evaluate(node => {
        const root = document.scrollingElement;
        const rects = [...node.getClientRects()].filter(r => r.width && r.height);
        const hit = r => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          focused: document.activeElement === node,
          fragments: rects.length > 0,
          inside: rects.every(r => r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth),
          reachable: rects.every(r => { const el = hit(r); return el === node || node.contains(el); }),
          finiteScroll: Number.isFinite(root.scrollTop),
        };
      }), 'Every wrapped email fragment must be visible and hit-testable after native Tab').toEqual({
        focused: true, fragments: true, inside: true, reachable: true, finiteScroll: true,
      });
    });
  }
}
