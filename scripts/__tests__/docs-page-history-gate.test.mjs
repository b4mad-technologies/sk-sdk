import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { pageEvidence } from '../lib/docs-page-evidence.mjs';
import { sourceDates } from '../lib/docs-generated-evidence.mjs';

const gate = fileURLToPath(new URL('../check-docs-page-history.mjs', import.meta.url));
const sources = [
  'packages/spellkave-author-tools/docs/first-place.md',
  'docs/guides/run-and-test/first-world.md',
  'docs/reference/cli/commands.md',
  'packages/spellkave-world-manifest/docs/tool-reference.md',
];
const checked = '2026-12-15T12:00:00.000Z';
const sha256 = 'a'.repeat(64);
const git = (root, args, env = {}) => execFileSync('git', args, {
  cwd: root, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
}).trim();
const write = (root, path, text) => {
  const target = join(root, path);
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target, text);
};
function artifacts(root) {
  const head = git(root, ['rev-parse', 'HEAD']);
  const dates = sourceDates(root);
  const references = {};
  for (const source of sources) {
    const generated = !source.includes('first-');
    const example = source.startsWith('packages/') && generated ? { calls: 26 } : undefined;
    if (generated) references[source] = { sha256, ...(example ? { example: { ...example, scope: 'offline-author-calls' } } : {}) };
    const html = pageEvidence({
      page: { source, sha256, generated, kind: generated ? 'reference' : 'tutorial', updated: dates.get(source) },
      repository: 'https://example.org/repository', tracked: true, snapshot: head,
      build: { revision: head, dateTime: checked, dateLabel: '2026-12-15 12:00 UTC' },
      checked: '2026-12-15 12:00 UTC', checkedAt: checked,
      ...(generated ? { generated: { revision: head, generator: 'scripts/generate.mjs', sources: [],
        checkoutVersion: '1.0.0', comparison: { date: checked, revision: head, sha256 }, ...(example ? { example } : {}) } } : {}),
    });
    write(root, '.vitepress/dist/' + source.replace(/\.md$/, '.html'), '<h1>Fixture</h1>' + html
      + '<nav aria-label="Spellkave documentation sites"></nav><footer aria-label="Documentation build"></footer>');
  }
  write(root, '.vitepress/cache/docs-check.json', JSON.stringify({ Revision: head, Result: 'passed',
    'Checked (UTC)': checked, 'Generated references': references }));
  write(root, '.vitepress/dist/corpus.json', JSON.stringify({ revision: head }));
}
function probe(root, env = {}) {
  return spawnSync(process.execPath, [gate, '--require-current'], { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } });
}
const passes = result => assert.equal(result.status, 0, result.stderr);
const rejects = result => { assert.notEqual(result.status, 0); assert.match(result.stderr, /AssertionError|git.*ENOENT|Command failed/); };

test('actual gate requires truthful full-history dates and shallow omission', t => {
  const temp = mkdtempSync(join(tmpdir(), 'docs-history-gate-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const full = join(temp, 'full');
  mkdirSync(full);
  git(full, ['init', '-q']);
  write(full, '.gitignore', '.vitepress/\n');
  for (const source of sources) write(full, source, '# Fixture\n');
  git(full, ['add', '.']);
  const commit = (subject, date) => git(full, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    'commit', '-qm', subject, '--trailer', 'Assisted-by: codex:gpt-6.1-sol'], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  commit('Source fixture', '2026-12-01T10:00:00Z');
  write(full, 'unrelated.txt', 'Later boundary commit\n');
  git(full, ['add', '.']);
  commit('Unrelated change', '2026-12-14T10:00:00Z');
  const shallow = join(temp, 'shallow');
  git(temp, ['clone', '-q', '--depth=1', pathToFileURL(full).href, shallow]);
  for (const [root, mode] of [[full, 'false'], [shallow, 'true']]) {
    assert.equal(git(root, ['rev-parse', '--is-shallow-repository']), mode);
    artifacts(root);
    assert.equal(git(root, ['status', '--porcelain=v1']), '');
    passes(probe(root));
    const path = join(root, '.vitepress/dist/' + sources[0].replace(/\.md$/, '.html'));
    const original = readFileSync(path, 'utf8');
    if (mode === 'false') {
      assert.match(original, /Source updated 2026-12-01/);
      writeFileSync(path, original.replace('Source updated 2026-12-01', 'Source updated 2026-12-14'));
      rejects(probe(root));
      writeFileSync(path, original.replace('Source updated 2026-12-01', ''));
      rejects(probe(root));
    } else {
      assert.doesNotMatch(original, /Source updated/);
      writeFileSync(path, original.replace('</summary>', '</summary><p>Source updated 2026-12-14</p>'));
      rejects(probe(root));
    }
    writeFileSync(path, original);
    rejects(probe(root, { PATH: join(temp, 'missing-git') }));
  }
});
