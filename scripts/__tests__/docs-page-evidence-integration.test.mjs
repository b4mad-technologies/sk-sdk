import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { collectSitePageEvidence } from '../lib/docs-page-evidence-inventory.mjs';
import { revisionSnapshot } from '../lib/docs-generated-evidence.mjs';
import { pageEvidence } from '../lib/docs-page-evidence.mjs';
import { pageEvidenceInventory } from '../../packages/spellkave-docs-theme/internal/page-evidence-inventory.mjs';
import { collectPageEvidence } from '../../packages/spellkave-docs-theme/internal/collect-page-evidence.mjs';
import { buildFixtureSite, fixtureSite, hash } from './fixtures/page-evidence-site.mjs';

const verdict = html => html.slice(0, html.indexOf('<details'));
const absent = /Explicit review not recorded|Independent walkthrough proof unverified|historical \/ not bound.*Review passed/;

test('real SDK startup bridge builds current, failed, stale, scoped, unknown and empty evidence from a separately committed source', () => {
  const f = fixtureSite();
  try {
    assert.equal(f.root, realpathSync(f.root));
    const render = f.bridge();
    const current = render('docs/current.md', { tracked: true });
    assert.match(verdict(current), />Verified <time datetime="2026-01-04T00:00:00.000Z"/);
    assert.doesNotMatch(current, absent);
    assert.match(current, /Review passed.*agent review/);
    assert.match(current, /Source edited outcome unknown/);
    assert.match(current, /Edit assistance: codex; not an explicit review or execution check/);
    assert.match(current, new RegExp('Page source revision ' + f.revision));
    assert.match(current, new RegExp('/blame/' + f.head));
    assert.doesNotMatch(current, /FIXTURE-PRIVATE-IDENTITY|private\/fixture|Assisted-by|Typechecked/);
    assert.match(render('docs/review.md'), /Review passed.*human review/);
    assert.match(verdict(render('docs/review.md')), /Walkthrough unverified/);
    assert.match(verdict(render('docs/failed.md')), /Walkthrough failed/);
    assert.match(render('docs/failed.md'), /end state failed/);
    for (const name of ['stale', 'empty', 'scoped', 'unknown', 'version', 'conflict']) assert.match(verdict(render(`docs/${name}.md`)), /Walkthrough unverified/, name);
    assert.match(render('docs/stale.md'), /Walkthrough passed.*historical \/ not bound/);
    assert.match(render('docs/scoped.md'), /selected steps/);
    assert.match(render('docs/version.md'), /Walkthrough passed.*historical \/ not bound/);
    assert.doesNotMatch(render('docs/version.md'), /private.fixture/);
    assert.match(render('docs/conflict.md'), /Explicit review not recorded/);
    // Unrelated commits must preserve source binding, not silently choose HEAD.
    f.write('unrelated.txt', 'Unrelated fixture change\n');
    f.commit('Change unrelated fixture file');
    assert.match(verdict(f.bridge()('docs/current.md')), />Verified/);

    const output = buildFixtureSite(f);
    assert.match(output, /build complete/);
    for (const name of f.names) {
      const html = readFileSync(join(f.root, `.vitepress/dist/docs/${name}.html`), 'utf8');
      const row = html.match(/<div class="page-history"[\s\S]*?<\/div>/)?.[0];
      assert.ok(row, name);
      assert.equal((html.match(/class="page-history"/g) ?? []).length, 1);
      assert.match(row, /<details class="page-history-details"><summary>/);
      assert.doesNotMatch(row, /<details[^>]*\bopen\b|FIXTURE-PRIVATE-IDENTITY|private\/fixture|private.fixture/);
      if (name === 'current') { assert.match(verdict(row), />Verified/); assert.doesNotMatch(row, absent); }
      else if (name === 'failed') assert.match(verdict(row), /Walkthrough failed/);
      else assert.match(verdict(row), /Walkthrough unverified/);
    }
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('real fixture build preserves evidence under a symlinked temporary directory with physical spaces', () => {
  const parent = mkdtempSync(join(tmpdir(), 'sdk-evidence-paths-'));
  try {
    const physical = join(parent, 'physical temp directory');
    const alias = join(parent, 'linked temp directory');
    mkdirSync(physical);
    symlinkSync(physical, alias, 'dir');
    const f = fixtureSite(alias);
    assert.equal(f.root, realpathSync(f.root));
    assert.equal(dirname(f.root), realpathSync(physical));
    assert.match(f.root, /physical temp directory/);
    // This build cannot inherit checkout-root Vue through node_modules. The
    // site's public SSR import must resolve from VitePress's dependency context.
    assert.equal(lstatSync(join(f.root, 'node_modules')).isSymbolicLink(), false);
    const fromSite = createRequire(join(f.root, 'package.json'));
    const fromVitepress = createRequire(fromSite.resolve('vitepress/package.json'));
    assert.equal(fromSite.resolve('vue/server-renderer'), fromVitepress.resolve('vue/server-renderer'));
    assert.match(buildFixtureSite(f), /build complete/);
    for (const [name, expected] of [['current', '>Verified'], ['failed', 'Walkthrough failed'],
      ['stale', 'Walkthrough unverified'], ['empty', 'Walkthrough unverified']]) {
      const html = readFileSync(join(f.root, `.vitepress/dist/docs/${name}.html`), 'utf8');
      const row = html.match(/<div class="page-history"[\s\S]*?<\/div>/)?.[0];
      assert.ok(row, name);
      assert.equal((html.match(/class="page-history"/g) ?? []).length, 1);
      assert.match(row, /<details class="page-history-details"><summary>/);
      assert.ok(verdict(row).includes(expected), name);
      assert.doesNotMatch(row, /<details[^>]*\bopen\b|FIXTURE-PRIVATE-IDENTITY|private\/fixture|private.fixture/);
      if (name === 'current') {
        assert.doesNotMatch(row, absent);
        assert.match(row, /Review passed.*agent review/);
        assert.match(row, /Edit assistance: codex/);
      } else if (name === 'failed') assert.match(row, /end state failed/);
      else if (name === 'stale') assert.match(row, /Walkthrough passed.*historical \/ not bound/);
    }
  } finally { rmSync(parent, { recursive: true, force: true }); }
});

test('batch collector performs seven Git calls independent of pages and matches the original path collector', () => {
  const f = fixtureSite();
  try {
    for (const pages of [f.pages().slice(0, 1), f.pages()]) {
      let calls = 0;
      const run = (root, args, input, output) => {
        calls++;
        const result = execFileSync('git', ['--no-replace-objects', '--literal-pathspecs', ...args], { cwd: root, input, stdio: ['pipe', output ?? 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
        return output === undefined ? result : true;
      };
      const reader = pageEvidenceInventory({ root: f.root, publicSources: pages.map(page => page.source), records: f.records }, run);
      assert.equal(calls, 7);
      for (const page of pages.filter(page => !page.source.includes('conflict'))) {
        const options = { root: f.root, source: page.source, publicSources: pages.map(page => page.source), versions: { sdk: '0.7.1' },
          revision: reader.sourceRevisions.get(page.source), records: f.records.filter(record => record.source === page.source) };
        assert.deepEqual(collectPageEvidence(options, reader), collectPageEvidence(options));
      }
      assert.equal(calls, 7, 'per-page reads must use memory only');
    }
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('dirty, version-changed, malformed, missing, untrusted and conflicting records fall back without borrowing proof', () => {
  const f = fixtureSite();
  try {
    f.write('docs/current.md', '# current\r\n');
    let html = f.bridge()('docs/current.md');
    assert.match(verdict(html), /Walkthrough unverified/);
    assert.match(html, /Review passed.*historical \/ not bound/);
    f.git('restore', 'docs/current.md');
    f.write('package.json', JSON.stringify({ type: 'module', version: '0.7.2' }));
    f.commit('Change fixture checkout version');
    assert.match(verdict(f.bridge()('docs/current.md')), /Walkthrough unverified/);
    f.write('package.json', JSON.stringify({ type: 'module', version: '0.7.1' }));
    f.commit('Restore fixture checkout version');
    const valid = f.records;
    for (const content of ['{}', '{', JSON.stringify([...valid, null]), JSON.stringify([...valid, f.record('current', 4, { source: 'docs/untrusted.md' })]),
      JSON.stringify([...valid, f.record('current', 4, { sha256: '0'.repeat(64) })]),
      JSON.stringify([...valid, f.record('current', 4, { kind: 'review', method: 'review', explicit: false })])]) {
      f.write('.vitepress/page-evidence.json', content);
      f.commit('Record unusable fixture input');
      assert.match(verdict(f.bridge()('docs/current.md')), /Walkthrough unverified/);
    }
    rmSync(join(f.root, '.vitepress/page-evidence.json'));
    assert.match(verdict(f.bridge()('docs/current.md')), /Walkthrough unverified/);
    symlinkSync(join(f.root, 'package.json'), join(f.root, '.vitepress/page-evidence.json'));
    assert.match(verdict(f.bridge()('docs/current.md')), /Walkthrough unverified/);
    const collected = collectSitePageEvidence({ root: f.root, pages: f.pages(), build: f.build, snapshot: revisionSnapshot(f.root) }, () => undefined);
    assert.ok([...collected.values()].every(item => item.status === 'unverified' && !item.history.length));
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('merge inheritance and deletion/reintroduction choose actual source edits rather than identical merge blobs', () => {
  const f = fixtureSite();
  try {
    f.git('checkout', '-b', 'side', f.revision);
    f.write('docs/current.md', '# Current from side branch\n');
    const side = f.commit('Edit source on fixture side branch');
    f.git('checkout', 'main');
    f.write('docs/empty.md', '# Independent main edit\n');
    f.commit('Edit independent fixture source');
    f.git('merge', '--no-ff', 'side', '-m', 'Merge fixture branch', '-m', 'Assisted-by: codex');
    const collect = () => {
      const source = 'docs/current.md';
      const reader = pageEvidenceInventory({ root: f.root, publicSources: [source] });
      const options = { root: f.root, source, publicSources: [source], versions: { sdk: '0.7.1' }, revision: reader.sourceRevisions.get(source) };
      const result = collectPageEvidence(options, reader);
      assert.deepEqual(result, collectPageEvidence(options));
      return result;
    };
    assert.equal(collect().target.revision, side);
    f.git('rm', 'docs/current.md');
    f.commit('Delete fixture source');
    f.write('docs/current.md', '# Current from side branch\n');
    const reintroduced = f.commit('Reintroduce fixture source');
    assert.equal(collect().target.revision, reintroduced);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('shallow boundaries and refused/truncated inventories withhold proof and do not invent edit dates', () => {
  const f = fixtureSite();
  const destination = join(f.root, 'shallow');
  try {
    f.git('clone', '--depth=1', pathToFileURL(f.root).href, destination);
    const source = 'docs/current.md';
    const reader = pageEvidenceInventory({ root: destination, publicSources: [source], records: f.records });
    assert.equal(reader.sourceRevisions.size, 0);
    const options = { root: destination, source, publicSources: [source], versions: { sdk: '0.7.1' }, records: f.records.filter(record => record.source === source) };
    const result = collectPageEvidence(options, reader);
    assert.deepEqual(result, collectPageEvidence(options));
    assert.equal(result.status, 'unverified');
    assert.equal(result.history.length, 0);
    assert.deepEqual(result.git, { availability: 'available', depth: 'shallow', scope: 'path' });
    for (const failAt of ['log', 'cat-file']) {
      const broken = pageEvidenceInventory({ root: f.root, publicSources: [source], records: f.records }, (root, args, input) => {
        if (args[0] === failAt) return Buffer.from('truncated');
        return execFileSync('git', args, { cwd: root, input });
      });
      const refused = collectPageEvidence({ ...options, root: f.root }, broken);
      assert.equal(refused.status, 'unverified');
      assert.equal(refused.history.length, 0);
      assert.equal(refused.git.availability, 'unavailable');
    }
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('a keep-ours merge cannot select discarded side text or stale a matching current source proof', () => {
  const f = fixtureSite();
  try {
    f.git('branch', 'side', f.revision);
    f.write('docs/current.md', '# Main text\n');
    const main = f.commit('Edit main fixture source');
    f.git('checkout', 'side');
    f.write('docs/current.md', '# Discarded side text\n');
    f.commit('Edit side fixture source');
    f.git('checkout', 'main');
    f.git('merge', '-s', 'ours', '--no-ff', 'side', '-m', 'Keep main fixture text', '-m', 'Assisted-by: codex');
    const records = [0, 1, 2].map(n => f.record('current', n, { revision: main, sha256: hash('# Main text\n') }));
    f.write('.vitepress/page-evidence.json', JSON.stringify(records));
    f.commit('Record matching main source proof');
    const source = 'docs/current.md';
    const reader = pageEvidenceInventory({ root: f.root, publicSources: [source], records });
    assert.equal(reader.sourceRevisions.get(source), main);
    const options = { root: f.root, source, publicSources: [source], versions: { sdk: '0.7.1' }, revision: main, records };
    assert.deepEqual(collectPageEvidence(options, reader), collectPageEvidence(options));
    assert.equal(collectPageEvidence(options, reader).status, 'verified');
    assert.match(verdict(f.bridge()(source)), />Verified/);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});

test('collected proof preserves exact generated comparison/offline receipts and explicit reviews without contradictory fallback facts', () => {
  const f = fixtureSite();
  try {
    const collected = collectSitePageEvidence({ root: f.root, pages: f.pages(), build: f.build, snapshot: revisionSnapshot(f.root) }).get('docs/current.md');
    const page = { ...f.pages()[0], generated: true, kind: 'reference' };
    const comparison = { date: '2026-01-31T00:00:00.000Z', revision: f.head, sha256: page.sha256 };
    const html = pageEvidence({ page, build: f.build, snapshot: f.head, collected, generated: {
      checkoutVersion: '0.7.1', revision: f.head, generator: 'scripts/generate.mjs', sources: ['src/api.ts'],
      api: '@fixture/api', apiVersion: '0.7.1', comparison, example: { calls: 26 },
    } });
    assert.match(verdict(html), />Verified <time datetime="2026-01-04T00:00:00.000Z"/);
    assert.match(html, /Drift comparison passed/);
    assert.match(html, /Executed examples passed.*selected steps/);
    assert.match(html, /26 offline author tool calls; live connection examples excluded/);
    assert.match(html, new RegExp('Source/generator checkout revision ' + f.head));
    assert.match(html, /release artifact unproven/);
    assert.doesNotMatch(html, /Example execution unverified|Output comparison unverified|Explicit review not recorded|Walkthrough unverified/);
  } finally { rmSync(f.root, { recursive: true, force: true }); }
});
