import { test, expect } from '@playwright/test';

test('Scan2Print frontend should load successfully', async ({ page }) => {

    // Open Scan2Print application
    const response = await page.goto('http://localhost:4200/');

    // Check server response
    expect(response).not.toBeNull();

    // Check HTTP status
    expect(response!.status()).toBeLessThan(400);

    // Check application URL
    await expect(page).toHaveURL(/localhost:4200/);

    // Check login page is visible - use placeholder text since labels don't have proper 'for' attributes
    await expect(page.locator('input[placeholder="Enter your email address"]')).toBeVisible();

    // Check password field is visible
    await expect(page.locator('input[placeholder="Enter your password"]')).toBeVisible();

});