import { evaluatePageEvidence } from '../../packages/spellkave-docs-theme/internal/page-evidence.mjs';
import { renderPageHistory } from '../../packages/spellkave-docs-theme/theme/page-history.mjs';

const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const revision = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const version = value => typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value);
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const instant = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

/** Retain every legacy outcome, including stale text and failures. These records
 * contain no run/context/end-state proof or revision: never infer independence. */
export function tutorialHistory(records, pages) {
  if (!Array.isArray(records)) throw Error('Expected an array of tutorial runs');
  const tutorials = new Set(pages.filter(p => p.kind === 'tutorial').map(p => p.source));
  const history = new Map();
  for (const record of records) {
    const { source, sha256, version: cli, date, result } = record ?? {};
    if (!tutorials.has(source) || !digest(sha256) || !version(cli) || !day(date)
      || !['pass', 'fail'].includes(result)) throw Error('Invalid tutorial run record');
    if (!history.has(source)) history.set(source, []);
    // Fixed projection only; never copy unknown record metadata to public HTML.
    const safe = { source, sha256, version: cli, date, result };
    if (!history.get(source).some(item => JSON.stringify(item) === JSON.stringify(safe))) history.get(source).push(safe);
  }
  return history;
}

export function checkDate(checks, build) {
  const date = checks?.['Checked (UTC)'];
  if (!build.revision || checks?.Revision !== build.revision || checks.Result !== 'passed'
    || !instant(date) || date > build.dateTime) return undefined;
  return date.slice(0, 16).replace('T', ' ') + ' UTC';
}

/** SDK-only bridge to the internal model and shared HTML component. No Git calls.
 * Generated receipts already passed the exact snapshot/hash/provenance checks. */
