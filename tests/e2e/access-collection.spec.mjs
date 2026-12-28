import { test, expect } from '@playwright/test';
import { fixturePoems } from './fixture.mjs';

test.describe('native navigation', () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 640 } });
  test('read, page and search at 320px with JavaScript disabled', async ({ page }) => {
    await page.goto('/?lang=ro');
    await expect(page.locator('.collection-verses')).toBeVisible();
    const next = page.locator('#collection > .collection-pagination a[rel="next"]');
    await expect(next).toBeVisible();
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/page=2/);
    const input = page.locator('.collection-search input[type="search"]');
    await expect(input).toBeVisible();
    await input.fill('labirintul');
    await input.press('Enter');
    await expect(page).toHaveURL(/q=labirintul/);
    await expect(page.locator('#selected-poem-title')).toHaveText(fixturePoems[0].title);
    await page.locator('#selected-poem-title a').click();
    await expect(page.locator('.content-back')).toHaveAttribute('href', /q=labirintul/);
    await page.locator('.content-back').click();
    await expect(input).toHaveValue('labirintul');
  });
});
test('read a filtered result and return to it by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?lang=ro&q=labirintul');
  const action = page.locator('.read-result');
  await expect(action).toBeVisible();
  await action.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#selected-poem')).toBeFocused();
  const verses = page.locator('.collection-verses');
  await expect
    .poll(() => verses.evaluate(e => e.getBoundingClientRect().top + 3 * parseFloat(getComputedStyle(e).lineHeight)))
    .toBeLessThan(844);
  await page.goBack();
  await expect(page.locator('.collection-titles a').first()).toBeVisible();
});
