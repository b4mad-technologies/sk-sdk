/** Internal shared HTML component. Native disclosure works before and after hydration.
 * Callers pass the collector/evaluator's safe projection, never raw imported records.
 * Deliberately absent from package exports and public declaration/config surfaces. */
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const methods = { edit: 'Source edited', review: 'Review', build: 'Build', example: 'Executed examples', walkthrough: 'Walkthrough' };
const outcomes = { pass: 'passed', fail: 'failed', unknown: 'outcome unknown' };
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const dated = value => date(value) || day(value) ? ` <time datetime="${escape(value)}">${value.slice(0, 10)}</time>` : '';
const safeLink = href => {
  try { const url = new URL(href); return url.protocol === 'https:' && !url.username && !url.password; }
  catch { return false; }
};
const link = ({ text, href }) => safeLink(href) ? `<a href="${escape(href)}">${escape(text)}</a>` : escape(text);

export function renderPageHistory({ evidence, tutorial = false, generated = false, facts = [], links = [], annotations = {} } = {}) {
  const history = [...(evidence?.history ?? [])].reverse();
  const current = history.filter(item => item.current && item.method !== 'edit');
  const latest = current[0];
  const concise = evidence?.status === 'unverified' && generated ? annotations[latest?.id]?.summary : undefined;
  const failure = current.find(item => item.outcome === 'fail' || (item.method === 'walkthrough'
    && [item.walkthrough?.text, item.walkthrough?.endState].includes('fail')));
  let verdict = tutorial ? 'Walkthrough unverified' : 'Checks unverified';
  if (evidence?.status === 'failed') verdict = tutorial && failure?.method !== 'walkthrough'
    ? `Walkthrough unverified · ${annotations[failure?.id]?.label ?? methods[failure?.method] ?? 'check'} failed`
    : `${methods[failure?.method] ?? 'Check'} failed`;
  else if (evidence?.status === 'verified') verdict = 'Verified';
  else if (latest) {
    const check = `${annotations[latest.id]?.label ?? methods[latest.method] ?? 'Check'} ${outcomes[latest.outcome] ?? 'outcome unknown'}`;
    verdict = tutorial ? 'Walkthrough unverified'
      : concise ?? (generated ? `${check} · ${latest.method === 'example' ? 'selected steps' : 'execution unverified'}` : check);
  }
  if (evidence?.status === 'unverified' && history.some(item => !item.current && item.outcome === 'fail')) verdict += ' · past failure';
  const verdictDate = concise ? undefined : evidence?.status === 'failed' ? failure?.date
    : tutorial || evidence?.status === 'verified' ? current.find(item => item.method === 'walkthrough')?.date : latest?.date;
  const events = history.map(item => {
    const label = annotations[item.id]?.label ?? methods[item.method] ?? 'Check';
    const detail = annotations[item.id]?.detail;
    const versions = Object.entries(item.versions ?? {}).map(([key, value]) => `${key} ${value}`).join(', ');
    const binding = item.current ? 'current text and versions' : 'historical / not bound to current text, revision and versions';
    const scope = item.scope === 'page' ? 'whole page' : 'selected steps';
    const proof = item.method === 'walkthrough'
      ? ` · text ${outcomes[item.walkthrough?.text] ?? 'outcome unknown'} · end state ${outcomes[item.walkthrough?.endState] ?? 'outcome unknown'}` : '';
    const actor = ['human', 'agent'].includes(item.actor) ? ` · ${item.actor} review` : '';
    return `<li>${dated(item.date ?? annotations[item.id]?.day)} <strong>${escape(label)} ${escape(outcomes[item.outcome] ?? 'outcome unknown')}</strong> · ${escape(scope)} · ${binding}${proof}${item.method === 'review' ? actor : ''}${versions ? ` · ${escape(versions)}` : ''}${detail ? ` · ${escape(detail)}` : ''}</li>`;
  });
  const proofSummary = (tutorial || evidence?.status === 'verified') && Number.isSafeInteger(evidence?.streak)
    ? `<p>Independent walkthrough passes for current text: ${evidence.streak}. Verification requires three consecutive independent passes with text and end-state proof.</p>` : '';
  return `<div class="page-history" v-pre role="note" aria-label="Page history and checks"><p class="page-history-verdict">${escape(verdict)}${dated(verdictDate)}</p><details class="page-history-details"><summary>Page history and checks</summary>${proofSummary}${events.length ? `<ol class="page-history-events">${events.join('')}</ol>` : '<p>No recorded checks for this text.</p>'}${facts.length ? `<ul class="page-history-facts">${facts.map(fact => `<li>${link(fact)}</li>`).join('')}</ul>` : ''}${links.length ? `<p class="page-history-links">${links.map(link).join(' · ')}</p>` : ''}</details></div>\n`;
}
