import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

async function openProfile(page, profile) {
  const response = await page.goto(`/browser-acceptance/admin?profile=${profile}`, { waitUntil: 'domcontentloaded' });
  expect(response?.ok()).toBeTruthy();
  await expect(page.getByRole('heading', { name: 'Synthetic operations console' })).toBeVisible();
  await expect(page.getByText('Synthetic acceptance session — no shared records')).toBeVisible();
  return page.getByRole('navigation', { name: 'Admin navigation' });
}

async function expectLinks(navigation, visible, hidden) {
  for (const name of visible) await expect(navigation.getByRole('link', { name })).toBeVisible();
  for (const name of hidden) await expect(navigation.getByRole('link', { name })).toHaveCount(0);
}

function adminBrand(page) {
  return page.locator('.admin-sidebar > a.brand');
}

test.describe('admin operational simulation without shared records', () => {
  test('keyboard bypass skips the admin sidebar and focuses task content', async ({ page }) => {
    await openProfile(page, 'case');
    const bypass = page.getByRole('link', { name: 'Skip to admin content', exact: true });
    await adminBrand(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(bypass).toBeFocused();
    await expect(bypass).toBeVisible();
    await page.keyboard.press('Enter');
    const content = page.locator('#admin-content');
    await expect(content).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Synthetic task control', exact: true })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Synthetic operations console' })).toBeVisible();
  });

  test('admin sign-in surface preserves secure credential semantics', async ({ page }) => {
    const response = await page.goto('/admin/login', { waitUntil: 'domcontentloaded' });
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByRole('heading', { name: 'Admin sign in' })).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveAttribute('autocomplete', 'username');
    await expect(page.getByLabel('Password')).toHaveAttribute('autocomplete', 'current-password');
    await expect(page.getByLabel('Email')).toHaveAttribute('required', '');
    await expect(page.getByLabel('Password')).toHaveAttribute('required', '');
    await expect(page.getByLabel('Email')).toHaveAttribute('maxlength', '254');
    await expect(page.getByLabel('Password')).toHaveAttribute('maxlength', '256');
    await expect(page.getByRole('button', { name: 'Sign in securely' })).toBeVisible();
  });

  test('case reviewer sees case and retention operations but no editorial or finance areas', async ({ page }) => {
    const navigation = await openProfile(page, 'case');
    await expectLinks(navigation,
      ['Assistance queue', 'Retention review', 'Taleem learners'],
      ['Appeals', 'Media review', 'Donations', 'Funds ledger', 'Notification delivery']);
    await expect(adminBrand(page)).toHaveAttribute('href', '/admin');
    await expect(page.getByText('Fail-closed landing:')).toBeVisible();
    await expect(page.locator('code')).toHaveText('/admin');
  });

  test('editorial reviewer sees appeal and media review only', async ({ page }) => {
    const navigation = await openProfile(page, 'editorial');
    await expectLinks(navigation,
      ['Appeals', 'Media review'],
      ['Assistance queue', 'Retention review', 'Taleem learners', 'Donations', 'Funds ledger', 'Notification delivery']);
    await expect(adminBrand(page)).toHaveAttribute('href', '/admin/appeals');
    await expect(page.locator('code')).toHaveText('/admin/appeals');
  });

  test('finance reviewer is isolated to donation review', async ({ page }) => {
    const navigation = await openProfile(page, 'finance');
    await expectLinks(navigation,
      ['Donations', 'Funds ledger'],
      ['Assistance queue', 'Appeals', 'Media review', 'Retention review', 'Taleem learners', 'Notification delivery']);
    await expect(adminBrand(page)).toHaveAttribute('href', '/admin/donations');
    await expect(page.locator('code')).toHaveText('/admin/donations');
  });

  test('unrecognized permissions fail closed to forbidden with no operational links', async ({ page }) => {
    const navigation = await openProfile(page, 'none');
    await expect(navigation.getByRole('link')).toHaveCount(0);
    await expect(adminBrand(page)).toHaveAttribute('href', '/admin/forbidden');
    await expect(page.locator('code')).toHaveText('/admin/forbidden');
  });

  test('full administrator keeps canonical operations order and serious accessibility clean', async ({ page }) => {
    const navigation = await openProfile(page, 'full');
    await expect(navigation.getByRole('link')).toHaveText([
      'Assistance queue',
      'Appeals',
      'Media review',
      'Team',
      'Home carousel',
      'Retention review',
      'Taleem learners',
      'Donations',
      'Funds ledger',
      'Notification delivery',
    ]);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(results.violations.filter(item => ['serious', 'critical'].includes(item.impact ?? ''))).toEqual([]);
  });
});

for (const width of [320, 390]) {
  test(`mobile admin navigation reveals task content and retains keyboard access at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openProfile(page, 'full');
    await page.waitForLoadState('load');
    const toggle = page.getByRole('button', { name: /^Admin sections/ });
    const navigation = page.locator('nav[aria-label="Admin navigation"]');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute('aria-controls', await navigation.getAttribute('id'));
    await expect(navigation).toBeHidden();
    await expect(navigation.locator('a')).toHaveCount(10);
    await expect(page.getByRole('heading', { name: 'Synthetic operations console' })).toBeInViewport({ ratio: 0.5 });
    expect((await toggle.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(navigation).toBeVisible();
    await expect(navigation.getByRole('link')).toHaveText([
      'Assistance queue', 'Appeals', 'Media review', 'Team', 'Home carousel',
      'Retention review', 'Taleem learners', 'Donations', 'Funds ledger', 'Notification delivery',
    ]);
    await page.keyboard.press('Tab');
    await expect(navigation.getByRole('link', { name: 'Assistance queue' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(navigation).toBeHidden();
    await expect(toggle).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  });
}

test('desktop navigation remains visible and keeps an owned link focused on mobile resize', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const navigation = await openProfile(page, 'case');
  await page.waitForLoadState('load');
  const toggle = page.locator('.admin-nav-toggle');
  await expect(navigation).toBeVisible();
  await expect(toggle).toBeHidden();
  const link = navigation.getByRole('link', { name: 'Assistance queue' });
  await link.focus();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(link).toBeVisible();
  await expect(link).toBeFocused();
  await expect(toggle).toBeVisible();
});

test.describe('admin navigation without client scripting', () => {
  test.use({ javaScriptEnabled: false });
  test('keeps permitted destinations available on narrow screens', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const navigation = await openProfile(page, 'finance');
    await expect(page.locator('.admin-nav-toggle')).toBeHidden();
    await expect(navigation).toBeVisible();
    await expectLinks(navigation, ['Donations', 'Funds ledger'], ['Assistance queue', 'Appeals', 'Media review']);
  });
});

for (const [label, query] of [
  ['missing', ''],
  ['empty', '?profile='],
  ['unknown', '?profile=unknown'],
  ['prototype', '?profile=__proto__'],
  ['constructor', '?profile=constructor'],
  ['inherited method', '?profile=toString'],
  ['duplicate', '?profile=finance&profile=full'],
]) {
  test(`synthetic admin fixture restricts ${label} profile selectors`, async ({ page }) => {
    const response = await page.goto(`/browser-acceptance/admin${query}`, { waitUntil: 'domcontentloaded' });
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByRole('heading', { name: 'Synthetic operations console' })).toBeVisible();
    await expect(page.getByText('No operational permissions', { exact: false })).toBeVisible();
    await expect(page.locator('nav[aria-label="Admin navigation"] a')).toHaveCount(0);
    await expect(adminBrand(page)).toHaveAttribute('href', '/admin/forbidden');
    await expect(page.locator('code')).toHaveText('/admin/forbidden');
  });
}
