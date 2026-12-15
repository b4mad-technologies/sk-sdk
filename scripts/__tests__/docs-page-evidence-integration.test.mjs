import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { collectSitePageEvidence } from '../lib/docs-page-evidence-inventory.mjs';
import { revisionSnapshot } from '../lib/docs-generated-evidence.mjs';
import { pageEvidenceInventory } from '../../packages/spellkave-docs-theme/internal/page-evidence-inventory.mjs';
import { collectPageEvidence } from '../../packages/spellkave-docs-theme/internal/collect-page-evidence.mjs';
import { buildFixtureSite, fixtureSite } from './fixtures/page-evidence-site.mjs';

const verdict = html => html.slice(0, html.indexOf('<details'));
const absent = /Explicit review not recorded|Independent walkthrough proof unverified|historical \/ not bound.*Review passed/;

test('real SDK startup bridge builds current, failed, stale, scoped, unknown and empty evidence from a separately committed source', () => {
  const f = fixtureSite();
  try {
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

test('batch collector performs six Git calls independent of pages and matches the original path collector', () => {
  const f = fixtureSite();
  try {
    for (const pages of [f.pages().slice(0, 1), f.pages()]) {
      let calls = 0;
      const run = (root, args, input) => {
        calls++;
        return execFileSync('git', ['--no-replace-objects', '--literal-pathspecs', ...args], { cwd: root, input, maxBuffer: 64 * 1024 * 1024 });
      };
      const reader = pageEvidenceInventory({ root: f.root, publicSources: pages.map(page => page.source), records: f.records }, run);
      assert.equal(calls, 6);
      for (const page of pages.filter(page => !page.source.includes('conflict'))) {
        const options = { root: f.root, source: page.source, publicSources: pages.map(page => page.source), versions: { sdk: '0.7.1' },
          revision: reader.sourceRevisions.get(page.source), records: f.records.filter(record => record.source === page.source) };
        assert.deepEqual(collectPageEvidence(options, reader), collectPageEvidence(options));
      }
      assert.equal(calls, 6, 'per-page reads must use memory only');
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
    for (const content of ['{}', '{', JSON.stringify([...valid, f.record('current', 4, { sha256: '0'.repeat(64) })]),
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
