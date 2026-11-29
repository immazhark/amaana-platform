import { expect } from '@playwright/test';
import { settleStyles } from './settle-styles.mjs';

/** Set an absolute user-text scale, never multiply a transitioning computed size. */
export async function setTextScale(page, scale) {
  if (scale !== 1 && scale !== 2) throw new RangeError('Expected 100% or 200% text');
  await page.evaluate(async scale => {
    document.documentElement.style.setProperty('font-size', `${scale * 100}%`, 'important');
    await document.fonts.ready;
  }, scale);
  await settleStyles(page);
  await expect.poll(() => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)), {
    message: `root font size must settle at ${16 * scale}px`,
  }).toBe(16 * scale);
}
