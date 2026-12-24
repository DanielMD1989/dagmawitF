// TEMPORARY (branch only): screenshots of the new order form for review. Not merged.
import { test } from '@playwright/test';
import { signedInContext } from './support/app';

const out = (n: string) => `${import.meta.dirname}/../test-results/look/${n}.png`;

test('look: the client name on a new order', async ({ browser }) => {
  const ctx = await signedInContext(browser, 'phone');
  const page = await ctx.newPage();
  await page.goto('/orders/new');
  await page.screenshot({ path: out('1-empty') });
  const name = page.getByRole('combobox', { name: 'Client name' });
  await name.fill('Sel');
  await page.screenshot({ path: out('2-typing') });
  await name.fill('Mahlet Girma');
  await page.getByLabel('Item name (optional)').click();
  await page.getByLabel('Her phone (optional)').fill('0912 34 56 78');
  await page.screenshot({ path: out('3-new-client') });
  await name.fill('Selam Bekele');
  await page.getByLabel('Item name (optional)').click();
  await page.screenshot({ path: out('4-same-name') });
  await page.getByRole('button', { name: 'It’s her' }).click();
  await page.screenshot({ path: out('5-picked') });
  await ctx.close();
});
