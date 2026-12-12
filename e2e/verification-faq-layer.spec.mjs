import { expect, test } from '@playwright/test';
import { setTextScale } from './helpers/set-text-scale.mjs';

// Measure the real compiled component, not a copied CSS-module class name.
function measureFaq() {
  const root = document.querySelector('#verification-faq');
  if (!root) throw new Error('Missing verification FAQ');
  const origin = root.getBoundingClientRect();
  const properties = ['display', 'font-family', 'font-size', 'font-weight', 'line-height',
    'letter-spacing', 'color', 'background-color', 'margin-top', 'margin-bottom',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width',
    'border-top-color', 'border-radius', 'outline-width', 'outline-style', 'outline-color',
    'outline-offset', 'min-height', 'list-style-type', 'cursor', 'overflow', 'position',
    'text-wrap', 'content', 'top', 'right'];
  const style = (node, pseudo) => {
    const computed = getComputedStyle(node, pseudo);
    return Object.fromEntries(properties.map(name => [name, computed.getPropertyValue(name)]));
  };
  const nodes = [root, ...root.querySelectorAll('div, span, h2, p, details, summary')];
  return {
    nodes: nodes.map(node => {
      const rect = node.getBoundingClientRect();
      return { tag: node.tagName, box: [rect.x - origin.x, rect.y - origin.y, rect.width, rect.height],
        style: style(node), marker: node.tagName === 'SUMMARY' ? style(node, '::after') : null };
    }),
    open: [...root.querySelectorAll('details')].map(node => node.open),
    focused: root.querySelector('summary') === document.activeElement,
    focusVisible: root.querySelector('summary').matches(':focus-visible'),
    overflow: root.scrollWidth > root.clientWidth + 1,
  };
}

// Reverse only the proposed layer inside this test page. Other CSS stays intact.
// Fail closed if the compiler has not emitted a unique, isolated disclosure layer.
function restoreUnlayeredDisclosure() {
  const entry = document.querySelector('#verification-faq details');
  if (!entry || entry.classList.length !== 1) throw new Error('FAQ entry class is ambiguous');
  const selector = `.${CSS.escape(entry.classList[0])}`;
  const candidates = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    for (let index = 0; index < rules.length; index++) {
      const rule = rules[index];
      if (rule.constructor.name !== 'CSSLayerBlockRule' || !rule.name.includes('amaana-faq-disclosure')) continue;
      candidates.push({ sheet, index, rule });
    }
  }
  if (candidates.length !== 1) throw new Error(`Expected one FAQ disclosure layer; found ${candidates.length}`);
  const { sheet, index, rule } = candidates[0];
  const children = [...rule.cssRules];
  if (!children.length || children.some(child => child.constructor.name !== 'CSSStyleRule' ||
    !child.selectorText.includes(selector) || /\s*>\s*p\b/.test(child.selectorText))) {
    throw new Error('FAQ disclosure layer contains unexpected rules');
  }
  if (!children.some(child => child.selectorText === selector) ||
      !children.some(child => child.selectorText.includes('summary')) ||
      !children.some(child => child.selectorText.includes('::after'))) {
    throw new Error('FAQ disclosure layer is incomplete');
  }
  const text = children.map(child => child.cssText);
  sheet.deleteRule(index);
  text.forEach((css, offset) => sheet.insertRule(css, index + offset));
  return text.length;
}

for (const [width, height] of [[320, 640], [768, 844], [1440, 900]]) {
  for (const scale of [1, 2]) {
    test(`FAQ disclosure layer preserves cascade and native keyboard behavior (${width}px, ${scale * 100}% text)`, async ({ page }) => {
      await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height });
      expect((await page.goto('/how-we-verify')).ok()).toBe(true);
      await setTextScale(page, scale);
      await page.evaluate(() => document.fonts.ready);
      const faq = page.locator('#verification-faq');
      const first = faq.locator('details').first();
      const summary = first.locator('summary');
      await expect(summary).toBeVisible();
      await page.keyboard.press('Tab');
      await summary.focus();
      await expect(summary).toBeFocused();
      // :focus-visible can match before its computed indicator lands; snapshot only once it is painted.
      await expect(summary).toHaveCSS('outline-width', '3px');
      const closed = await page.evaluate(measureFaq);
      expect(closed.focusVisible).toBe(true);
      expect(closed.overflow).toBe(false);
      expect(closed.open[0]).toBe(false);
      await page.keyboard.press('Enter');
      await expect.poll(() => first.evaluate(node => node.open)).toBe(true);
      const opened = await page.evaluate(measureFaq);
      expect(opened.overflow).toBe(false);
      expect(opened.focused).toBe(true);
      expect(await page.evaluate(restoreUnlayeredDisclosure)).toBeGreaterThan(0);
      expect(await page.evaluate(measureFaq), 'open disclosure parity').toEqual(opened);
      await page.keyboard.press('Enter');
      await expect.poll(() => first.evaluate(node => node.open)).toBe(false);
      expect(await page.evaluate(measureFaq), 'closed disclosure parity').toEqual(closed);
    });
  }
}