export function pageEvidence({ page, repository, build, checked, tracked, runs = [], generated, sourceKinds, snapshot, checkedAt, collected }) {
  if (!page || !(page.generated || page.kind === 'tutorial' || page.kind === 'guide')) return '';
  const facts = [];
  const links = [];
  const annotations = {};
  const records = [];
  const fact = text => facts.push({ text });
  const sourceLink = path => generated?.revision && generated.revision === build.revision && revision(build.revision)
    && ['blob', 'tree'].includes(sourceKinds?.get(path))
    ? `${repository}/${sourceKinds.get(path)}/${build.revision}/${path.split('/').map(encodeURIComponent).join('/')}` : undefined;
  const versions = { sdk: generated?.checkoutVersion ?? build.revision };
  // The evaluator requires a known immutable version/digest. Without one, keep
  // the empty/unbound display; never synthesize an all-zero target or release.
  const target = digest(page.sha256) && (version(versions.sdk) || revision(versions.sdk))
    ? { source: page.source, sha256: page.sha256, versions,
      ...(snapshot === build.revision && revision(snapshot) ? { revision: snapshot } : {}) } : undefined;
  const add = (id, method, label, date, changes = {}, detail) => {
    if (!target) return;
    const item = { schemaVersion: 1, id, sequence: records.length, ...target, method, outcome: 'pass', scope: 'steps',
      ...(instant(date) ? { date } : {}), ...changes };
    if (['build', 'example', 'walkthrough'].includes(method)) item.runId = id;
    records.push(item);
    annotations[id] = { label, ...(detail ? { detail } : {}) };
  };
  if (page.generated) fact('Generated');
  if (tracked && day(page.updated?.slice(0, 10))) fact('Source updated ' + page.updated.slice(0, 10));
  if (build.dateLabel) fact('Built ' + build.dateLabel);
  for (const [index, run] of runs.entries()) {
    add(`legacy-${index}`, 'walkthrough', 'Legacy walkthrough', undefined, {
      source: run.source, sha256: run.sha256, versions: { cli: run.version }, revision: undefined,
      outcome: run.result, scope: 'page',
      walkthrough: { independent: false, contextId: `legacy-${index}`, text: 'unknown', endState: 'unknown' },
    }, 'CLI ' + run.version + '; independence, revision and end-state proof not recorded');
    if (annotations[`legacy-${index}`]) annotations[`legacy-${index}`].day = run.date;
  }
  if (checked && snapshot === build.revision && (!generated || generated.comparison)) {
    // This cache records docs checks, not typecheck/review/live execution.
    const date = instant(checkedAt) ? checkedAt : undefined;
    add('docs-check', 'build', 'Docs checks', date);
    fact((page.source.startsWith('docs/reference/') ? 'Reference checked ' : 'Docs checked ') + checked);
  }
  if (generated) {
    facts.push({ text: `Generator ${generated.generator}`, href: sourceLink(generated.generator) });
    for (const source of generated.sources) facts.push({ text: `Source ${source}`, href: sourceLink(source) });
    fact(generated.revision ? `Source/generator checkout revision ${generated.revision}` : 'Source/generator revision unbound');
    fact(generated.apiVersion ? `Checkout-source API ${generated.api} ${generated.apiVersion} (release artifact unproven)` : 'API version unknown');
    if (generated.checkoutVersion) fact(`Checkout SDK ${generated.checkoutVersion} (package.json; release artifact unproven)`);
    if (generated.comparison) {
      const comparison = generated.comparison;
      add('comparison', 'build', 'Drift comparison', comparison.date);
      if (annotations.comparison) annotations.comparison.summary = 'Output comparison passed';
      fact(`Output comparison passed ${comparison.date} · revision ${comparison.revision} · SHA-256 ${comparison.sha256}`);
    } else fact('Output comparison unverified for this text and revision');
    if (generated.example) {
      add('offline-examples', 'example', 'Executed examples', generated.comparison?.date, {}, `${generated.example.calls} offline author tool calls; live connection examples excluded`);
      if (annotations['offline-examples']) annotations['offline-examples'].summary = 'Offline examples passed';
      fact(`Examples executed: ${generated.example.calls} offline author tool calls (live connection examples excluded)`);
    } else if (!collected?.history.some(item => item.current && item.method === 'example' && item.outcome === 'pass')) fact('Example execution unverified for this text and revision');
  }
  if (tracked && revision(build.revision)) {
    const path = page.source.split('/').map(encodeURIComponent).join('/');
    links.push({ text: 'Source', href: `${repository}/blob/${build.revision}/${path}` },
      { text: 'History', href: `${repository}/commits/${build.revision}/${path}` },
      { text: 'Blame', href: `${repository}/blame/${build.revision}/${path}` });
  }
  // Known dates order the imported legacy records. Cache events at the same
  // instant retain their insertion order; no unknown date is fabricated.
  records.sort((a, b) => (a.date ?? annotations[a.id]?.day ?? '').localeCompare(b.date ?? annotations[b.id]?.day ?? ''));
  records.forEach((item, index) => { item.sequence = index; });
  let evidence = target ? evaluatePageEvidence(target, records) : undefined;
  if (collected) {
    // The collector's result is already a safe display projection. Replaying it
    // would lose deliberately redacted historical versions and its fail-closed
    // rejected-record verdict. Preserve its trusted sequence, never sort by an
    // optional/asserted date or invent another execution receipt.
    evidence = { ...collected, history: [...collected.history, ...(evidence?.history ?? [])] };
    for (const { id, assistance } of collected.attribution) annotations[id] = {
      detail: 'Edit assistance: ' + assistance.join(', ') + '; not an explicit review or execution check',
    };
    if (collected.target?.versions?.sdk) fact('Checkout SDK ' + collected.target.versions.sdk + ' (package.json; release artifact unproven)');
    if (collected.target?.revision) fact('Page source revision ' + collected.target.revision);
    if (collected.git.availability === 'available') fact('Git history: ' + collected.git.depth + ', this path only; renames not followed');
    else fact('Git edit history unavailable');
    if (collected.rejected) fact('Some evidence records were unusable; verification withheld.');
  }
  if (page.kind === 'tutorial' && evidence?.status !== 'verified' && evidence?.status !== 'failed') fact('Independent walkthrough proof unverified for this text');
  if (!evidence?.history.some(item => item.current && item.method === 'review')) fact('Explicit review not recorded for this text and versions.');
  return renderPageHistory({ evidence, tutorial: page.kind === 'tutorial', generated: page.generated, facts, links, annotations });
}
