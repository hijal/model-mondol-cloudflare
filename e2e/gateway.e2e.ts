import { expect, test } from '@playwright/test';

test('health endpoint responds', async ({ request }) => {
	const res = await request.get('/healthz');
	expect(res.ok()).toBeTruthy();
	expect((await res.json()).status).toBe('ok');
});

test('dashboard is reachable and shows navigation', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('link', { name: 'Providers' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});

test('v1 endpoints reject requests without a gateway key', async ({ request }) => {
	const res = await request.get('/v1/models');
	expect(res.status()).toBe(401);
	expect((await res.json()).error.type).toBe('authentication_error');
});

test('a created virtual key can list models', async ({ page, request }) => {
	await page.goto('/keys');
	await page.getByRole('button', { name: 'New key' }).click();
	await page.getByPlaceholder('my-agent').fill('e2e-key');
	await page.getByRole('button', { name: 'Create', exact: true }).click();

	const field = page.locator('input[readonly]');
	await expect(field).toBeVisible();
	const key = await field.inputValue();
	expect(key).toMatch(/^gw-sk-/);

	const res = await request.get('/v1/models', { headers: { Authorization: `Bearer ${key}` } });
	expect(res.ok()).toBeTruthy();
	const body = await res.json();
	expect(body.object).toBe('list');
	expect(Array.isArray(body.data)).toBe(true);
});
