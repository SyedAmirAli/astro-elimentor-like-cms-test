/**
 * Proves that cms:check catches each rule: every folder in scripts/fixtures is
 * copied over a temporary copy of the project and must make the check fail with
 * the expected message. Also covers SEO precedence.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { mergeSeo } from '../src/cms/seo-merge.ts';
import { sanitizeRichText } from '../src/cms/sanitize.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtures = join(root, 'scripts/fixtures');
const checker = join(root, 'scripts/cms-check.mjs');
let failed = 0;

function run(dir) {
  try {
    return { code: 0, output: execFileSync(process.execPath, [checker, '--root', dir], { encoding: 'utf8', stdio: 'pipe' }) };
  } catch (error) {
    return { code: error.status, output: `${error.stdout}${error.stderr}` };
  }
}

function test(name, fn) {
  try {
    fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failed++;
    console.error(`FAIL  ${name}\n${error.message}`);
  }
}

function project(prepare) {
  const dir = mkdtempSync(join(tmpdir(), 'cms-check-'));
  try {
    for (const path of ['cms.config.json', 'content', 'src', 'public']) cpSync(join(root, path), join(dir, path), { recursive: true });
    prepare(dir);
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the unchanged project passes', () => {
  const result = project(() => {});
  assert.equal(result.code, 0, result.output);
});

for (const name of readdirSync(fixtures).sort()) {
  const meta = JSON.parse(readFileSync(join(fixtures, name, 'fixture.json'), 'utf8'));
  test(`fixture ${name}`, () => {
    const result = project((dir) => {
      const files = join(fixtures, name, 'files');
      if (meta.files !== false) cpSync(files, dir, { recursive: true });
      if (meta.bigFile) {
        mkdirSync(dirname(join(dir, meta.bigFile)), { recursive: true });
        writeFileSync(join(dir, meta.bigFile), Buffer.alloc(501 * 1024));
      }
    });
    assert.equal(result.code, 1, `expected cms:check to fail\n${result.output}`);
    for (const expected of meta.expect) assert.ok(result.output.includes(expected), `missing "${expected}" in:\n${result.output}`);
  });
}

const global = { siteName: 'My Site', titleTemplate: '%s · My Site', defaultImage: '/og.png', head: [] };
const seoOf = (page) => mergeSeo({ route: '/about', siteUrl: 'https://example.com', global, page, seoFile: 'content/seo/about.json' });
const text = (result) => JSON.stringify(result.entries);

test('SEO: automatic canonical, og and twitter', () => {
  const out = text(seoOf({ title: 'About', description: 'Hi' }));
  for (const part of ['https://example.com/about', 'About · My Site', 'og:url', 'twitter:title', 'https://example.com/og.png']) {
    assert.ok(out.includes(part), part);
  }
});

test('SEO: key-value canonical beats head[] and warns', () => {
  const result = seoOf({ canonical: 'https://example.com/kv', head: ['<link rel="canonical" href="https://example.com/raw">'] });
  assert.ok(text(result).includes('https://example.com/kv'));
  assert.ok(!text(result).includes('https://example.com/raw'));
  assert.match(result.warnings.join(), /link:canonical/);
});

test('SEO: head[] beats the automatic default without a warning', () => {
  const result = seoOf({ head: ['<link rel="canonical" href="https://example.com/raw">', '<meta property="og:title" content="Raw">'] });
  const generated = result.entries.filter((e) => e.kind === 'link' && e.attrs.rel === 'canonical');
  assert.equal(generated.length, 0);
  assert.ok(!result.entries.some((e) => e.kind === 'meta' && e.attrs.property === 'og:title'));
  assert.equal(result.warnings.length, 0);
});

test('SEO: schema is escaped and @context is only a warning', () => {
  const result = seoOf({ schema: { '@type': 'Thing', name: '</script><b>' } });
  const ld = result.entries.find((e) => e.kind === 'jsonld');
  assert.ok(!ld.json.includes('<'));
  assert.equal(JSON.parse(ld.json).name, '</script><b>');
  assert.match(result.warnings.join(), /@context/);
});

test('rich text sanitizer keeps only the allow-list', () => {
  assert.equal(
    sanitizeRichText('<p onclick="x()">a <b>b</b><script>bad()</script><img src=x onerror=y><a href="java&#115;cript:z">c</a>'),
    '<p>a <strong>b</strong><a>c</a></p>',
  );
  assert.equal(sanitizeRichText('<a href="/x" target="_blank">y</a> 1 < 2'), '<a href="/x" target="_blank" rel="noopener noreferrer">y</a> 1 &lt; 2');
});

test('workflows are valid YAML and list their secrets', () => {
  for (const file of ['.github/workflows/ci.yml', 'workflows/deploy-ssh.yml', 'workflows/deploy-ftp.yml']) {
    const source = readFileSync(join(root, file), 'utf8');
    const doc = parse(source);
    assert.ok(doc.on && doc.jobs, `${file}: needs "on" and "jobs"`);
    if (file.startsWith('workflows/')) {
      assert.match(source, /^# secret: [A-Z_]+ — .+$/m);
      const documented = new Set([...source.matchAll(/^# (secret|var): ([A-Z_]+) — /gm)].map((m) => `${m[1]}s.${m[2]}`));
      for (const [, kind, key] of source.matchAll(/\b(secrets|vars)\.([A-Z_]+)/g)) {
        assert.ok(documented.has(`${kind}.${key}`), `${file}: ${kind}.${key} is not documented in the header`);
      }
    }
  }
});

if (failed) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nall checks behave as expected');
