import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { waitForPublicOverview } from './helpers/public-overview-ready.mjs';
import { settleStyles } from './helpers/settle-styles.mjs';

// AF-R025: verify every actual shared heading is horizontally contained and
// readable, plus at least one real multiline heading per public overview route.
// A short title may legitimately occupy one line at 390px.
for (const width of [320, 390]) {
  for (const route of ['/our-work', '/stories']) {
    test(`shared SectionHeading uses readable leading on ${route} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
      expect(response?.ok()).toBeTruthy();

      const titles = page.locator('.af-section-heading .v2-section-title');
      await expect(titles.first()).toBeVisible();
      const metrics = await titles.evaluateAll(nodes =>
        nodes.filter(node => node.getClientRects().length > 0).map(node => {
          const style = getComputedStyle(node);
          const bounds = node.getBoundingClientRect();
          const lineHeight = parseFloat(style.lineHeight);
          return {
            text: node.textContent?.trim(),
            leading: lineHeight / parseFloat(style.fontSize),
            lines: bounds.height / lineHeight,
            left: bounds.left,
            right: bounds.right,
          };
        }),
      );

      expect(metrics.length, route).toBeGreaterThan(0);
      for (const metric of metrics) {
        expect(metric.text?.length, route).toBeGreaterThan(0);
        expect(metric.leading, metric.text).toBeGreaterThanOrEqual(1.12);
        expect(metric.left, metric.text).toBeGreaterThanOrEqual(-1);
        expect(metric.right, metric.text).toBeLessThanOrEqual(width + 1);
      }
      expect(
        metrics.some(metric => metric.lines >= 1.45),
        `${route} must contain at least one actual multiline title at ${width}px`,
      ).toBe(true);
    });
  }
}

// AF-R025: direct v2/v3 editorial headings are not SectionHeading components.
// Test the actual Contact, Impact and Faith overview headings at narrow widths.
const directEditorialHeadings = [
  { route: '/contact', selector: '.v2-contact-safety h2.v2-section-title' },
  { route: '/impact', selector: '.v2-impact-trust h2.v2-section-title' },
  { route: '/faith-and-reflections', selector: '.v2-faith-action h2.v2-section-title' },
];

for (const width of [320, 390]) {
  for (const { route, selector } of directEditorialHeadings) {
    test(`direct editorial heading keeps readable leading at ${width}px on ${route}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
      expect(response?.ok(), route).toBeTruthy();

      const heading = page.locator(selector);
      await expect(heading).toBeVisible();
      const metrics = await heading.evaluate(node => {
        const style = getComputedStyle(node);
        const bounds = node.getBoundingClientRect();
        const lineHeight = parseFloat(style.lineHeight);
        return {
          text: node.textContent?.trim(),
          fontSize: parseFloat(style.fontSize),
          leading: lineHeight / parseFloat(style.fontSize),
          lines: bounds.height / lineHeight,
          left: bounds.left,
          right: bounds.right,
        };
      });
      expect(metrics.text?.length, route).toBeGreaterThan(15);
      expect(metrics.fontSize, route).toBeGreaterThan(20);
      expect(metrics.leading, route).toBeGreaterThanOrEqual(1.12);
      // 16 Dec 2026 type scale: smaller headings may now fit on one line at 390px; leading and containment still apply.
      expect(metrics.lines, route).toBeGreaterThanOrEqual(0.95);
      expect(metrics.left, route).toBeGreaterThanOrEqual(-1);
      expect(metrics.right, route).toBeLessThanOrEqual(width + 1);
    });
  }
}

// AF-R025: PageHero headings can wrap on narrow screens and must retain
// readable line-box separation without increasing public page overflow.
for (const width of [320, 390]) {
  test(`PageHero title uses legible multiline leading at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const response = await page.goto('/get-involved', { waitUntil: 'domcontentloaded' });
    expect(response?.ok()).toBeTruthy();
    const result = await page.locator('.page-hero__title').first().evaluate(heading => {
      const style = getComputedStyle(heading);
      return {
        text: heading.textContent?.trim(),
        fontSize: parseFloat(style.fontSize),
        lineHeight: parseFloat(style.lineHeight),
        width: heading.getBoundingClientRect().width,
      };
    });
    expect(result.text?.length).toBeGreaterThan(5);
    expect(result.fontSize).toBeGreaterThan(20);
    expect(result.lineHeight / result.fontSize).toBeGreaterThanOrEqual(1.12);
    expect(result.width).toBeGreaterThan(0);
  });
}


for (const width of [320, 390, 768, 1024, 1440, 1920]) {
  test(`banner hierarchy and grouped evidence headings at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/browser-acceptance/home-hero');
    const banner = await page.locator('.v3-home-banner-slide--story').first().evaluate(node => {
      const title = node.querySelector('.v3-home-banner-brandline');
      const r = node.getBoundingClientRect();
      return { font: parseFloat(getComputedStyle(title).fontSize), inside: [...node.querySelectorAll('.v3-home-banner-content > *')].every(el => { const b = el.getBoundingClientRect(); return b.top >= r.top && b.bottom <= r.bottom; }) };
    });
    const bodySize = await page.locator('.v3-section h2').evaluateAll(nodes => Math.max(...nodes.map(node => parseFloat(getComputedStyle(node).fontSize))));
    expect(banner.font).toBeGreaterThan(bodySize);
    expect(banner.inside).toBe(true);
    for (const path of ['/our-work', '/impact', '/stories', '/faith-and-reflections', '/request-assistance', '/our-work/eid-gift-kits']) {
      await page.goto(path);
      const metrics = await page.locator('main h2').evaluateAll(nodes => nodes.filter(n => !n.closest('.v3-home-banner')).map(node => ({ font: parseFloat(getComputedStyle(node).fontSize), grouped: !node.classList.contains('v2-section-title') || !node.previousElementSibling?.classList.contains('v2-section-label') || node.previousElementSibling.getBoundingClientRect().bottom <= node.getBoundingClientRect().top })));
      for (const metric of metrics) { expect(metric.font, path).toBeLessThanOrEqual(56); expect(metric.grouped, path).toBe(true); }
    }
  });
}

