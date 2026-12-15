import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDate, pageEvidence, tutorialHistory } from '../lib/docs-page-evidence.mjs';

const page = { source: 'pages/a #1.md', kind: 'tutorial', quality: 'tested', sha256: 'a'.repeat(64) };
const build = { revision: 'c'.repeat(40), dateTime: '2026-12-15T08:01:00.000Z', dateLabel: '2026-12-15 08:01 UTC' };
const input = { page, build, snapshot: build.revision, repository: 'https://example.org/repo', tracked: true };
const record = { source: page.source, sha256: page.sha256, version: '0.7.1', date: '2026-12-14', result: 'pass' };

test('shared disclosure has a concise visible verdict, pinned source/history/blame and an honest empty log', () => {
  const html = pageEvidence(input);
  for (const route of ['blob', 'commits', 'blame']) assert.ok(html.includes(`/${route}/${build.revision}/pages/a%20%231.md`));
  assert.match(html, /Walkthrough unverified/);
  assert.match(html, /<details class="page-history-details"><summary>Page history and checks<\/summary>/);
  assert.match(html, /No recorded checks for this text/);
  assert.doesNotMatch(html, /<details[^>]*\bopen\b|Source updated|Docs checked|Verified/);
  assert.doesNotMatch(pageEvidence({ ...input, tracked: false }), /href=/);
  assert.equal(pageEvidence({ ...input, page: { kind: 'overview' } }), '');
});

test('only matching successful checks before the build and a clean snapshot count', () => {
  const checks = { Result: 'passed', Revision: build.revision, 'Checked (UTC)': '2026-12-15T07:58:00.000Z' };
  const checked = checkDate(checks, build);
  assert.equal(checked, '2026-12-15 07:58 UTC');
  for (const changes of [{ Result: 'failed' }, { Revision: 'old' }, { 'Checked (UTC)': 'tomorrow' },
    { 'Checked (UTC)': '2026-12-16T08:00:00.000Z' }])
    assert.equal(checkDate({ ...checks, ...changes }, build), undefined);
  const params = { ...input, checked, checkedAt: checks['Checked (UTC)'], page: { ...page, source: 'docs/reference/api.md', generated: true, updated: '2026-12-11' } };
  const html = pageEvidence(params);
  assert.match(html, /Source updated 2026-12-11/);
  assert.match(html, /Reference checked 2026-12-15 07:58 UTC/);
  assert.match(html, /datetime="2026-12-15T07:58:00.000Z"/);
  assert.match(html, /Built 2026-12-15 08:01 UTC/);
  assert.doesNotMatch(pageEvidence({ ...params, snapshot: undefined }), /Reference checked/);
});

test('legacy successes, failures and stale runs remain dated history without independent credit', () => {
  const runs = tutorialHistory([record, { ...record, date: '2026-12-13', result: 'fail' },
    { ...record, sha256: 'b'.repeat(64), date: '2026-12-12' }, record], [page]).get(page.source);
  assert.equal(runs.length, 3);
  const html = pageEvidence({ ...input, runs });
  assert.match(html, /Legacy walkthrough passed/);
  assert.match(html, /Legacy walkthrough failed/);
  assert.match(html, /historical failure recorded/);
  assert.match(html, /datetime="2026-12-14"/);
  assert.doesNotMatch(html, /datetime="2026-12-14T|Verified/);
  assert.ok(html.indexOf('datetime="2026-12-14"') < html.indexOf('datetime="2026-12-13"'));
  assert.match(html, /CLI 0.7.1; independence, revision and end-state proof not recorded/);
  assert.match(html, /historical \/ not bound/);
  for (const changes of [{ source: 'unknown.md' }, { sha256: '' }, { version: '<script>' }, { result: 'partial' }, { date: '2026-02-30' }])
    assert.throws(() => tutorialHistory([{ ...record, ...changes }], [page]), /Invalid tutorial/);
});

test('unknown metadata and hostile text never become markup or invented facts', () => {
  const runs = tutorialHistory([{ ...record, privateLog: '<script>private</script>' }], [page]).get(page.source);
  const html = pageEvidence({ ...input, runs, page: { ...page, source: 'pages/a<script>.md' } });
  assert.doesNotMatch(html, /<script>|privateLog|private<|Reviewed passed|Typechecked passed/);
  assert.match(html, /Explicit review and typecheck evidence not recorded/);
  assert.match(pageEvidence({ page: { kind: 'tutorial' }, build: {} }), /No recorded checks/);
});
