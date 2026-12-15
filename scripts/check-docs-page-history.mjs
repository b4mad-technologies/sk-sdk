// Runs after every SDK docs build; --require-current enforces a clean checkout. Probes actual
// SSR output, rather than assuming a green build means its receipts rendered.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { sourceDates } from './lib/docs-generated-evidence.mjs';

const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const shallowStatus = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim();
assert.ok(['true', 'false'].includes(shallowStatus), 'Git must report a known shallow status');
const shallow = shallowStatus === 'true';
const updatedDates = sourceDates(process.cwd());
const clean = execFileSync('git', ['status', '--porcelain=v1'], { encoding: 'utf8' }).trim() === '';
if (process.argv.includes('--require-current')) assert.ok(clean, 'strict probe requires clean source inputs');
const checks = JSON.parse(readFileSync('.vitepress/cache/docs-check.json', 'utf8'));
const corpus = JSON.parse(readFileSync('.vitepress/dist/corpus.json', 'utf8'));
// The production input starts empty. Keep the strong default assertions while
// allowing later reviewed records to produce their supported verdict/date.
// Real record semantics are exercised by the SDK bridge fixture-build tests;
// this probe must not run a second Git collection for each build.
let recordedSources = new Set();
try {
  const records = JSON.parse(readFileSync('.vitepress/page-evidence.json', 'utf8'));
  if (Array.isArray(records)) recordedSources = new Set(records.map(record => record?.source).filter(source => typeof source === 'string'));
} catch { /* Missing/unusable inputs retain default fallbacks. */ }
if (clean) assert.equal(checks.Revision, head);
assert.equal(checks.Result, 'passed');
assert.equal(corpus.revision, head);
const sources = [
  'packages/spellkave-author-tools/docs/first-place.md',
  'docs/guides/run-and-test/first-world.md',
  'docs/reference/cli/commands.md',
  'packages/spellkave-world-manifest/docs/tool-reference.md',
];
for (const source of sources) {
  const html = readFileSync('.vitepress/dist/' + source.replace(/\.md$/, '.html'), 'utf8');
  const row = html.match(/<div class="page-history"[\s\S]*?<\/div>/)?.[0];
  assert.ok(row, source + ' has shared history');
  assert.equal((html.match(/class="page-history"/g) ?? []).length, 1);
  assert.ok(html.indexOf('</h1>') < html.indexOf(row), 'verdict follows title');
  assert.match(row, /<details class="page-history-details"><summary>Page history and checks<\/summary>/);
  assert.doesNotMatch(row, /<details[^>]*\bopen\b|class="page-evidence"|&lt;time/);
  const visible = row.slice(0, row.indexOf('<details'));
  assert.doesNotMatch(visible, /SHA-256|Generator|Blame|Source\/generator/);
  if (!recordedSources.has(source)) assert.doesNotMatch(visible, /<time/);
  assert.match(row, new RegExp(`/commits/${head}/${source}`));
  assert.match(row, new RegExp(`/blame/${head}/${source}`));
  // Boundary commits cannot establish source edit dates in a shallow checkout.
  // Full history must render the actual source date, never a build/boundary date.
  const updated = updatedDates.get(source);
  if (!shallow) assert.ok(updated, source + ' requires a Git source date');
  assert.deepEqual(row.match(/Source updated[^<]*/g) ?? [],
    shallow ? [] : ['Source updated ' + updated.slice(0, 10)], source + ' truthful source date');
  if (!recordedSources.has(source)) {
    assert.match(row, /Explicit review not recorded/);
    assert.doesNotMatch(row, /Verified/);
  }
  if (source.includes('first-')) {
    if (!recordedSources.has(source)) assert.match(visible, /Walkthrough unverified/);
    assert.doesNotMatch(visible, /Docs checks|Built|Reference checked/);
    if (clean) {
      assert.match(row, new RegExp(`datetime="${checks['Checked (UTC)']}"`));
      assert.match(row, /Docs checks passed/);
    } else assert.doesNotMatch(row, /Docs checks passed/);
  } else {
    if (!clean) {
      assert.match(row, /Output comparison unverified for this text and revision/);
      assert.match(row, /Example execution unverified for this text and revision/);
      assert.doesNotMatch(row, /Drift comparison passed|Executed examples passed/);
      continue;
    }
    const receipt = checks['Generated references'][source];
    assert.match(row, new RegExp(`Source/generator checkout revision ${head}`));
    assert.ok(row.includes(receipt.sha256));
    assert.ok(row.includes('Output comparison passed ' + checks['Checked (UTC)']));
    assert.match(row, /release artifact unproven/);
    if (source.startsWith('packages/')) {
      assert.equal(receipt.example.scope, 'offline-author-calls');
      assert.ok(row.includes(`Examples executed: ${receipt.example.calls} offline author tool calls`));
      assert.match(row, /live connection examples excluded/);
      if (!recordedSources.has(source)) assert.match(visible, /Offline examples passed/);
      assert.match(row, /selected steps/);
    } else {
      if (!recordedSources.has(source)) assert.match(visible, /Output comparison passed/);
      assert.match(row, /Example execution unverified for this text and revision/);
    }
  }
  assert.match(html, /aria-label="Spellkave documentation sites"/);
  assert.match(html, /aria-label="Documentation build"/);
}
console.log(JSON.stringify({ result: 'PASS', head, pages: sources.length, generatedReferences: Object.keys(checks['Generated references']).length,
  clean, shallow, scope: 'Built SSR: one closed disclosure per title, dated current receipts, source/history/blame, generated execution scope and existing chrome.' }));