const cases = [
  { route: '/stories', selector: '.v2-stories-feature-copy h2', fixtureKind: 'stories-feature' },
  { route: '/faith-and-reflections', selector: '.v2-faith-standard h2', fixtureKind: 'faith-standard' },
  { route: '/faith-and-reflections', selector: '.v2-faith-feature-copy h2', fixtureKind: 'faith-feature' },
  { route: '/our-work', selector: '.v2-cause-summary-title', fixtureKind: 'cause-summary' },
];

for (const width of [1440, 390]) {
  test(`route-specific editorial headings remain subordinate to PageHero at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width <= 430 ? 844 : 1000 });
    await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));

    for (const sample of cases) {
      const response = await page.goto(sample.route, { waitUntil: 'domcontentloaded' });
      expect(response?.ok(), `${sample.route} should render`).toBeTruthy();

      const metrics = await page.evaluate(({ selector, fixtureKind }) => {
        const add = (parent, tag, className, text) => {
          const node = document.createElement(tag);
          if (className) node.className = className;
          if (text) node.textContent = text;
          parent.appendChild(node);
          return node;
        };

        let hero = document.querySelector('.page-hero__title');
        if (!hero) {
          const host = add(document.body, 'section', 'page-hero page-hero--level1');
          host.setAttribute('data-visual-test-fixture', 'page-hero');
          const shell = add(host, 'div', 'page-hero__shell');
          const grid = add(shell, 'div', 'page-hero__grid');
          const copy = add(grid, 'div', 'page-hero__copy');
          hero = add(copy, 'h1', 'page-hero__title', 'Amaana Foundation');
        }

        let heading = document.querySelector(selector);
        if (!heading) {
          const host = add(document.body, 'div');
          host.setAttribute('data-visual-test-fixture', 'route-heading');

          if (fixtureKind === 'stories-feature') {
            heading = add(add(host, 'div', 'v2-stories-feature-copy'), 'h2', '', 'Featured field note');
          } else if (fixtureKind === 'faith-standard') {
            heading = add(add(host, 'section', 'v2-faith-standard'), 'h2', '', 'Editorial trust');
          } else if (fixtureKind === 'faith-feature') {
            heading = add(add(host, 'div', 'v2-faith-feature-copy'), 'h2', '', 'Featured reflection');
          } else if (fixtureKind === 'cause-summary') {
            const details = add(host, 'details', 'v2-cause-disclosure');
            const summary = add(details, 'summary', 'v2-cause-summary');
            const title = add(add(add(summary, 'h2', 'v2-cause-summary-heading'), 'span', 'v2-cause-summary-copy'), 'span', 'v2-cause-summary-title', 'Medical & Financial Relief');
            heading = title;
          }
        }

        return hero && heading ? {
          heroSize: parseFloat(getComputedStyle(hero).fontSize),
          headingSize: parseFloat(getComputedStyle(heading).fontSize),
          family: getComputedStyle(heading).fontFamily,
        } : null;
      }, sample);

      expect(metrics, `${sample.selector} should resolve`).toBeTruthy();
      expect(metrics.heroSize - metrics.headingSize, `${sample.selector} should remain clearly below the PageHero title`).toBeGreaterThanOrEqual(8);
      expect(metrics.family).toMatch(/Georgia|Times New Roman/i);
    }
  });
}


test('canonical public typography roles stay restrained and consistent', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  for (const route of ['/about', '/get-involved', '/governance', '/transparency', '/compliance']) {
    const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
    expect(response?.ok(), `${route} should render`).toBeTruthy();
    const metrics = await page.evaluate(() => {
      const hero = document.querySelector('.page-hero__title');
      const nav = document.querySelector('.site-header .nav-link');
      const active = document.querySelector('.site-header .nav-link.active');
      const button = document.querySelector('.page-hero__button, .v2-button');
      const label = document.querySelector('.page-hero__eyebrow, .v2-section-label');
      const textLink = document.querySelector('.v2-text-link, .canonical-block a');
      const read = node => node ? {
        family: getComputedStyle(node).fontFamily,
        weight: Number.parseInt(getComputedStyle(node).fontWeight, 10),
        decoration: getComputedStyle(node).textDecorationLine,
      } : null;
      return { hero: read(hero), nav: read(nav), active: read(active), button: read(button), label: read(label), textLink: read(textLink) };
    });
    expect(metrics.hero?.family).toMatch(/Georgia|Times New Roman/i);
    expect(metrics.hero?.weight).toBeLessThanOrEqual(500);
    if (metrics.nav) expect(metrics.nav.weight).toBeLessThanOrEqual(600);
    if (metrics.active) expect(metrics.active.weight).toBeLessThanOrEqual(700);
    if (metrics.button) expect(metrics.button.weight).toBeLessThanOrEqual(700);
    if (metrics.label) expect(metrics.label.weight).toBeLessThanOrEqual(700);
    if (metrics.textLink) {
      expect(metrics.textLink.weight).toBeLessThanOrEqual(700);
      expect(metrics.textLink.decoration).toContain('underline');
    }
  }
});

test('canonical trust and about narrative sections are not rendered as repetitive boxed cards', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  for (const route of ['/about']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    const surfaces = await page.locator('.canonical-body--about > .canonical-block:nth-child(-n+2)').evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      return { radius: parseFloat(style.borderRadius), shadow: style.boxShadow, left: style.borderLeftWidth, right: style.borderRightWidth };
    }));
    for (const surface of surfaces) {
      expect(surface.radius).toBeLessThanOrEqual(1);
      expect(surface.shadow).toBe('none');
      expect(parseFloat(surface.left)).toBe(0);
      expect(parseFloat(surface.right)).toBe(0);
    }
  }
});


test('L1 discovery metadata does not overpower content hierarchy', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  const checks = [
    ['/our-work', '.v2-initiative-copy small'],
    ['/impact', '.v2-impact-tile-copy small'],
    ['/stories', '.v2-stories-feature-copy small, .v2-stories-card-copy small'],
    ['/faith-and-reflections', '[class*="emptyKicker"]'],
  ];
  for (const [route, selector] of checks) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    const nodes = page.locator(selector);
    const count = await nodes.count();
    for (let i = 0; i < count; i += 1) {
      const weight = Number.parseInt(await nodes.nth(i).evaluate(node => getComputedStyle(node).fontWeight), 10);
      expect(weight, `${route} metadata weight`).toBeLessThanOrEqual(700);
    }
  }
});

test('Our Work disclosure exposes a visible keyboard focus indicator', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  await page.goto('/our-work', { waitUntil: 'domcontentloaded' });
  await waitForPublicOverview(page, '/our-work');
  const summary = page.locator('.v2-cause-summary').first();
  await summary.focus();
  const focus = await summary.evaluate(node => {
    const style = getComputedStyle(node);
    return { width: parseFloat(style.outlineWidth), style: style.outlineStyle, offset: parseFloat(style.outlineOffset) };
  });
  expect(focus.width).toBeGreaterThanOrEqual(2);
  expect(focus.style).not.toBe('none');
  expect(focus.offset).toBeGreaterThanOrEqual(2);
});


test('remaining L1 metadata and action text stay within canonical emphasis', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  const checks = [
    ['/', '.v3-proof-label, .v3-label, .v3-work-card-body small'],
    ['/get-involved', '.v2-intent-marker, .v2-intent-arrow'],
    ['/appeals', '.v2-appeals-trustline .v2-shell, .v2-appeal-card-head, .v2-appeal-card-link'],
  ];
  for (const [route, selector] of checks) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    const weights = await page.locator(selector).evaluateAll(nodes => nodes.map(node => Number.parseInt(getComputedStyle(node).fontWeight, 10)));
    for (const weight of weights) expect(weight, `${route} metadata/action weight`).toBeLessThanOrEqual(700);
  }
});


test('L2 programme metadata and prose follow canonical reading hierarchy', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  const routes = ['/our-work/eid-gift-kits', '/our-work/qurbani-meat-distribution', '/our-work/taleem', '/our-work/winter-relief'];
  for (const route of routes) {
    const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
    expect(response?.ok(), `${route} should render`).toBeTruthy();
    const weights = await page.locator('.campaign-breadcrumb nav, .campaign-history-note span, .campaign-clinical-note span:first-child').evaluateAll(nodes => nodes.map(node => Number.parseInt(getComputedStyle(node).fontWeight, 10)));
    for (const weight of weights) expect(weight).toBeLessThanOrEqual(700);
    const timelineWeights = await page.locator('.canonical-facts--timeline li').evaluateAll(nodes => nodes.map(node => Number.parseInt(getComputedStyle(node, '::before').fontWeight, 10)));
    for (const weight of timelineWeights) expect(weight).toBeLessThanOrEqual(700);
    const prose = page.locator('.campaign-story-copy').first();
    if (await prose.count()) {
      const width = await prose.evaluate(node => parseFloat(getComputedStyle(node).maxWidth));
      expect(width).toBeLessThanOrEqual(1024);
    }
  }
});


test('institutional routes keep evidence metadata subordinate and focus visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  const checks = [
    ['/governance', '.governance-summary span, .canonical-pathway span'],
    ['/how-we-verify', '.canonical-body--timeline .canonical-block::before'],
    ['/recognition', '[class*="meta"] > span, [class*="meta"] dt'],
    ['/contact', '.v2-intent-marker, .v2-intent-arrow'],
  ];
  for (const [route, selector] of checks) {
    const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
    expect(response?.ok(), `${route} should render`).toBeTruthy();
    if (selector.includes('::before')) {
      const weights = await page.locator('.canonical-body--timeline .canonical-block').evaluateAll(nodes => nodes.map(node => Number.parseInt(getComputedStyle(node, '::before').fontWeight, 10)));
      for (const weight of weights) expect(weight).toBeLessThanOrEqual(700);
    } else {
      const weights = await page.locator(selector).evaluateAll(nodes => nodes.map(node => Number.parseInt(getComputedStyle(node).fontWeight, 10)));
      for (const weight of weights) expect(weight).toBeLessThanOrEqual(700);
    }
  }
});


test('transactional form emphasis stays readable without typographic shouting', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  for (const route of ['/donate', '/request-assistance']) {
    const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
    expect(response?.ok(), `${route} should render`).toBeTruthy();
    const weights = await page.locator('.v2-premium-form .field label, [class*="checkoutLabel"], [class*="intentGroup"] legend, [class*="progress"] button').evaluateAll(nodes => nodes.map(node => Number.parseInt(getComputedStyle(node).fontWeight, 10)));
    for (const weight of weights) expect(weight, `${route} form emphasis`).toBeLessThanOrEqual(700);
  }
});

test('private state pages keep status metadata subordinate', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/request-assistance/status', { waitUntil: 'domcontentloaded' });
  const nodes = page.locator('.v2-reference-block span, .v2-state-steps > span');
  const count = await nodes.count();
  if (count === 0) return;
  const weights = await nodes.evaluateAll(items => items.map(node => Number.parseInt(getComputedStyle(node).fontWeight, 10)));
  for (const weight of weights) expect(Number.isFinite(weight) && weight <= 700).toBe(true);
});


test('policy routes preserve long-form reading hierarchy', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
  for (const route of ['/privacy', '/terms', '/donation-policy', '/refund-policy']) {
    const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
    expect(response?.ok(), `${route} should render`).toBeTruthy();
    const labels = await page.locator('.v2-policy-principles span, .v2-policy-layout > aside p').evaluateAll(nodes => nodes.map(node => Number.parseInt(getComputedStyle(node).fontWeight, 10)));
    for (const weight of labels) expect(weight).toBeLessThanOrEqual(700);
    const prose = page.locator('.v2-policy-sections p').first();
    const lineHeight = await prose.evaluate(node => parseFloat(getComputedStyle(node).lineHeight) / parseFloat(getComputedStyle(node).fontSize));
    expect(lineHeight).toBeGreaterThanOrEqual(1.65);
  }
});


for (const width of [390, 1280]) {
  for (const surface of [
    { path: '/governance', selector: '.governance-summary span', count: 3 },
    { path: '/privacy', selector: '.v2-policy-principles span', count: 3 },
    { path: '/privacy', selector: '.v2-policy-layout > aside > p', count: 1 },
  ]) {
    test(`readable labels ${surface.selector} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
      const response = await page.goto(surface.path, { waitUntil: 'domcontentloaded' });
      expect(response?.ok()).toBeTruthy();
      const labels = page.locator(surface.selector);
      await expect(labels).toHaveCount(surface.count);
      for (const label of await labels.all()) {
        expect(await label.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(12);
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await settleStyles(page);
      for (const label of await labels.all()) {
        expect(await label.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(24);
        expect(await label.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      }
    });
  }
}

for (const width of [390, 1280]) {
  test(`private assistance eyebrow remains readable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
    const response = await page.goto('/request-assistance', { waitUntil: 'domcontentloaded' });
    expect(response?.ok()).toBeTruthy();
    const label = page.locator('.v2-assistance-form .v2-form-heading > span');
    await expect(label).toHaveCount(1);
    await expect(label).toHaveText('Private submission');
    expect(await label.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(12);
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await settleStyles(page);
    expect(await label.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(24);
    const contained = await label.evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const host = node.closest('.v2-form-heading').getBoundingClientRect();
      return [...range.getClientRects()].every(rect => rect.left >= host.left - 1 && rect.right <= host.right + 1);
    });
    expect(contained).toBe(true);
  });
}

for (const width of [390, 1280]) {
  for (const state of ['received', 'tracking', 'acknowledgement']) {
    test(`private ${state} metadata remains readable at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
      const reference = 'SYNTHETIC-READABILITY-ONLY';
      const token = 'synthetic-readability-token-no-real-record';
      await page.route('**/api/assistance/status', route => route.fulfill({
        status: 200, json: { found: true, status: 'SUBMITTED', createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-02T00:00:00.000Z' },
      }));
      await page.route('**/api/donations/acknowledgement', route => route.fulfill({
        status: 200, json: {
          found: true,
          presentation: { tone: 'captured', heading: 'Synthetic acknowledgement', summary: 'Browser-only typography fixture.', statusLabel: 'Captured' },
          donation: { referenceNumber: reference, receiptNumber: 'SYNTHETIC-RECEIPT', donorName: 'Synthetic donor', givingIntent: 'GENERAL', amount: 100,
            refundedAmount: 0, recordDate: '2026-10-01T00:00:00.000Z', providerPaymentId: null, appeal: { title: 'Synthetic appeal', slug: 'synthetic-appeal' } },
        },
      }));
      const fragment = new URLSearchParams({ reference, token }).toString();
      const path = state === 'acknowledgement'
        ? `/donations/${reference}/acknowledgement#token=${token}`
        : `/request-assistance/${state === 'tracking' ? 'status' : 'received'}#${fragment}`;
      expect((await page.goto(path, { waitUntil: 'domcontentloaded' }))?.ok()).toBeTruthy();
      const selectors = state === 'acknowledgement'
        ? ['.v2-receipt-status > span', '.v2-receipt-sheet-head span']
        : ['.v2-reference-block > span', '.v2-state-steps > span'];
      for (const selector of selectors) {
        const label = page.locator(selector);
        await expect(label).toHaveCount(1);
        await expect(label).toBeVisible();
        expect(await label.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(12);
      }
      const heading = page.locator(state === 'acknowledgement' ? '.v2-receipt-hero h1' : '.v2-state-hero h1');
      await expect(heading).toHaveCount(1);
      const headingRatio = () => heading.evaluate(node => {
        const style = getComputedStyle(node);
        return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
      });
      expect(await headingRatio(), `${state} heading leading`).toBeGreaterThanOrEqual(1.14);

      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await settleStyles(page);
      expect(await headingRatio(), `${state} heading leading at 200% text`).toBeGreaterThanOrEqual(1.14);
      for (const selector of selectors) {
        const label = page.locator(selector);
        expect(await label.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(24);
        const contained = await label.evaluate(node => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const host = node.parentElement.getBoundingClientRect();
          return [...range.getClientRects()].every(rect => rect.left >= host.left - 1 && rect.right <= host.right + 1);
        });
        expect(contained, selector).toBe(true);
      }
    });
  }
}

const readablePublicSurfaces = [
  [
    "/",
    ".v3-proof-label, .v3-work-card-body small"
  ],
  [
    "/our-work",
    ".page-hero__eyebrow, .v2-initiative-copy small, [class*=\"filterLabel\"]"
  ],
  [
    "/impact",
    ".page-hero__eyebrow, .v2-impact-tile-copy small, .v2-impact-tile-action"
  ],
  [
    "/appeals",
    ".page-hero__eyebrow, .v2-appeal-card-head, .v2-appeal-progress-foot"
  ],
  [
    "/stories",
    ".page-hero__eyebrow, .v2-stories-card-copy > span, .v2-stories-card-copy small"
  ],
  [
    "/faith-and-reflections",
    ".page-hero__eyebrow, .v2-faith-library-item > span, .v2-faith-library-item > small"
  ],
  [
    "/recognition",
    ".page-hero__eyebrow, [class*=\"meta\"] > span, [class*=\"meta\"] dt"
  ],
  [
    "/privacy",
    ".page-hero__eyebrow, [class*=\"matrixGrid\"] span"
  ],
  [
    "/transparency",
    ".page-hero__eyebrow, .v2-transparency-folio-head, .v2-transparency-folio-foot"
  ],
  [
    "/request-assistance",
    ".page-hero__eyebrow, .v2-assistance-form .v2-form-heading > span"
  ],
  [
    "/our-work/eid-gift-kits",
    ".page-hero__eyebrow, .campaign-impact-strip span, .campaign-history-note span"
  ]
];
for (const width of [390, 1280]) {
  for (const [path, selector] of readablePublicSurfaces) {
    test(`public metadata readability ${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
      // A DOMContentLoaded-only wait can race a late document navigation
      // after the test sets an inline root font-size; wait for the full load.
      expect((await page.goto(path, { waitUntil: 'load' }))?.ok()).toBeTruthy();
      await waitForPublicOverview(page, path);
      const labels = page.locator(selector);
      expect(await labels.count(), `${path} must expose real metadata`).toBeGreaterThan(0);
      const read = () => labels.evaluateAll(nodes => nodes.filter(node =>
        node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden'
      ).map(node => ({ text: node.textContent?.trim(), size: parseFloat(getComputedStyle(node).fontSize) })));
      const normal = await read();
      expect(normal.length, `${path} must expose visible metadata`).toBeGreaterThan(0);
      for (const label of normal) expect(label.size, `${path}: ${label.text}`).toBeGreaterThanOrEqual(12);
      // Install root enlargement on the *next document*, not the previous
      // document that can be replaced by a late redirect or navigation.
      // Root and labels are measured atomically after the new page loads.
      await page.addInitScript(() => {
        const applyScale = () => {
          const style = document.createElement('style');
          style.dataset.amaanaTestRootScale = '200';
          style.textContent = 'html:root { font-size: 200% !important; }';
          document.head.append(style);
        };
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', applyScale, { once: true });
        } else {
          applyScale();
        }
      });
      expect((await page.reload({ waitUntil: 'load' }))?.ok()).toBeTruthy();
      await waitForPublicOverview(page, path);
      await settleStyles(page);
      const scaled = await page.evaluate(selector => ({
        root: parseFloat(getComputedStyle(document.documentElement).fontSize),
        labels: [...document.querySelectorAll(selector)]
          .filter(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
          .map(node => ({ text: node.textContent?.trim(), size: parseFloat(getComputedStyle(node).fontSize) })),
      }), selector);
      expect(scaled.root, `${path}: computed root after enlarged document load`).toBeGreaterThanOrEqual(32);
      expect(scaled.labels.length, `${path}: visible labels after enlarged load`).toBeGreaterThan(0);
      for (const label of scaled.labels) expect(label.size, `${path}: ${label.text}`).toBeGreaterThanOrEqual(24);
    });
  }
}

for (const width of [390, 1280]) {
  test(`shared rail, footer and Companion labels stay readable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Fix the client clock and API response so the loaded prayer layout is
    // exercised without external timing services or local-date rollover.
    await page.clock.setFixedTime(new Date('2026-10-12T05:00:00Z'));
    await page.route('**/api/public/islamic-companion?*', route => route.fulfill({
      status: 200,
      json: {
        school: new URL(route.request().url()).searchParams.get('school'),
        today: { date: '2026-10-12', timings: { Fajr: '05:00', Sunrise: '06:00', Dhuhr: '12:30', Asr: '16:00', Maghrib: '18:00', Isha: '19:30' } },
        tomorrow: null,
        method: 'Browser regression fixture',
        asr: 'Hanafi',
        moon: null,
        eveningMoon: null,
        note: 'Synthetic timings for layout verification only.',
      },
    }));
    expect((await page.goto('/about')).ok()).toBe(true);
    const selectors = [
      '.amaana-rail-label',
      '.site-footer .footer-kicker',
      '.footer-brand-copy small',
      ...(width > 640 ? ['.amaana-companion-dock small'] : []),
    ];
    for (const scale of [1, 2]) {
      if (scale === 2) {
        // Measure a freshly loaded enlarged document. Separate in-place root
        // mutations and text reads previously observed inconsistent hydration.
        await page.addInitScript(() => {
          const applyScale = () => {
            const style = document.createElement('style');
            style.dataset.amaanaTestRootScale = '200';
            style.textContent = 'html:root { font-size: 200% !important; }';
            document.head.append(style);
          };
          if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', applyScale, { once: true });
          } else {
            applyScale();
          }
        });
        expect((await page.reload({ waitUntil: 'load' }))?.ok()).toBeTruthy();
      }
      for (const selector of selectors) {
        const label = page.locator(selector);
        await expect(label).toHaveCount(1);
        await expect(label).toBeVisible();
        await settleStyles(page);
        const metrics = await label.evaluate(node => ({
          root: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
          text: Number.parseFloat(getComputedStyle(node).fontSize),
        }));
        expect(metrics.root, selector + ': root size').toBeGreaterThanOrEqual(16 * scale);
        expect(metrics.text, selector + ': text size').toBeGreaterThanOrEqual(12 * scale);
      }
      await page.locator('.amaana-companion-dock button').click();
      const kicker = page.locator('.amaana-companion-kicker');
      const note = page.locator('.amaana-companion-view .amaana-companion-note').first();
      const reading = page.locator('.amaana-daily-ayah blockquote');
      for (const [label, minimum] of [[kicker, 12], [note, 12], [reading, 20]]) {
        await expect(label).toBeVisible();
        await settleStyles(page);
        const metrics = await label.evaluate(node => ({
          root: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
          text: Number.parseFloat(getComputedStyle(node).fontSize),
        }));
        expect(metrics.root).toBeGreaterThanOrEqual(16 * scale);
        expect(metrics.text).toBeGreaterThanOrEqual(minimum * scale);
      }
      await page.getByRole('tab', { name: 'Salah & Hijri' }).click();
      const location = page.locator('.amaana-companion-location span');
      const hijriNote = page.locator('.amaana-hijri small');
      for (const label of [location, hijriNote]) {
        await expect(label).toBeVisible();
        await settleStyles(page);
        const metrics = await label.evaluate(node => ({
          root: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
          text: Number.parseFloat(getComputedStyle(node).fontSize),
        }));
        expect(metrics.root).toBeGreaterThanOrEqual(16 * scale);
        expect(metrics.text).toBeGreaterThanOrEqual(12 * scale);
      }
      await expect(page.locator('.amaana-salah-times>div')).toHaveCount(6);
      await expect(page.locator('.amaana-next-salah strong')).toBeVisible();
      const wrapping = await page.locator('.amaana-next-salah strong, .amaana-salah-times>div').evaluateAll(nodes =>
        nodes.map(node => ({
          wrap: getComputedStyle(node).flexWrap,
          overflow: node.scrollWidth > node.clientWidth + 1,
        })),
      );
      expect(wrapping).toHaveLength(7);
      for (const row of wrapping) {
        expect(row.wrap).toBe('wrap');
        expect(row.overflow).toBe(false);
      }
      await page.getByRole('button', { name: 'Close companion', exact: true }).click();
    }
  });
}

for (const width of [320, 390, 1440]) {
  for (const scale of [100, 200]) {
    test(`not-found heading keeps readable line spacing at ${width}px and ${scale}% text`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
      await page.addInitScript(percent => {
        const apply = () => {
          const style = document.createElement('style');
          style.textContent = `html:root { font-size: ${percent}% !important; }`;
          document.head.appendChild(style);
        };
        if (document.head) apply();
        else document.addEventListener('DOMContentLoaded', apply, { once: true });
      }, scale);
      const response = await page.goto('/typography-acceptance-missing-page', { waitUntil: 'domcontentloaded' });
      expect(response?.status()).toBe(404);
      const heading = page.getByRole('heading', { level: 1, name: "We Couldn't Find That Page" });
      await expect(heading).toBeVisible();
      await expect.poll(() => heading.evaluate(node => {
        const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
        const style = getComputedStyle(node);
        return { root, ratio: Number.parseFloat(style.lineHeight) / Number.parseFloat(style.fontSize) };
      })).toMatchObject({ root: 16 * scale / 100 });
      const metrics = await heading.evaluate(node => {
        const style = getComputedStyle(node);
        return { font: Number.parseFloat(style.fontSize), line: Number.parseFloat(style.lineHeight) };
      });
      expect(metrics.line).toBeGreaterThanOrEqual(metrics.font * 1.14);
    });
  }
}

