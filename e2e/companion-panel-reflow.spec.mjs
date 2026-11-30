import { expect, test } from '@playwright/test';
import { setTextScale } from './helpers/set-text-scale.mjs';

for (const [width, height] of [[320, 640], [320, 720], [390, 640], [390, 844]]) {
  test(`Companion content remains reachable at ${width}x${height} with 200% text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect((await page.goto('/about')).ok()).toBe(true);
    await setTextScale(page, 2);
    const dock = page.locator('.amaana-companion-dock button');
    await dock.click();
    const panel = page.locator('#amaana-companion-panel');
    await expect(panel).toBeVisible();
    const controls = [
      panel.getByRole('button', { name: 'Close companion', exact: true }),
      panel.getByRole('tab', { name: 'Ayah & Hadith', exact: true }),
      panel.getByRole('button', { name: 'Copy reading & references', exact: true }),
      panel.getByText('About these readings', { exact: true }),
    ];
    for (const control of controls) {
      await expect(control).toBeAttached();
      await control.focus();
      await control.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
      await expect(control).toBeFocused();
      await expect.poll(() => control.evaluate(node => {
        const owner = node.closest('.amaana-companion-panel');
        const outer = owner.getBoundingClientRect();
        const rect = node.getBoundingClientRect();
        const hit = document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
        return {
          inside: rect.top >= outer.top - 1 && rect.bottom <= outer.bottom + 1 &&
            rect.left >= outer.left - 1 && rect.right <= outer.right + 1,
          reachable: hit === node || node.contains(hit),
          horizontalFit: owner.scrollWidth <= owner.clientWidth + 1,
        };
      }), 'Focused Companion control must be visible, reachable and horizontally contained').toEqual({
        inside: true, reachable: true, horizontalFit: true,
      });
    }
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(dock).toBeFocused();
  });
}
