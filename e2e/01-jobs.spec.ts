import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  fillNewJob,
  inspect,
  more,
  open,
  settled,
  signedInContext,
  text,
  texts,
  watchErrors,
} from './support/app';
import { sql, value } from './support/db';
import { env, inDays, today } from './support/env';
import { bigSketch, noise, notAPicture, smallSwatch } from './support/pictures';

// Her jobs (docs/capture.md, docs/calendar-first.md): her week, then three jobs with their clients, steps, garments,
// pictures and measurements, status moves and history. Everything is typed into the screens, as she would.

test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;
let errors: ReturnType<typeof watchErrors>;
const ids: Record<string, string> = {};
const orderOfUrl = () => /\/orders\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
const has = async (words: string) => (await text(page)).includes(words);
const pic = (name: string) =>
  page.locator('.photo').filter({ has: page.locator('.photo__name', { hasText: new RegExp(`^${name}$`) }) });
const stepTitles = () => texts(page.locator('li.item .item__title'));
/** Her stored pictures, as storage records them. */
const stored = () =>
  sql<{ name: string; size: number; mimetype: string }>(
    `select o.name, (o.metadata->>'size')::int as size, o.metadata->>'mimetype' as mimetype
     from storage.objects o join auth.users u on o.name like u.id::text || '/%'
     where o.bucket_id = 'order-files' and u.email = $1 order by o.created_at`,
    [env.email],
  );

test.beforeAll(async ({ browser }) => {
  ctx = await signedInContext(browser);
  page = await ctx.newPage();
  errors = watchErrors(page);
});
test.afterAll(async () => ctx.close());

// ---------------------------------------------------------------- her week
test('settings are her account, people, notifications and data; Today starts empty', async () => {
  await page.goto('/settings');
  // Kept to her account and the workspace (decision 0093): no working week, days off or time zone.
  await expect(page.locator('main h2')).toHaveText(['Account', 'Notifications', 'People', 'Your data']);
  await expect(page.locator('main')).toContainText(`Signed in as ${env.email}`);
  await page.getByLabel('Your name').fill('Dagmawit T.');
  await page.getByRole('button', { name: 'Save the name' }).click();
  await page.getByText('Name saved.').waitFor();
  await page.getByLabel('Your name').fill('Dagmawit');
  await page.getByRole('button', { name: 'Save the name' }).click();
  await expect
    .poll(() =>
      value(`select name from public.profile p join auth.users u on u.id = p.owner_id where u.email = $1`, [
        env.email,
      ]),
    )
    .toBe('Dagmawit');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await inspect(page, 'settings');
  await page.goto('/');
  await expect(page.locator('main')).toContainText('Nothing on today.');
  await inspect(page, 'today, empty');
});

// ---------------------------------------------------------------- order 1: a bridal gown, new client
test('the orders list starts empty and says what to do', async () => {
  await page.goto('/orders');
  expect(await has('No orders yet')).toBe(true);
});

test('a refused form keeps what she typed, her steps too, and says what is missing', async () => {
  await fillNewJob(page, {
    client: { name: 'Selam Bekele', phone: '0911 22 33 44' },
    title: 'Bridal gown',
    brief: 'Ivory lace, long sleeves, boat neckline',
    due: '',
    steps: [{ title: 'Appointment', day: inDays(4), from: '14:00' }],
  });
  await page.getByRole('button', { name: 'Save the order' }).click();
  await expect(page.locator('#due-on-error')).toHaveText('Choose a day.');
  // A refusal takes her to the field to fix (decision 0100).
  await expect(page.getByLabel('Delivery day')).toBeFocused();
  await expect(page.getByRole('combobox', { name: 'Client name' })).toHaveValue('Selam Bekele');
  await expect(page.getByLabel('Her phone (optional)')).toHaveValue('0911 22 33 44');
  await expect(page.getByLabel('Design brief (optional)')).toHaveValue(/^Ivory/);
  await expect(page.locator('.step-row')).toHaveCount(1);
  await expect(page.locator('.step-row').getByLabel('Day', { exact: true })).toHaveValue(inDays(4));
  await inspect(page, 'new order refused');
});

