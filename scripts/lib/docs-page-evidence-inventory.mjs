import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectPageEvidence } from '../../packages/spellkave-docs-theme/internal/collect-page-evidence.mjs';
import { collectableSource, pageEvidenceInventory } from '../../packages/spellkave-docs-theme/internal/page-evidence-inventory.mjs';
import { pageEvidence } from './docs-page-evidence.mjs';

/** Shared by the actual SDK config and controlled fixture site builds. Collection
 * happens once, before Markdown rendering; the returned renderer never runs Git.
 */
export function createPageEvidenceBridge({ root, pages, build, snapshot, repository }, run) {
  const collected = collectSitePageEvidence({ root, pages, build, snapshot }, run);
  const inventory = new Map(pages.map(page => [page.source, page]));
  return (source, facts = {}) => pageEvidence({ ...facts, page: inventory.get(source), build, snapshot,
    repository, collected: collected.get(source) });
}

/** Fixed, repository-owned build input in the existing collector format. Review
 * of checked-in assertions is the trust boundary: Git consistency cannot prove
 * authenticity, independence or successful execution. Never import arbitrary
 * environment paths, private files or logs. Production starts with no receipts.
 */
export function collectSitePageEvidence({ root, pages, build, snapshot }, run) {
  const selected = pages.filter(page => (page.generated || ['tutorial', 'guide'].includes(page.kind)) && collectableSource(page.source));
  const publicSources = selected.map(page => page.source);
  let records = [];
  let invalid = false;
  try {
    const path = join(root, '.vitepress/page-evidence.json');
    if (lstatSync(join(root, '.vitepress')).isSymbolicLink() || lstatSync(path).isSymbolicLink()) throw Error();
    records = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(records)) throw Error();
    // An unassignable event could be a failed check for any page. Do not ignore
    // it and verify an earlier streak. Known other pages are partitioned below.
    if (records.some(record => !record || typeof record !== 'object' || !publicSources.includes(record.source))) invalid = true;
  } catch { records = []; invalid = true; }
  // Root package metadata is the fixed public version policy, never an imported
  // record's map. This names checkout source, not a released package artifact.
  let sdk;
  try { sdk = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version; } catch { /* Honest unbound fallback. */ }
  if (typeof sdk !== 'string' || !/^\d+\.\d+\.\d+$/.test(sdk)) return new Map();
  const reader = pageEvidenceInventory({ root, publicSources, records }, run);
  const clean = snapshot === build.revision && /^[a-f0-9]{40}$/.test(snapshot ?? '');
  return new Map(selected.map(page => {
    let evidence;
    let conflict = false;
    try {
      evidence = collectPageEvidence({ root, source: page.source, publicSources, versions: { sdk },
        revision: reader.sourceRevisions?.get(page.source), records: records.filter(record => record?.source === page.source) }, reader);
    } catch {
      // Conflicting records must not turn a failed/unknown import into Verified.
      evidence = collectPageEvidence({ root, source: page.source, publicSources, versions: { sdk },
        revision: reader.sourceRevisions?.get(page.source) }, reader);
      evidence.rejected = records.filter(record => record?.source === page.source).length;
      conflict = true;
    }
    if (!clean || invalid || conflict || !reader.sourceRevisions?.has(page.source) || evidence.target?.sha256 !== page.sha256) {
      evidence = { ...evidence, status: 'unverified', streak: 0,
        history: evidence.history.map(item => ({ ...item, current: false })) };
    }
    return [page.source, evidence];
  }));
}
