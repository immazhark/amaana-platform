import { expect, test } from '@playwright/test';
import { setTextScale } from './helpers/set-text-scale.mjs';

test('portfolio headings and documented impact remain readable at enlarged text', async ({ page }) => {
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 900 });
  expect((await page.goto('/our-work')).ok()).toBe(true);
  const categories = page.locator('details[data-work-category]');
  expect(await categories.count()).toBeGreaterThan(0);
  for (const category of await categories.all()) {
    const summary = category.locator(':scope > summary');
    await summary.scrollIntoViewIfNeeded();
    await summary.focus();
    await expect(summary).toBeFocused();
    if (await category.evaluate(node => node.open)) await summary.press('Enter');
    await expect(category).not.toHaveAttribute('open', '');
    await summary.press('Enter');
    await expect(category).toHaveAttribute('open', '');
  }
  const metric = page.locator('.v2-initiative-proof strong').first();
  await expect(metric).toBeVisible();
  const metricText = await metric.textContent();
  expect(metricText?.trim()).toBeTruthy();
  for (const width of [320, 360, 375, 390, 414, 430, 576, 600, 601, 768, 900, 1000, 1001, 1200, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scale of [1, 2]) {
      await setTextScale(page, scale);
      const headingWrap = await page.locator('.v2-cause-summary-title,.v2-initiative-copy h3').evaluateAll(nodes => nodes.filter(node => getComputedStyle(node).overflowWrap !== 'anywhere').map(node => node.textContent));
      expect(headingWrap, `${width}px / ${scale * 100}% heading wrapping`).toEqual([]);
      const failures = await categories.evaluateAll(nodes => nodes.flatMap(category => {
        const bounds = category.getBoundingClientRect();
        const failures = [];
        const fits = (rect, box) => rect.left >= box.left - 1 && rect.right <= box.right + 1;
        for (const element of category.querySelectorAll('.v2-cause-summary-copy,.v2-cause-summary-count,.v2-cause-summary-toggle,.v2-initiative-thumb,.v2-initiative-copy,.v2-initiative-proof:not(:empty),.v2-initiative-arrow')) {
          const box = element.getBoundingClientRect();
          if (!box.width || !box.height || !fits(box, bounds)) failures.push(`box: ${element.className}`);
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent.trim() || node.parentElement.closest('[aria-hidden=true],.sr-only,.v2-initiative-thumb')) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const rects = [...range.getClientRects()].filter(r => r.width && r.height);
            if (!rects.length || rects.some(r => !fits(r, bounds) || !fits(r, box))) {
              const style = getComputedStyle(node.parentElement);
              failures.push({ text: node.textContent, category: category.dataset.workCategory, parent: node.parentElement.className, font: style.font, wrap: style.overflowWrap, textWrap: style.textWrap, categoryWidth: bounds.width, elementWidth: box.width, left: box.left, right: box.right, rects: rects.map(r => ({ left: r.left, right: r.right })) });
            }
          }
        }
        return failures;
      }));
      expect(failures, `${width}px / ${scale * 100}% text`).toEqual([]);
      await expect(metric).toHaveText(metricText.trim());
      const link = page.locator('.v2-initiative-row').first();
      await link.focus();
      await expect(link).toBeFocused();
    }
  }
});