test('she takes order 1, a bridal gown, building its steps with a tap each and giving each its day', async () => {
  await page.getByLabel('Delivery day').fill(inDays(60));
  await expect(page.getByText('That is 60 days left.')).toBeVisible();
  // The delivery has its own day and time; it is not offered again as a step.
  await expect(
    page.getByRole('group', { name: 'Your usual steps' }).getByRole('button', { name: '+ Delivery' }),
  ).toHaveCount(0);
  for (const step of [
    { title: 'Sketch', day: inDays(7) },
    { title: 'Buy fabric', day: inDays(10) },
    { title: 'Cutting', day: inDays(14) },
    { title: 'Sewing', day: inDays(16) },
    { title: 'Fitting', day: inDays(32), from: '10:30' },
    { title: 'Lace work' },
  ])
    await fillNewJob(page, { due: inDays(60), steps: [step] });
  // Each step asks only its day and a time.
  const row = page.locator('.step-row').first();
  await expect(row.getByLabel('Last day (optional)')).toHaveCount(0);
  await expect(row.getByLabel('To (optional)')).toHaveCount(0);
  // A step added by mistake is taken out.
  await fillNewJob(page, { due: inDays(60), steps: [{ title: 'Fix' }] });
  await page.getByRole('button', { name: 'Remove step 8, Fix' }).click();
  await expect(page.locator('.step-row')).toHaveCount(7);
  await page.locator('#due-at').fill('15:00');
  await open(page.locator('main'), 'Design brief, notes and order number');
  await page.getByLabel('Notes (optional)').fill('Pays in two parts. Mother collects.');
  await page.getByRole('button', { name: 'Save the order' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  ids.o1 = orderOfUrl();
  // The work is the title: who it is for and what it is.
  await expect(page.locator('h1')).toHaveText('Bridal gown');
  await expect(page.locator('.order-head')).toContainText('#1');
  expect(await stepTitles()).toEqual([
    'Appointment',
    'Sketch',
    'Buy fabric',
    'Cutting',
    'Sewing',
    'Fitting',
    'Lace work',
    'Delivery',
  ]);
  // Each on the day she gave it; nothing is guessed.
  const days = await sql<{
    title: string;
    on_day: string | null;
    until_day: string | null;
    starts_at: string | null;
  }>(
    `select title, on_day::text, until_day::text, starts_at::text from public.task where order_id = $1 order by sort`,
    [ids.o1],
  );
  expect(days.find((d) => d.title === 'Appointment')).toMatchObject({
    on_day: inDays(4),
    starts_at: '14:00:00',
  });
  expect(days.find((d) => d.title === 'Sewing')).toMatchObject({ on_day: inDays(16), until_day: null });
  expect(days.find((d) => d.title === 'Lace work')).toMatchObject({ on_day: null });
  // The delivery time made the Delivery step, on the delivery day at that time.
  expect(days.find((d) => d.title === 'Delivery')).toMatchObject({
    on_day: inDays(60),
    starts_at: '15:00:00',
  });
  await inspect(page, 'order steps');
});

test('from any page of an order, the way back to Orders is at the top', async () => {
  for (const path of ['', '/brief', '/measurements', '/history']) {
    await page.goto(`/orders/${ids.o1}${path}`);
    const back = page.locator('main .back-link');
    await expect(back).toHaveText('Orders');
    await expect(back).toBeVisible();
    // Above the title, and big enough for a finger.
    const [link, title] = [await back.boundingBox(), await page.locator('h1').boundingBox()];
    expect(link!.y).toBeLessThan(title!.y);
    expect(link!.height).toBeGreaterThanOrEqual(44);
  }
  await page.locator('main .back-link').click();
  await page.waitForURL(`${env.baseURL}/orders`);
});

// ---------------------------------------------------------------- order 1: the brief
const goBrief = () => page.goto(`/orders/${ids.o1}/brief`);
/** The pictures of one kind: its heading, its pictures and its own button to add one. */
const group = (heading: string) => page.getByRole('group', { name: heading });
/** Opens the add form of a kind of picture ("Add a sketch") and returns it. */
const adding = (heading: string, button: string) => open(group(heading), button);

test('brief: the tab and the page say the same, and a second piece goes on the same order', async () => {
  await page.goto(`/orders/${ids.o1}`);
  await page
    .getByRole('navigation', { name: 'This order' })
    .getByRole('link', { name: 'Brief', exact: true })
    .click();
  await page.waitForURL(/\/brief$/);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['What is made', 'Pictures']);
  await expect(page.getByText('Garment', { exact: true })).toHaveCount(0);
  const add = await open(page.locator('main'), 'Add another piece');
  await add.getByLabel('Item name').fill('Bridesmaid dress');
  await add.getByLabel('Design brief (optional)').fill('Sage green chiffon, knee length');
  await add.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('heading', { name: 'Bridesmaid dress' }).waitFor();
  await expect(page.locator('h1')).toContainText('Bridal gown');
});

test('brief: editing what is made keeps the edit', async () => {
  const card = page.locator('article', { hasText: 'Bridal gown' }).first();
  await card.getByText('Edit').click();
  await card.getByLabel('Design brief').fill('Ivory lace, long sleeves, boat neckline, 2 m train');
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await card.locator('.notice--success').waitFor();
  await page.reload();
  expect(await has('2 m train')).toBe(true);
});

test('brief: every kind of picture has its own button to add one', async () => {
  for (const [heading, button] of [
    ['Sketches', 'Add a sketch'],
    ['Inspiration from the client', 'Add an inspiration picture'],
    ['Fabric', 'Add a fabric photo'],
    ['Fittings', 'Add a fitting photo'],
    ['Other photos', 'Add a photo'],
  ] as const)
    await expect(group(heading).locator('summary', { hasText: button })).toBeVisible();
});

test('brief: a large phone photo of a sketch is shrunk before it is sent', async () => {
  const sketch = await bigSketch(page);
  const form = await adding('Sketches', 'Add a sketch');
  await form.getByLabel('Picture').setInputFiles(sketch);
  await form.getByLabel('Caption (optional)').fill('First sketch, with the lace panel');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await group('Sketches').locator('.photo', { hasText: 'Sketch 1' }).waitFor();
  const files = await stored();
  expect(files).toHaveLength(1);
  expect(files[0]!.mimetype).toBe('image/jpeg');
  expect(files[0]!.size, `sent ${files[0]!.size} of ${sketch.buffer.length} bytes`).toBeLessThan(
    sketch.buffer.length / 3,
  );
  const dims = await pic('Sketch 1')
    .locator('img')
    .evaluate((img: HTMLImageElement) => img.decode().then(() => [img.naturalWidth, img.naturalHeight]));
  expect(Math.max(...dims), `dimensions ${dims}`).toBeLessThanOrEqual(1600);
  expect(Math.max(...dims), `dimensions ${dims}`).toBeGreaterThan(1200);
  expect(dims[1]! > dims[0]!, `orientation lost: ${dims}`).toBe(true);
});

test('brief: a small swatch, added under Fabric, is sent as it is', async () => {
  const swatch = await smallSwatch(page);
  const form = await adding('Fabric', 'Add a fabric photo');
  await form.getByLabel('Picture').setInputFiles(swatch);
  await form.getByLabel('Caption (optional)').fill('Lace from the market');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await group('Fabric').locator('.photo', { hasText: 'Fabric 1' }).waitFor();
  const png = (await stored()).find((f) => f.mimetype === 'image/png');
  expect(png?.size).toBe(swatch.buffer.length);
});

test('brief: a fitting photo goes under Fittings', async () => {
  const form = await adding('Fittings', 'Add a fitting photo');
  await form.getByLabel('Picture').setInputFiles(await smallSwatch(page));
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await group('Fittings').locator('.photo', { hasText: 'Fitting photo 1' }).waitFor();
});

test('brief: a second sketch is kept next to the first', async () => {
  const form = await adding('Sketches', 'Add a sketch');
  await form.getByLabel('Picture').setInputFiles(await smallSwatch(page));
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await pic('Sketch 2').waitFor();
  await expect(group('Sketches').locator('.photo__name')).toHaveText(['Sketch 1', 'Sketch 2']);
});

test('brief: a file that is not a picture is refused in plain words, and the form keeps the rest', async () => {
  const form = await adding('Sketches', 'Add a sketch');
  await form.getByLabel('Picture').setInputFiles(notAPicture);
  await form.getByLabel('Caption (optional)').fill('Should survive');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('#picture-sketch-file-error')).toHaveText(/JPEG|PNG|WebP|picture/i);
  await expect(form.getByLabel('Caption (optional)')).toHaveValue('Should survive');
});

