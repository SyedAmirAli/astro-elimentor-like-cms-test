/**
 * Headless test of the edit runtime's apply-page and apply-file messages, driven
 * through the protocol harness. Needs `npm run build` first, and Playwright from
 * a directory outside this project:
 *
 *   PLAYWRIGHT_DIR=/tmp/tools npm run test:edit
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
const dir = process.env.PLAYWRIGHT_DIR;
if (!dir) {
  console.error('Set PLAYWRIGHT_DIR to a directory where `npm install playwright` was run.');
  process.exit(2);
}
if (!existsSync(join(root, 'dist/_cms/harness.html'))) {
  console.error('Run `npm run build` first.');
  process.exit(2);
}
const { chromium } = createRequire(join(dir, 'package.json'))('playwright');

// The runtime only accepts allowed parents; localhost:8000 is one of them.
const BASE = 'http://localhost:8000';
const server = spawn('node', ['node_modules/astro/bin/astro.mjs', 'preview', '--ignore-lock', '--port', '8000', '--host', 'localhost'], { cwd: root, stdio: 'ignore' });
const stop = () => server.kill();
process.on('exit', stop);

let up = false;
for (let i = 0; i < 60 && !up; i++) {
  up = await fetch(`${BASE}/_cms/harness.html`).then((r) => r.ok, () => false);
  if (!up) await new Promise((r) => setTimeout(r, 500));
}
if (!up) throw new Error('astro preview did not start on :8000');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()));

let failures = 0;
const step = async (name, fn) => {
  try {
    await fn();
    console.log('ok   ', name);
  } catch (error) {
    failures++;
    console.log('FAIL ', name, `\n      ${error.message.split('\n').slice(0, 12).join('\n      ')}`);
  }
};

const frame = () => page.frames().find((f) => f !== page.mainFrame());
const pageMessage = async (message) => {
  await page.evaluate(() => (window.received.length = 0));
  await page.evaluate((m) => window.send(m), message);
  await page.waitForFunction(() => window.received.some((m) => m.type === 'cms:page'), null, { timeout: 5000 });
  return page.evaluate(() => window.received.filter((m) => m.type === 'cms:page').at(-1));
};
const open = async (url) => {
  await page.goto(`${BASE}/_cms/harness.html`);
  await page.locator('#url').fill(url);
  await page.locator('#url').press('Enter');
  await page.waitForFunction((u) => window.received.some((m) => m.type === 'cms:page' && m.url.endsWith(u)), url, { timeout: 8000 });
};

const home = read('content/pages/home.json');
const ids = () => frame().$$eval('main > [data-cms-section]', (els) => els.map((el) => el.dataset.cmsSection));

await step('apply-page: reorder, insert, remove and patch in one message', async () => {
  await open('/?cms-edit=1');
  const draft = structuredClone(home);
  const [hero, second] = draft.sections;
  const removed = draft.sections.at(-1);
  hero.props.title = 'Draft title';
  hero.style = { background: 'dark', paddingY: 'sm', align: 'center', hideOn: [] };
  hero.elements = { 'props.title': { style: { color: 'primary' }, attrs: { id: 'draft-title', 'data-x': '1' } } };
  const added = {
    id: 's_added1', type: 'faq', variant: 'default',
    props: { title: 'Added FAQ', items: [{ question: 'One?', answer: '<p>Yes</p>' }, { question: 'Two?', answer: '<p>No</p>' }, { question: 'Three?', answer: '<p>Maybe</p>' }] },
    style: { background: 'surface', paddingY: 'lg', align: 'left', hideOn: [] },
  };
  draft.sections = [second, added, hero, ...draft.sections.slice(2, -1)];

  const state = await pageMessage({ type: 'cms:apply-page', file: 'content/pages/home.json', page: draft });
  const expected = draft.sections.map((s) => s.id);
  assert.deepEqual(await ids(), expected);
  assert.deepEqual(state.sections.map((s) => s.id), expected);
  assert.ok(!(await ids()).includes(removed.id));

  const title = frame().locator(`[data-cms-section="${hero.id}"] [data-cms="props.title"]`);
  assert.equal(await title.textContent(), 'Draft title');
  assert.equal(await title.getAttribute('id'), 'draft-title');
  assert.match(await title.getAttribute('class'), /cms-color-primary/);
  assert.match(await frame().locator(`[data-cms-section="${hero.id}"]`).getAttribute('class'), /cms-bg-dark/);
  assert.equal(await frame().locator('[data-cms-section="s_added1"] [data-cms-item]').count(), 3);
  assert.equal(await frame().locator('[data-cms-section="s_added1"] [data-cms="props.items.2.question"]').textContent(), 'Three?');
});

await step('apply-page: applying the deployed page again restores it (undo)', async () => {
  await pageMessage({ type: 'cms:apply-page', file: 'content/pages/home.json', page: home });
  assert.deepEqual(await ids(), home.sections.map((s) => s.id));
  const hero = home.sections[0];
  const title = frame().locator(`[data-cms-section="${hero.id}"] [data-cms="props.title"]`);
  assert.equal(await title.textContent(), hero.props.title);
  assert.equal(await title.getAttribute('id'), null);
  assert.equal(await title.getAttribute('data-x'), null);
  assert.doesNotMatch((await title.getAttribute('class')) ?? '', /cms-color-/);
});

await step('apply-page: a variant change rebuilds the section; another file is ignored', async () => {
  const draft = structuredClone(home);
  draft.sections[0].variant = 'centered';
  await pageMessage({ type: 'cms:apply-page', file: 'content/pages/home.json', page: draft });
  const hero = frame().locator(`[data-cms-section="${draft.sections[0].id}"]`);
  assert.equal(await hero.getAttribute('data-cms-variant'), 'centered');
  await pageMessage({ type: 'cms:apply-page', file: 'content/pages/about.json', page: { title: 'x', sections: [] } });
  assert.equal((await ids()).length, home.sections.length);
});

await step('apply-file: globals text, link, list and element overrides', async () => {
  const header = read('content/globals/header.json');
  const draft = structuredClone(header);
  draft.links = [{ text: 'Applied', href: '/about' }];
  draft.cta = { text: 'Draft CTA', href: '/contact' };
  draft.elements = { cta: { attrs: { 'data-applied': 'yes' }, style: { weight: 'bold' } } };
  await pageMessage({ type: 'cms:apply-file', file: 'content/globals/header.json', data: draft });
  const links = frame().locator('header nav[aria-label="Main"] [data-cms-item]');
  assert.equal(await links.count(), 1);
  assert.equal(await links.first().textContent().then((t) => t.trim()), 'Applied');
  const cta = frame().locator('header nav[aria-label="Main"] [data-cms="cta"]');
  assert.equal((await cta.textContent()).trim(), 'Draft CTA');
  assert.equal(await cta.getAttribute('data-applied'), 'yes');
  assert.match(await cta.getAttribute('class'), /cms-weight-bold/);

  await pageMessage({ type: 'cms:apply-file', file: 'content/globals/header.json', data: header });
  assert.equal(await links.count(), header.links.length);
  assert.equal(await cta.getAttribute('data-applied'), null);
});

await step('apply-file: site.json leaves header.json bindings alone', async () => {
  const site = read('content/globals/site.json');
  const before = await frame().locator('header nav[aria-label="Main"]').textContent();
  await pageMessage({ type: 'cms:apply-file', file: 'content/globals/site.json', data: { ...site, name: 'Draft name' } });
  assert.equal(await frame().locator('footer [data-cms="name"]').textContent(), 'Draft name');
  assert.equal(await frame().locator('header nav[aria-label="Main"]').textContent(), before);
});

await step('apply-file: a code page data file', async () => {
  await open('/contact?cms-edit=1');
  const data = read('content/data/contact.json');
  await pageMessage({ type: 'cms:apply-file', file: 'content/data/contact.json', data: { ...data, title: 'Say hello', note: '' } });
  assert.equal(await frame().locator('main [data-cms="title"]').textContent(), 'Say hello');
  assert.equal(await frame().locator('main [data-cms="note"]').isHidden(), true);
});

await step('apply-page on the 404 page builds a page that is not deployed yet', async () => {
  await page.goto(`${BASE}/_cms/harness.html`);
  await page.locator('#url').fill('/404?cms-edit=1');
  await page.locator('#url').press('Enter');
  await page.waitForFunction(() => window.received.some((m) => m.type === 'cms:page' && m.seoFile === 'content/seo/404.json'));
  await pageMessage({ type: 'cms:apply-page', file: 'content/pages/new.json', page: { title: 'New', sections: [home.sections[0]] } });
  assert.deepEqual(await ids(), [home.sections[0].id]);
});

await step('harness buttons for apply-page and apply-file', async () => {
  await open('/about?cms-edit=1');
  await page.getByRole('button', { name: 'apply page' }).click();
  await frame().locator('[data-cms-section="s_apply1"]').waitFor();
  await page.getByRole('button', { name: 'apply file' }).click();
  await frame().locator('header nav[aria-label="Main"] [data-applied="yes"]').waitFor();
});

await step('shortcuts pressed in the page are forwarded', async () => {
  await page.evaluate(() => (window.received.length = 0));
  await frame().locator('main').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.received.some((m) => m.type === 'cms:key' && m.key === 'z' && m.ctrl));
});

await step('no console errors or warnings', async () => assert.deepEqual(errors.filter((e) => !/404/.test(e)), []));

await browser.close();
stop();
console.log(failures ? `\n${failures} failed` : '\nall edit-mode tests passed');
process.exit(failures ? 1 : 0);