for (const scale of [100, 200]) {
  test(`donation route labels meet the readable minimum at ${scale}% text`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
    await page.addInitScript(percent => {
      const apply = () => {
        const style = document.createElement('style');
        style.textContent = `html:root { font-size: ${percent}% !important; }`;
        document.head.appendChild(style);
      };
      if (document.head) apply();
      else document.addEventListener('DOMContentLoaded', apply, { once: true });
    }, scale);
    const response = await page.goto('/donate', { waitUntil: 'domcontentloaded' });
    await waitForPublicOverview(page, '/donate');
    expect(response?.ok()).toBeTruthy();
    const labels = page.getByRole('group', { name: 'Donation routes' }).locator('article > span');
    await expect(labels).toHaveCount(2);
    await expect.poll(() => labels.evaluateAll(nodes => ({
      root: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      minimum: Math.min(...nodes.map(node => Number.parseFloat(getComputedStyle(node).fontSize))),
    }))).toEqual({ root: 16 * scale / 100, minimum: 12 * scale / 100 });
  });
}

for (const scale of [100, 200]) {
  test(`impact index badges remain readable on light and media tiles at ${scale}% text`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
    await page.addInitScript(percent => {
      const apply = () => {
        const style = document.createElement('style');
        style.textContent = `html:root { font-size: ${percent}% !important; }`;
        document.head.appendChild(style);
      };
      if (document.head) apply();
      else document.addEventListener('DOMContentLoaded', apply, { once: true });
    }, scale);
    const response = await page.goto('/browser-acceptance/impact-typography', { waitUntil: 'domcontentloaded' });
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByRole('heading', { name: 'Impact typography acceptance' })).toBeVisible();
    const badges = page.locator('[data-typography-impact-fixture] .v2-impact-tile-index');
    await expect(badges).toHaveCount(2);
    await expect.poll(() => badges.evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      return { root: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        font: Number.parseFloat(style.fontSize), opacity: style.opacity,
        color: style.color, background: style.backgroundColor };
    }))).toEqual(Array.from({ length: 2 }, () => ({
      root: 16 * scale / 100, font: 12 * scale / 100, opacity: '1',
      color: 'rgb(18, 34, 57)', background: 'rgb(255, 253, 248)',
    })));
  });
}

 
// AF-R025 residual: the home carousel and original-recognition headline are
// independent of the shared SectionHeading selector and must be tested directly.
for (const width of [320, 390]) {
  for (const { route, selector } of [
    { route: '/browser-acceptance/home-hero', selector: '.v3-home-banner-slide--story .page-hero__title' },
    { route: '/recognition', selector: 'main [class*="document"] > strong' },
  ]) {
    test(`independent multiline display leading on ${route} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
      expect(response?.ok(), route).toBeTruthy();
      const heading = page.locator(selector).first();
      await expect(heading).toBeVisible();
      const metrics = await heading.evaluate(node => {
        const style = getComputedStyle(node);
        const bounds = node.getBoundingClientRect();
        const lineHeight = parseFloat(style.lineHeight);
        return {
          text: node.textContent?.trim(),
          ratio: lineHeight / parseFloat(style.fontSize),
          lines: bounds.height / lineHeight,
          left: bounds.left,
          right: bounds.right,
        };
      });
      expect(metrics.text?.length, route).toBeGreaterThan(18);
      expect(metrics.ratio, route).toBeGreaterThanOrEqual(1.12);
      expect(metrics.lines, route).toBeGreaterThanOrEqual(1.45);
      expect(metrics.left, route).toBeGreaterThanOrEqual(-1);
      expect(metrics.right, route).toBeLessThanOrEqual(width + 1);
    });
  }
}

/*
 * AF-R025: the conditional programme infographic is absent if the reviewed
 * highlight image has not been published. Exercise its actual checked-in CSS
 * with deterministic synthetic markup instead of manufacturing media records.
 * This is a CSS rendering regression, not a live programme publication test.
 */
const programmeCampaignCss = readFileSync(
  process.env.AMAANA_APP_WORKSPACE
    ? join(process.env.AMAANA_APP_WORKSPACE, 'src/app/our-work/[slug]/campaign.css')
    : new URL('../src/app/our-work/[slug]/campaign.css', import.meta.url),
  'utf8',
);

for (const width of [320, 390]) {
  test(`conditional programme data heading wraps with accessible leading at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setContent(
      '<section class="campaign-data-visual"><div class="v2-shell">' +
      '<div style="width:min(280px,calc(100vw - 40px))">' +
      '<h2>Reviewed programme information for participating families and communities</h2>' +
      '</div></div></section>',
    );
    await page.addStyleTag({ content: programmeCampaignCss });
    const result = await page.locator('.campaign-data-visual h2').evaluate(node => {
      const style = getComputedStyle(node);
      const fontSize = parseFloat(style.fontSize);
      const lineHeight = parseFloat(style.lineHeight);
      const bounds = node.getBoundingClientRect();
      return { fontSize, leading: lineHeight / fontSize, lines: bounds.height / lineHeight };
    });
    expect(result.fontSize).toBeGreaterThan(20);
    expect(result.leading).toBeGreaterThanOrEqual(1.12);
    expect(result.leading).toBeLessThanOrEqual(1.24);
    expect(result.lines).toBeGreaterThanOrEqual(1.45);
  });
}

