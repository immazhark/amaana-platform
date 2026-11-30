import { expect, test } from '@playwright/test';
import { setTextScale } from './helpers/set-text-scale.mjs';

for (const [width, height, scale, overlay] of [[320, 720, 1, 'companion'], [390, 844, 2, 'companion'], [600, 720, 1, 'companion'], [390, 844, 1, 'back']]) {
  test(`keyboard focus clears the ${overlay} control at ${width}px / ${scale * 100}% text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect((await page.goto('/about')).ok()).toBe(true);
    await setTextScale(page, scale);
    const floating = overlay === 'companion' ? '.amaana-companion-dock button' : '.amaana-back-to-top';
    if (overlay === 'back') await page.evaluate(() => window.scrollTo(0, 1000));
    await expect(page.locator(floating)).toBeVisible();
    // Synthetic focus targets, positioned under the real application control.
    // Keep these fixtures in the browser only; never mutate production content.
    const covered = await page.evaluate(selector => {
      const dock = document.querySelector(selector);
      const main = document.querySelector('main');
      const wrap = document.createElement('div');
      // Keep the synthetic target above ordinary content stacking contexts,
      // but below every mounted floating control. Equal z-index layers can
      // otherwise hide this test-only button behind a later page paragraph.
      const layers = [...document.querySelectorAll('.amaana-companion, .amaana-back-to-top')]
        .map(node => Number(getComputedStyle(node).zIndex));
      if (!layers.length || layers.some(layer => !Number.isInteger(layer) || layer <= 1)) {
        throw new Error('Synthetic focus probe requires a positive floating-control stack level');
      }
      wrap.style.cssText = `position:absolute;top:0;left:0;width:0;height:0;z-index:${Math.min(...layers) - 1}`;
      main.prepend(wrap);
      const origin = wrap.getBoundingClientRect();
      const bounds = dock.getBoundingClientRect();
      const x = bounds.left + bounds.width / 2;
      const y = bounds.top + bounds.height / 2;
      for (const [id, left, top] of [['focus-probe-start', 24, y - 80], ['focus-probe-target', x - 24, y - 24]]) {
        const button = document.createElement('button');
        button.id = id;
        button.type = 'button';
        button.textContent = id.endsWith('start') ? 'A' : 'B';
        button.style.cssText = `position:absolute;left:${left - origin.left}px;top:${top - origin.top}px;width:48px;height:48px;padding:0`;
        wrap.append(button);
      }
      document.getElementById('focus-probe-start').focus({ preventScroll: true });
      const hit = document.elementFromPoint(x, y);
      return hit === dock || dock.contains(hit);
    }, floating);
    expect(covered, 'Test target starts underneath the real floating control').toBe(true);
    await expect(page.locator('#focus-probe-start')).toBeFocused();
    await page.keyboard.press('Tab');
    const target = page.locator('#focus-probe-target');
    await expect(target).toBeFocused();
    try {
      await expect.poll(() => target.evaluate(node => {
        const r = node.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.top >= 0 && r.bottom <= innerHeight && (hit === node || node.contains(hit));
      }), 'Native keyboard focus must reveal the covered control').toBe(true);
    } catch (error) {
      // Collect geometry only on failure; preserve the original assertion and error.
      try {
        const geometry = await page.evaluate(selector => {
          const node = document.getElementById('focus-probe-target');
          const dock = document.querySelector(selector);
          const root = document.documentElement;
          const scroll = document.scrollingElement;
          const rect = element => {
            if (!element) return null;
            const { x, y, width, height } = element.getBoundingClientRect();
            return { x, y, width, height };
          };
          const r = node?.getBoundingClientRect();
          const hit = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
          return {
            scrollY: window.scrollY,
            maxScrollY: scroll ? scroll.scrollHeight - scroll.clientHeight : null,
            viewport: { width: innerWidth, height: innerHeight },
            visualViewport: visualViewport ? { width: visualViewport.width, height: visualViewport.height, offsetTop: visualViewport.offsetTop } : null,
            scrollPaddingBottom: getComputedStyle(root).scrollPaddingBottom,
            scrollPaddingTop: getComputedStyle(root).scrollPaddingTop,
            rootFontSize: getComputedStyle(root).fontSize,
            focused: document.activeElement === node,
            focusVisible: node?.matches(':focus-visible') ?? false,
            target: rect(node), overlay: rect(dock), hit: rect(hit),
            hitTarget: !!node && (hit === node || node.contains(hit)),
            hitOverlay: !!dock && (hit === dock || dock.contains(hit)),
            hitTag: hit?.tagName ?? null,
          };
        }, floating);
        console.error('Floating focus geometry:', JSON.stringify(geometry));
      } catch {
        console.error('Floating focus geometry unavailable');
      }
      throw error;
    }
  });
}
