import { test, expect } from 'vitest';
import { evaluatePageEvidence } from '../internal/page-evidence.mjs';
import { renderPageHistory } from '../theme/page-history.mjs';

const target = { source: 'docs/tutorial.md', sha256: 'a'.repeat(64), revision: 'b'.repeat(40), versions: { cli: '1.2.3' } };
const run = sequence => ({ schemaVersion: 1, id: `run-${sequence}`, sequence, ...target, method: 'walkthrough', outcome: 'pass', scope: 'page', runId: `run-${sequence}`,
  date: `2026-12-${10 + sequence}T12:00:00.000Z`, walkthrough: { independent: true, contextId: `context-${sequence}`, text: 'pass', endState: 'pass', proofId: `proof-${sequence}` } });
const render = records => renderPageHistory({ evidence: evaluatePageEvidence(target, records), tutorial: true });

test('current complete independent proof verifies; a later failure replaces the visible verdict and remains in history after recovery', () => {
  const passes = [run(1), run(2), run(3)];
  expect(render(passes)).toContain('page-history-verdict">Verified');
  const failure = { ...run(4), outcome: 'fail' };
  const failed = render([...passes, failure]);
  expect(failed).toContain('page-history-verdict">Walkthrough failed <time datetime="2026-12-14T12:00:00.000Z"');
  const recovered = render([...passes, failure, run(5), run(6), run(7)]);
  expect(recovered).toContain('page-history-verdict">Verified');
  expect(recovered).toContain('<strong>Walkthrough failed</strong>');
});

test('builds, explicit reviews, examples and stale proof keep distinct scope/outcomes and never verify', () => {
  const records = ['build', 'review', 'example'].map((method, i) => {
    const item = { ...run(i + 1), method, scope: 'steps' };
    delete item.walkthrough;
    if (method === 'review') { delete item.runId; item.actor = 'agent'; }
    return item;
  });
  const html = render(records);
  for (const label of ['Build passed', 'Review passed', 'Executed examples passed', 'selected steps', 'agent review']) expect(html).toContain(label);
  expect(html).not.toContain('Verified');
  const stale = render([1, 2, 3].map(i => ({ ...run(i), sha256: 'c'.repeat(64) })));
  expect(stale).not.toContain('Verified');
  expect(stale).toContain('historical / not bound');
});

test('unknown dates stay omitted, newest events come first and disclosure is initially closed', () => {
  const undated = run(1); delete undated.date;
  const html = render([undated, run(2)]);
  expect(html).toContain('<details class="page-history-details"><summary>');
  expect(html).not.toMatch(/<details[^>]*\bopen\b/);
  expect(html.match(/<time /g)).toHaveLength(2); // verdict and dated event only
  expect(html.indexOf('2026-12-12')).toBeLessThan(html.indexOf('<strong>Walkthrough passed</strong>'));
  expect(renderPageHistory()).toContain('No recorded checks for this text.');
});

test('public rendering escapes text and attributes, rejects unsafe evidence URLs', () => {
  const html = renderPageHistory({ facts: [
    { text: '<img src=x onerror=alert(1)>', href: 'javascript:alert(1)' },
    { text: 'credential URL', href: 'https://user:password@example.org' },
    { text: 'Source', href: 'https://example.org/a?x="onclick=bad' },
  ] });
  expect(html).not.toMatch(/<img|javascript:|user:password|href="[^"]*"onclick/);
  expect(html).toContain('&lt;img');
  expect(html).toContain('&quot;');
});


test('known text/end-state failure stays visible even when the overall result is unknown', () => {
  const item = { ...run(4), outcome: 'unknown', walkthrough: { ...run(4).walkthrough, endState: 'fail' } };
  const html = render([run(1), run(2), run(3), item]);
  expect(html).toContain('Walkthrough failed');
  expect(html).toContain('text passed · end state failed');
});

test('verified date comes from proof even if a later build is dated, in every renderer mode', () => {
  const build = { ...run(4), method: 'build', date: '2026-12-20T12:00:00.000Z' };
  delete build.walkthrough;
  const evidence = evaluatePageEvidence(target, [run(1), run(2), run(3), build]);
  for (const tutorial of [true, false]) {
    const html = renderPageHistory({ evidence, tutorial });
    const verdict = html.slice(0, html.indexOf('<details'));
    expect(verdict).toContain('Verified');
    expect(verdict).toContain('2026-12-13');
    expect(verdict).not.toContain('2026-12-20');
  }
});


test('a concise generated verdict leaves the dated method and selected scope in disclosure', () => {
  const example = { ...run(1), method: 'example', scope: 'steps' };
  delete example.walkthrough;
  const evidence = evaluatePageEvidence(target, [example]);
  const html = renderPageHistory({ evidence, generated: true,
    annotations: { [example.id]: { label: 'Executed examples', summary: 'Offline examples passed' } } });
  const visible = html.slice(0, html.indexOf('<details'));
  expect(visible).toContain('Offline examples passed');
  expect(visible).not.toContain('<time');
  expect(html).toContain('2026-12-11T12:00:00.000Z');
  expect(html).toContain('Executed examples passed');
  expect(html).toContain('selected steps');
});