/*
 * AF-R025: these two real public h2 titles are not SectionHeading instances.
 * Validate the computed text boxes at mobile widths, without synthetic copy.
 */
for (const width of [320, 390]) {
  test(`education sponsorship headings wrap with readable leading at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
    const response = await page.goto('/get-involved/sponsor-education', { waitUntil: 'domcontentloaded' });
    expect(response?.ok()).toBeTruthy();
    for (const selector of ['.taleem-school h2', '.taleem-closing h2']) {
      const heading = page.locator(selector);
      await expect(heading).toBeVisible();
      const box = await heading.evaluate(node => {
        const styles = getComputedStyle(node);
        const height = parseFloat(styles.lineHeight);
        const rect = node.getBoundingClientRect();
        return {
          ratio: height / parseFloat(styles.fontSize),
          lines: rect.height / height,
          left: rect.left,
          right: rect.right,
        };
      });
      expect(box.ratio, selector).toBeGreaterThanOrEqual(1.12);
      expect(box.ratio, selector).toBeLessThanOrEqual(1.24);
      expect(box.lines, selector).toBeGreaterThanOrEqual(1.45);
      expect(box.left, selector).toBeGreaterThanOrEqual(-1);
      expect(box.right, selector).toBeLessThanOrEqual(width + 1);
    }
  });
}

// AF-R025: the >1400px canonical override must not compress real public editorial headings.
for (const width of [1440, 1920]) {
  test(`canonical About headings retain readable desktop leading at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/analytics/page-view', route => route.fulfill({ status: 204, body: '' }));
    const response = await page.goto('/about', { waitUntil: 'domcontentloaded' });
    expect(response?.ok()).toBe(true);
    const heading = page.locator('.canonical-article .canonical-block h2').first();
    await expect(heading).toBeVisible();
    const metric = await heading.evaluate(node => {
      const style = getComputedStyle(node);
      const height = parseFloat(style.lineHeight);
      const size = parseFloat(style.fontSize);
      const rect = node.getBoundingClientRect();
      return { ratio: height / size, left: rect.left, right: rect.right };
    });
    expect(metric.ratio).toBeGreaterThanOrEqual(1.12);
    expect(metric.ratio).toBeLessThanOrEqual(1.24);
    expect(metric.left).toBeGreaterThanOrEqual(-1);
    expect(metric.right).toBeLessThanOrEqual(width + 1);
  });
}
