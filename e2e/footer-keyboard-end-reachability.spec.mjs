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
      try {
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
      } catch (error) {
        // Geometry only; do not include page text, URLs, records or credentials.
        try {
          const geometry = await email.evaluate(node => {
            const box = r => ({ x: r.x, y: r.y, width: r.width, height: r.height });
            const header = document.querySelector('.site-header');
            const companion = document.querySelector('.amaana-companion-dock>button');
            const back = document.querySelector('.amaana-back-to-top');
            const root = document.scrollingElement;
            return {
              viewport: { width: innerWidth, height: innerHeight },
              scrollY, maxScrollY: root.scrollHeight - innerHeight,
              scrollPaddingTop: getComputedStyle(root).scrollPaddingTop,
              scrollPaddingBottom: getComputedStyle(root).scrollPaddingBottom,
              header: header ? box(header.getBoundingClientRect()) : null,
              companion: companion ? box(companion.getBoundingClientRect()) : null,
              back: back ? box(back.getBoundingClientRect()) : null,
              fragments: [...node.getClientRects()].map(r => {
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return { ...box(r), hitTag: hit?.tagName ?? null,
                  hitHeader: Boolean(hit?.closest('.site-header')),
                  hitCompanion: Boolean(hit?.closest('.amaana-companion')),
                  hitBack: Boolean(hit?.closest('.amaana-back-to-top')),
                  hitTarget: hit === node || node.contains(hit) };
              }),
            };
          });
          console.error('Footer focus geometry:', JSON.stringify(geometry));
        } catch { /* Preserve the original acceptance failure. */ }
        throw error;
      }
    });
  }
}