test('brief: no file chosen is refused', async () => {
  const form = await adding('Sketches', 'Add a sketch');
  await form.getByLabel('Picture').setInputFiles([]);
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('#picture-sketch-file-error')).toHaveText(/.{6,}/);
});

test('brief: a picture over 5 MB is made small enough instead of refused', async () => {
  const big = await noise(page);
  expect(big.buffer.length).toBeGreaterThan(5 * 1024 * 1024);
  const form = await adding('Sketches', 'Add a sketch');
  await form.getByLabel('Picture').setInputFiles(big);
  await form.getByLabel('Caption (optional)').fill('Noise');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await pic('Sketch 3').waitFor({ timeout: 30_000 });
});

test('brief: a picture opens through the app’s own address, by a link that lasts a minute', async () => {
  const href = await pic('Sketch 1').locator('.photo__img').getAttribute('href');
  expect(href).toMatch(/^\/files\/[0-9a-f-]{36}$/);
  const redirect = await ctx.request.get(href!, { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  const signed = new URL(redirect.headers().location!);
  const token = signed.searchParams.get('token')!;
  const claims = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as {
    exp: number;
    iat?: number;
  };
  expect(claims.exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(60);
  const picture = await ctx.request.get(href!);
  expect(picture.status()).toBe(200);
  expect(picture.headers()['content-type']).toBe('image/jpeg');
  // Someone else's, or an invented id, is simply not found.
  expect(
    (await ctx.request.get('/files/00000000-0000-4000-8000-000000000000', { maxRedirects: 0 })).status(),
  ).toBe(404);
  expect((await ctx.request.get('/files/not-an-id', { maxRedirects: 0 })).status()).toBe(404);
});

test('brief: editing a caption, and removing a picture removes the stored file too', async () => {
  const card = pic('Sketch 3');
  await card.getByText('Edit').click();
  await card.getByLabel('Caption').fill('Noise, renamed');
  await card.getByRole('button', { name: 'Save caption' }).click();
  await card.locator('.notice--success').waitFor();
  const before = (await stored()).length;
  await card.getByRole('button', { name: 'Remove picture' }).click();
  await card.getByRole('button', { name: 'Yes, remove' }).click();
  await pic('Sketch 3').waitFor({ state: 'detached' });
  await expect.poll(async () => (await stored()).length).toBe(before - 1);
});

test('brief: on a phone, no sideways scroll and no accessibility violations', async () => {
  await goBrief();
  await inspect(page, 'order brief (phone)');
});

// ---------------------------------------------------------------- measurements
const goMeasurements = () => page.goto(`/orders/${ids.o1}/measurements`);

test('measurements: nothing recorded yet says so and offers to record', async () => {
  await goMeasurements();
  const t = await text(page);
  expect(t).toContain('No measurements have been recorded for this client yet.');
  expect(t).toContain('Nothing has been measured for Selam Bekele yet.');
  await inspect(page, 'order measurements empty');
});

test('measurements: the form asks for her list, in her order, with today and her unit', async () => {
  await page.getByRole('link', { name: 'Record measurements' }).click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}\/measurements\/new\?order=/);
  ids.client1 = /clients\/([0-9a-f-]{36})/.exec(page.url())![1]!;
  const labels = await texts(page.locator('.measure-grid label'));
  expect(labels).toHaveLength(13);
  expect(labels[0]).toMatch(/^Bust/);
  expect(labels[12]).toMatch(/^Height/);
  await expect(page.getByLabel('Measured on')).toHaveValue(today());
  // Her unit, said once above them; each box says it too (decision 0102).
  await expect(page.locator('.measure-set legend')).toHaveText('Measurements (cm)');
  await expect(page.locator('#m-bust')).toHaveAttribute('placeholder', 'cm');
  await inspect(page, 'record measurements');
});

test('measurements: a bad number is refused at its field and the others are kept', async () => {
  await page.locator('#m-bust').fill('92.5');
  await page.locator('#m-waist').fill('abc');
  await page.locator('#m-hip').fill('98');
  await page.getByRole('button', { name: 'Save measurements' }).click();
  await page.locator('#m-waist-error').waitFor();
  await expect(page.locator('#m-bust')).toHaveValue('92.5');
  await expect(page.locator('#m-hip')).toHaveValue('98');
  await expect(page.locator('#m-waist')).toHaveAttribute('aria-invalid', 'true');
});

test('measurements: nothing at all is refused', async () => {
  for (const id of ['#m-bust', '#m-waist', '#m-hip']) await page.locator(id).fill('');
  await page.getByRole('button', { name: 'Save measurements' }).click();
  await expect(page.locator('.notice--error').first()).toHaveText(/.{11,}/);
  await settled(page);
});

test('measurements: saving from an order returns to it, every garment made to version 1', async () => {
  await page.locator('#m-bust').fill('92.5');
  await page.locator('#m-shoulder_to_bust').fill('78');
  await page.locator('#m-waist').fill('70');
  await page.locator('#m-hip').fill('98');
  await page.locator('#m-coat_length').fill('150');
  await page.getByLabel('Extra').fill('Measured standing, in her wedding shoes');
  await page.getByRole('button', { name: 'Save measurements' }).click();
  await page.waitForURL(`${env.baseURL}/orders/${ids.o1}/measurements`);
  expect((await text(page)).match(/Made to measurements version 1, taken/g)).toHaveLength(2);
  await expect(page.getByRole('button', { name: 'Use this version' })).toHaveCount(0);
  await inspect(page, 'order measurements v1');
});

test('measurements: a new version from the client page is prefilled from the last one', async () => {
  await page.goto(`/clients/${ids.client1}`);
  expect(await has('Version 1')).toBe(true);
  await inspect(page, 'client page');
  await page
    .getByRole('link', { name: /Record new measurements|Record measurements/ })
    .first()
    .click();
  await page.waitForURL(/measurements\/new/);
  await expect(page.locator('#m-bust')).toHaveValue('92.5');
  await expect(page.locator('#m-hip')).toHaveValue('98');
  await expect(page.locator('#m-sleeve')).toHaveValue('');
  await page.locator('#m-waist').fill('68');
  await page.locator('#m-hip').fill('99.5');
  await page.locator('#m-sleeve').fill('58');
  await page.getByRole('button', { name: 'Save measurements' }).click();
  await page.waitForURL(`${env.baseURL}/clients/${ids.client1}`);
  expect(await has('Version 2')).toBe(true);
});

test('measurements: the order says what changed and moves no garment by itself', async () => {
  await goMeasurements();
  const t = await text(page);
  expect(t.match(/Made to measurements version 1/g)).toHaveLength(2);
  expect(t).toContain('A newer version, 2');
  expect(t).toContain('Waist: 70 cm → 68 cm (-2 cm)');
  expect(t).toContain('Hip: 98 cm → 99.5 cm (+1.5 cm)');
  expect(t).toContain('Sleeve: now 58 cm');
  await inspect(page, 'order measurements outdated');
});

test('measurements: she moves one garment to the new version and the other stays', async () => {
  const gown = page.locator('article', { hasText: 'Bridal gown' });
  await gown.getByRole('button', { name: 'Use this version' }).click();
  await gown.getByText('Made to measurements version 2').waitFor();
  const dress = page.locator('article', { hasText: 'Bridesmaid dress' });
  await expect(dress).toContainText('version 1');
  await expect(dress.getByRole('button', { name: 'Use this version' })).toHaveCount(1);
});

test('measurements: inches stay inches; numbers are never converted into another unit', async () => {
  // Her unit is centimetres; one measured in inches before is kept in inches.
  const unit = (u: 'in' | 'cm') =>
    sql(
      `update public.profile set measurement_unit = $1 where owner_id = (select id from auth.users where email = $2)`,
      [u, env.email],
    );
  await unit('in');
  await page.goto(`/clients/${ids.client1}/measurements/new`);
  await expect(page.locator('.measure-set legend')).toHaveText('Measurements (in)');
  await page.locator('#m-bust').fill('36.5');
  await page.getByRole('button', { name: 'Save measurements' }).click();
  await page.waitForURL(`${env.baseURL}/clients/${ids.client1}`);
  expect(await text(page)).toMatch(/Version 3 · taken [^·]+ · in/);
  await page.locator('summary', { hasText: 'Version 3' }).click();
  expect(await text(page)).toMatch(/Bust\s*36\.5 in/);
  // Back in centimetres, the form starts empty: inches are not turned into centimetres.
  await unit('cm');
  await page.goto(`/clients/${ids.client1}/measurements/new`);
  await expect(page.locator('#m-bust')).toHaveValue('');
});

test('order 2: an evening dress for another new client, with a few steps', async () => {
  await fillNewJob(page, {
    client: { name: 'Hanna Tesfaye' },
    title: 'Evening dress',
    brief: 'Wine red satin, open back, floor length',
    due: inDays(16),
    steps: [
      { title: 'Buy fabric', day: inDays(1) },
      { title: 'Fitting', day: inDays(8), from: '15:00' },
    ],
  });
  await page.getByRole('button', { name: 'Save the order' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  ids.o2 = orderOfUrl();
  await expect(page.locator('h1')).toHaveText('Evening dress');
  // Its Delivery comes with it, on its day (decision 0096).
  expect(await stepTitles()).toEqual(['Buy fabric', 'Fitting', 'Delivery']);
});

test('order 2: garments of a new client have no measurements, and she is told', async () => {
  await page.goto(`/orders/${ids.o2}/measurements`);
  expect(await has('No measurements have been recorded for this client yet.')).toBe(true);
});

test('order 3: a client added on her own, then a fix started from the client page', async () => {
  await page.goto('/clients/new');
  await page.getByLabel('Name', { exact: true }).fill('Yonas Alemu');
  await page.getByLabel('Phone (optional)').fill('+251 911 000 111');
  // Her measurements on the same screen (decision 0102).
  const asked = page.locator('.measure-grid label');
  await expect(asked.first()).toBeVisible();
  for (const name of ['Trouser waist', 'Height'])
    await expect(asked.filter({ hasText: name })).toHaveCount(1);
  await page.getByLabel('Extra').fill('Wears his suits loose');
  // Words in Extra go with a measurement: refused alone, and nobody is added.
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#m-extra-error')).toHaveText('Add a measurement with it, or write it in Notes.');
  await expect(page.getByLabel('Extra')).toBeFocused();
  await settled(page);
  await page.getByLabel('Trouser waist').fill('86');
  await page.getByLabel('Height').fill('181');
  await page.getByLabel('Notes (optional)').fill('Prefers a call after 5pm');
  await inspect(page, 'new client');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
  ids.client3 = page.url().split('/').pop()!;
  expect(await text(page)).toMatch(/Version 1 · taken/);
  expect(await value(`select count(*)::text from public.client where name = 'Yonas Alemu'`)).toBe('1');
  await inspect(page, 'client page (no orders)');
  await page.getByRole('link', { name: 'New order for Yonas Alemu' }).click();
  await page.waitForURL(/orders\/new\?client=/);
  // Opened from her page, she is already chosen.
  await expect(page.locator('input[name="client"]')).toHaveValue(ids.client3);
  await expect(page.locator('.picked')).toContainText('Yonas Alemu');
  await fillNewJob(page, {
    title: 'Suit alteration',
    brief: 'Take in the waist 3 cm, shorten trousers',
    due: inDays(2),
    steps: [{ title: 'Fix', day: today() }],
  });
  await page.getByRole('button', { name: 'Save the order' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  ids.o3 = orderOfUrl();
  await expect(page.locator('h1')).toHaveText('Suit alteration');
  expect(await stepTitles()).toEqual(['Fix', 'Delivery']);
});

test('order 3: a taken order number is refused at its field', async () => {
  await fillNewJob(page, { client: 'Yonas Alemu', title: 'Trousers hem', due: inDays(1) });
  await open(page.locator('main'), 'Design brief, notes and order number');
  await page.getByLabel('Order number').fill('1');
  await page.getByRole('button', { name: 'Save the order' }).click();
  await expect(page.locator('.error').first()).toHaveText(/already/i);
  await expect(page.getByLabel('Item name (optional)')).toHaveValue('Trousers hem');
});

test('order 3: put on hold with no reason, it is on hold; with one, the reason is shown', async () => {
  await page.goto(`/orders/${ids.o3}`);
  // No reason: it is paused all the same (decision 0099). Pausing is in the order's ⋯ sheet (decision 0105).
  await open(await more(page), 'Put on hold');
  await page.getByRole('button', { name: 'Put on hold' }).click();
  await page.locator('.chip', { hasText: 'On hold' }).first().waitFor();
  await expect(page.locator('.order-head__state')).toHaveText('On hold');
  await page.keyboard.press('Escape');
  // Resuming is the main move, the big button.
  await page.getByRole('button', { name: 'Resume the order' }).click();
  await page.locator('summary', { hasText: 'Mark as finished' }).waitFor();
  // With a reason, it is said.
  await open(await more(page), 'Put on hold');
  await page.getByLabel('Why is it on hold? (optional)').fill('Client abroad until December');
  await page.getByRole('button', { name: 'Put on hold' }).click();
  await page.locator('.chip', { hasText: 'On hold' }).first().waitFor();
  await expect(page.locator('.order-head__state')).toHaveText('On hold Client abroad until December');
  await page.keyboard.press('Escape');
});

test('order 3: resumed, then finished on a day she chooses', async () => {
  await page.getByRole('button', { name: 'Resume the order' }).click();
  // The move forward is the one big button under the order's name; the others are in its ⋯ sheet (decision 0105).
  await expect(page.locator('.status-actions > *')).toHaveCount(1);
  await expect(page.locator('.status-actions > *')).toHaveClass(/disclosure--main/);
  await page.locator('summary', { hasText: 'Mark as finished' }).click();
  await expect(page.getByLabel('Finished on')).toHaveValue(today());
  await page.getByRole('button', { name: 'Mark as finished' }).click();
  await page.locator('.chip', { hasText: 'Finished' }).first().waitFor();
  await expect(page.locator('.order-head__state')).toHaveText(/^Finished On \w{3} \d{1,2} \w{3}\.$/);
  await inspect(page, 'finished order');
});

test('order 3: a finished order is a record: nothing on it can be edited', async () => {
  await page.goto(`/orders/${ids.o3}`);
  await expect(page.getByRole('button', { name: /^Mark .* as done$/ })).toHaveCount(0);
  await expect(page.getByText('Add a step')).toHaveCount(0);
  await expect(page.getByRole('form', { name: 'Add steps' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await open(await more(page), 'Change the notes');
  await expect(page.getByRole('button', { name: 'Save notes' })).toHaveCount(1);
  await page.goto(`/orders/${ids.o3}/brief`);
  await expect(page.getByText('Add another piece')).toHaveCount(0);
  await expect(page.locator('article').getByText('Edit')).toHaveCount(0);
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  await page.goto(`/orders/${ids.o3}/measurements`);
  await expect(page.getByRole('button', { name: 'Use this version' })).toHaveCount(0);
});

test('order 3: reopened, cancelled with a reason, reopened as a draft and deleted', async () => {
  await page.goto(`/orders/${ids.o3}`);
  await (await more(page)).getByRole('button', { name: 'Reopen the order' }).click();
  await page.locator('summary', { hasText: 'Mark as finished' }).waitFor();
  await page.keyboard.press('Escape');
  await open(await more(page), 'Cancel the order');
  await page.getByLabel('Why? (optional)').fill('Client found another tailor');
  await page.getByRole('button', { name: 'Cancel the order' }).click();
  await page.locator('.chip', { hasText: 'Cancelled' }).first().waitFor();
  await expect(page.locator('.order-head__state')).toHaveText('Cancelled Client found another tailor');
  await page.getByRole('dialog').getByRole('button', { name: 'Reopen as draft' }).click();
  await page.locator('.chip', { hasText: 'Draft' }).first().waitFor();
  expect(await has('Not on your calendar yet.')).toBe(true);
  await page.getByRole('dialog').getByRole('button', { name: 'Delete this order' }).click();
  await page.getByRole('button', { name: 'Yes, delete' }).click();
  await page.waitForURL(`${env.baseURL}/orders`);
  expect(await has('Suit alteration')).toBe(false);
  // The deleted job's page says it is not there. (Its status may be 200: the loading screen lets the page start
  // before the job is looked up, so a not-found comes in the page, not the status; decision 0077.)
  errors.allow(/status of 404/);
  await page.goto(`/orders/${ids.o3}`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  errors.allow(null);
});

test('an order made by mistake is deleted at once, whatever its state', async () => {
  await fillNewJob(page, { client: 'Yonas Alemu', title: 'Typed by mistake', due: inDays(3) });
  await page.getByRole('button', { name: 'Save the order' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  await (await more(page)).getByRole('button', { name: 'Delete this order' }).click();
  await page.getByRole('button', { name: 'Yes, delete' }).click();
  await page.waitForURL(`${env.baseURL}/orders`);
  expect(await has('Typed by mistake')).toBe(false);
});

test('order 3 again: the same client, a second fix, kept this time', async () => {
  await page.goto(`/orders/new?client=${ids.client3}`);
  await fillNewJob(page, {
    title: 'Suit alteration',
    due: inDays(2),
    steps: [{ title: 'Fix', day: today() }],
  });
  await page.getByRole('button', { name: 'Save the order' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  ids.o3 = orderOfUrl();
  // Deleted jobs promised nothing, so the next number is the one after the last kept.
  await expect(page.locator('.order-head')).toContainText('#3');
});

// ---------------------------------------------------------------- history, lists, clients
test('history: order 1 tells its story in her words', async () => {
  await page.goto(`/orders/${ids.o1}/history`);
  const t = await text(page);
  for (const words of ['Order #1 created', 'Bridesmaid dress', 'Sketch', 'version 2'])
    expect(t).toContain(words);
  await inspect(page, 'history');
});

test('orders list: soonest first, two tabs, steps shown', async () => {
  await page.goto('/orders');
  const titles = await texts(page.locator('.row-link__title'));
  // Who it is for, then what it is and its number, under its day (decision 0105).
  expect(titles).toEqual(['Yonas Alemu', 'Hanna Tesfaye', 'Selam Bekele']);
  const t = await text(page);
  expect(t).toContain('Bridal gown · #1');
  expect(t).toContain('Suit alteration · #3');
  expect(t).toContain('Next: Fix, ');
  expect(t).toContain('Active (3)');
  await inspect(page, 'orders list');
  // Two tabs (decision 0090): what is in progress, and History.
  expect(t).toContain('History (0)');
  await page.goto('/orders?tab=history');
  expect(await has('No finished orders yet.')).toBe(true);
  await page.goto('/orders?tab=nonsense');
  expect(await has('Active (3)')).toBe(true);
});

test('clients: found by typing, never all listed at once (decision 0109)', async () => {
  await page.goto('/clients');
  // Until she types: the clients she is working for now, and every client one tap further.
  await expect(page.getByRole('heading', { name: 'With open orders' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'All clients' })).toHaveCount(0);
  const find = page.getByLabel('Find a client');
  // One letter is not enough; two are.
  await find.fill('s');
  await expect(page.getByRole('region', { name: 'Clients found' })).toHaveCount(0);
  await find.fill('se');
  const found = page.getByRole('region', { name: 'Clients found' });
  await expect(found.locator('.row-link__title')).toHaveText(['Selam Bekele']);
  // By her phone, however it is written.
  await find.fill('0911 22');
  await expect(found.locator('.row-link__title')).toHaveText(['Selam Bekele']);
  await find.fill('Rahel');
  await expect(found).toContainText('No client called “Rahel”.');
  await inspect(page, 'clients, searching');
  await find.fill('');
  await page.getByRole('button', { name: /^Show all \d+ clients$/ }).click();
  await expect(page.getByRole('heading', { name: 'All clients' })).toBeVisible();
});

test('a new order: a name typed and left is the new client; her own name is asked about (decision 0110)', async () => {
  await page.goto('/orders/new');
  const name = page.getByRole('combobox', { name: 'Client name' });
  // Her clients that match show as she types; she picks none and moves on to the item.
  await name.fill('Selam');
  await expect(page.getByRole('option', { name: /^Selam Bekele/ })).toBeVisible();
  await page.getByLabel('Item name (optional)').fill('Kemis');
  await expect(page.locator('.picker__status')).toHaveText('New client She will be added to your clients.');
  await expect(page.locator('input[name="client"]')).toHaveValue('new');
  await expect(page.locator('input[name="client-name"]')).toHaveValue('Selam');
  // Exactly one of her clients' names is not made new by itself.
  await name.fill('selam  bekele');
  await page.getByLabel('Item name (optional)').click();
  const twin = page.getByRole('group', { name: 'Same name as a client' });
  await expect(twin).toContainText('You already have a client called Selam Bekele');
  await expect(page.locator('input[name="client"]')).toHaveValue('');
  await inspect(page, 'new order, same name as a client');
  await page.getByLabel('Delivery day').fill(inDays(30));
  await page.getByRole('button', { name: 'Save the order' }).click();
  await expect(page.locator('#client-error')).toHaveText(
    'You already have a client with this name. Tap “It’s her” or “Someone else”.',
  );
  // Nothing she typed is lost by the refusal.
  await expect(name).toHaveValue('selam  bekele');
  await expect(page.getByLabel('Item name (optional)')).toHaveValue('Kemis');
  await twin.getByRole('button', { name: 'Someone else' }).click();
  await expect(page.locator('input[name="client"]')).toHaveValue('new');
  await name.fill('selam bekele');
  await page
    .getByRole('group', { name: 'Same name as a client' })
    .getByRole('button', { name: 'It’s her' })
    .click();
  await expect(page.locator('.picked__name')).toHaveText('Selam Bekele');
  await expect(page.locator('input[name="client"]')).toHaveValue(/[0-9a-f-]{36}/);
});

test('clients: one added twice is merged into one, her orders kept (decision 0111)', async () => {
  // Added again by mistake, with an order of her own.
  await page.goto('/clients/new');
  await page.getByLabel('Name', { exact: true }).fill('Selam Bekele');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
  const duplicate = page.url().split('/').at(-1)!;
  await page.getByRole('link', { name: 'New order for Selam Bekele' }).click();
  // On the order form, with her already chosen, before filling it.
  await page.waitForURL(`**/orders/new?client=${duplicate}`);
  await expect(page.locator('.picked__name')).toHaveText('Selam Bekele');
  await fillNewJob(page, { title: 'Shawl', due: inDays(40) });
  await page.getByRole('button', { name: 'Save the order' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  const moved = orderOfUrl();

  // Clients says so.
  await page.goto('/clients');
  const twins = page.getByRole('region', { name: 'Added twice?' });
  await expect(twins.getByRole('link')).toHaveText(['Selam Bekele2 clients with this name · Merge']);

  // From her page: More, Merge, find the other by typing, keep the first one.
  await page.goto(`/clients/${duplicate}`);
  await (await more(page)).getByRole('link', { name: 'Merge with another client' }).click();
  await page.waitForURL(`**/clients/${duplicate}/merge`);
  await page.getByLabel('The other client').fill('Selam');
  await page
    .getByRole('list', { name: 'Clients found' })
    .getByRole('button', { name: /^Selam Bekele/ })
    .click();
  // As many orders each: the one added first is offered to keep.
  const keep = page.getByRole('radio', { name: /^Selam Bekele\s*0911 22 33 44/ });
  await expect(keep).toBeChecked();
  await inspect(page, 'merge clients');
  await page.getByRole('button', { name: 'Merge into Selam Bekele' }).click();
  await page.getByRole('button', { name: 'Yes, merge' }).click();
  await page.waitForURL(`**/clients/${ids.client1}`);
  // Her orders are all hers now, the moved one too; the duplicate is gone.
  await expect(page.locator(`a[href="/orders/${moved}"]`)).toBeVisible();
  await page.goto(`/orders/${moved}`);
  await expect(page.locator('.order-head')).toContainText('Selam Bekele');
  // Deleted again, so the orders that follow have the numbers they expect.
  await (await more(page)).getByRole('button', { name: 'Delete this order' }).click();
  await page.getByRole('button', { name: 'Yes, delete' }).click();
  await page.waitForURL(`${env.baseURL}/orders`);
  await page.goto('/clients');
  await expect(page.getByRole('region', { name: 'Added twice?' })).toHaveCount(0);
  errors.allow(/status of 404/);
  await page.goto(`/clients/${duplicate}`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  errors.allow(null);
});

test('clients: a wrong name or phone is corrected on the same client, her orders with her (decision 0112)', async () => {
  await page.goto('/clients');
  const before = await page.getByLabel('Find a client').getAttribute('placeholder');
  await page.goto(`/clients/${ids.client1}`);
  const order = page.locator('a[href^="/orders/"]').first();
  const orderUrl = (await order.getAttribute('href'))!;

  await page.getByRole('link', { name: 'Edit Selam Bekele' }).click();
  await page.waitForURL(`**/clients/${ids.client1}/edit`);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Selam Bekele');
  await inspect(page, 'edit client');
  await page.getByLabel('Name', { exact: true }).fill('Selam Bekele Alemu');
  await page.getByLabel('Phone (optional)').fill('0911 99 88 77');
  await page.getByRole('button', { name: 'Save changes' }).click();
  // Back on the same client, corrected.
  await page.waitForURL(`**/clients/${ids.client1}`);
  await expect(page.locator('h1')).toHaveText('Selam Bekele Alemu');
  await expect(page.locator(`a[href="${orderUrl}"]`)).toBeVisible();
  await page.goto(orderUrl);
  await expect(page.locator('.order-head')).toContainText('Selam Bekele Alemu');
  // No client was added.
  await page.goto('/clients');
  await expect(page.getByLabel('Find a client')).toHaveAttribute('placeholder', before!);

  // Put back, for the tests that follow.
  await page.goto(`/clients/${ids.client1}/edit`);
  await page.getByLabel('Name', { exact: true }).fill('Selam Bekele');
  await page.getByLabel('Phone (optional)').fill('0911 22 33 44');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForURL(`**/clients/${ids.client1}`);
  await expect(page.locator('h1')).toHaveText('Selam Bekele');
});

test('clients: a client with orders cannot be deleted; one without can', async () => {
  await page.goto(`/clients/${ids.client1}`);
  const sheet = await more(page);
  await expect(sheet.getByRole('button', { name: 'Remove this client' })).toHaveCount(0);
  await expect(sheet).toContainText('kept as a record');
  await page.goto('/clients/new');
  await page.getByLabel('Name', { exact: true }).fill('Walk-in, no order');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
  await (await more(page)).getByRole('button', { name: 'Remove this client' }).click();
  await page.getByRole('button', { name: 'Yes, remove' }).click();
  await page.waitForURL(`${env.baseURL}/clients`);
  expect(await has('Walk-in, no order')).toBe(false);
  await inspect(page, 'clients list');
});

test('desktop, and a phone in dark mode: every order screen', async ({ browser }) => {
  const screens = [
    '/orders',
    `/orders/${ids.o1}`,
    `/orders/${ids.o1}/brief`,
    `/orders/${ids.o1}/measurements`,
    `/orders/${ids.o1}/history`,
    '/orders/new',
    `/clients/${ids.client1}`,
    '/settings',
  ];
  for (const look of ['desktop', 'phone-dark'] as const) {
    const c = await signedInContext(browser, look);
    const p = await c.newPage();
    const seen = watchErrors(p);
    for (const path of screens) {
      const r = await p.goto(path);
      expect(r?.status(), `${look} ${path}`).toBe(200);
      await inspect(p, `${look} ${path}`);
    }
    expect(seen.list).toEqual([]);
    await c.close();
  }
});

test('no browser errors along the way', async () => {
  expect(errors.list).toEqual([]);
});
