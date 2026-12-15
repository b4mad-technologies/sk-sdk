/**
 * Internal experiment, deliberately absent from package exports and packed files.
 * This is not a public evidence format or a replacement for the existing reader.
 *
 * Version 1 records bind a method and outcome to a source, exact raw-byte SHA-256
 * and a complete map of tested component versions. Edits may omit versions:
 * a commit does not establish tested versions. Optional exact source revisions
 * must match on both sides; a revision-bound target gives no credit to records
 * without that revision. Sequence is the collector's
 * durable event order, not an inferred date; dates may be unknown. Run IDs and
 * independent context IDs must come from a trusted collector. An end-state proof
 * is an opaque reference to that collector's assertion, never a pasted log.
 *
 * A whole-page walkthrough needs successful text and end-state assertions,
 * independent context and proof IDs. Partial/unknown walkthroughs interrupt
 * the streak. Current failed checks clear it; three new passes recover it.
 * Reviews, builds and examples never add walkthrough credit. Old targets stay
 * in detached history without contributing to the current summary. Missing
 * records are unverified; invalid/conflicting records throw and callers must
 * treat that as no usable verification evidence. Reimports collapse to the
 * earliest event; disagreement about the original run is invalid.
 *
 * Component versions are exact releases or source digests, never floating
 * selectors. The complete version map must match the evaluation target.
 * Unknown actor/date fields remain absent. Edits never imply explicit review.
 * Generated provenance collection, Git/CI ingestion and presentation are future
 * consumers; none of them gain verification by inference from this model.
 *
 * Validation cannot authenticate forged records, prove independence or sanitize
 * arbitrary strings for publication. Consumers must authenticate provenance and
 * separately allowlist public-safe metadata; never render these records directly.
 */
const methods = ["edit", "review", "build", "example", "walkthrough"];
const outcomes = ["pass", "fail", "unknown"];
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && value.trim().length > 0;
// Exact releases (including prereleases/build metadata) or immutable source digests.
const exactVersion = value => typeof value === "string"
  && /^(?:\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?(?:\+[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?|[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
const sorted = value => object(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
const canonical = value => JSON.stringify(sorted(value));

function requireValid(condition) {
  if (!condition) throw new TypeError("Invalid internal page evidence");
}

function target(value, requireVersions = true) {
  requireValid(object(value) && text(value.source) && typeof value.sha256 === "string" && /^[a-f0-9]{64}$/.test(value.sha256)
    && ((!requireVersions && value.versions === undefined) || (object(value.versions) && Object.keys(value.versions).length > 0
    && Object.entries(value.versions).every(([key, version]) => text(key) && exactVersion(version)))));
  if (value.revision !== undefined) requireValid(typeof value.revision === "string" && /^[a-f0-9]{40}$/.test(value.revision));
}

function record(value) {
  requireValid(object(value));
  const allowed = ["schemaVersion", "id", "sequence", "method", "source", "sha256", "versions", "revision", "outcome", "scope", "date", "actor", "runId", "walkthrough"];
  requireValid(Object.keys(value).every(key => allowed.includes(key))
    && value.schemaVersion === 1 && text(value.id)
    && Number.isSafeInteger(value.sequence) && value.sequence >= 0
    && methods.includes(value.method) && outcomes.includes(value.outcome)
    && ["page", "steps"].includes(value.scope));
  target(value, value.method !== "edit");
  if (value.date !== undefined) requireValid(typeof value.date === "string"
    && Number.isFinite(Date.parse(value.date)) && new Date(value.date).toISOString() === value.date);
  if (value.actor !== undefined) requireValid(["human", "agent", "unknown"].includes(value.actor));
  if (["build", "example", "walkthrough"].includes(value.method)) requireValid(text(value.runId));
  else requireValid(value.runId === undefined);
  if (value.method === "walkthrough") {
    const proof = value.walkthrough;
    requireValid(object(proof) && Object.keys(proof).every(key => ["independent", "contextId", "text", "endState", "proofId"].includes(key))
      && typeof proof.independent === "boolean" && text(proof.contextId)
      && outcomes.includes(proof.text) && outcomes.includes(proof.endState)
      && (proof.proofId === undefined || text(proof.proofId)));
    // Contradictory success must not hide a failed text or end-state check.
    requireValid(value.outcome !== "pass" || (proof.text !== "fail" && proof.endState !== "fail"));
  } else requireValid(value.walkthrough === undefined);
}

/**
 * Evaluate a single current page/version target. Malformed or conflicting input
 * throws, never silently awards verification. Missing records mean unverified.
 * Input order is irrelevant: sequence orders distinct events. Exact repeated
 * events and reimported runs count once; contradictory reuse is rejected.
 */
export function evaluatePageEvidence(current, records = []) {
  target(current);
  requireValid(Array.isArray(records));
  const ids = new Map();
  const runs = new Map();
  const sequences = new Set();
  const history = [];
  records.forEach(record);
  for (const input of [...records].sort((a, b) => a.sequence - b.sequence)) {
    const item = structuredClone(input);
    const serialized = canonical(item);
    if (ids.has(item.id)) {
      requireValid(ids.get(item.id) === serialized);
      continue;
    }
    ids.set(item.id, serialized);
    if (item.runId !== undefined) {
      // Imports may assign a new event ID/order/date to the same original run.
      const { id, sequence, date, ...run } = item;
      const signature = canonical(run);
      if (runs.has(item.runId)) {
        requireValid(runs.get(item.runId) === signature);
        continue;
      }
      runs.set(item.runId, signature);
    }
    requireValid(!sequences.has(item.sequence));
    sequences.add(item.sequence);
    history.push(item);
  }
  let streak = 0;
  let failed = false;
  const contexts = new Set();
  const proofs = new Set();
  const versions = canonical(current.versions);
  const entries = history.map(item => {
    const currentText = item.source === current.source && item.sha256 === current.sha256;
    const currentVersions = (item.method === "edit" && item.versions === undefined) || canonical(item.versions) === versions;
    return { ...item, current: currentText && currentVersions && item.revision === current.revision };
  });
  for (const item of entries) {
    if (!item.current || item.method === "edit") continue;
    if (item.outcome === "fail" || (item.method === "walkthrough"
      && [item.walkthrough.text, item.walkthrough.endState].includes("fail"))) {
      streak = 0;
      contexts.clear();
      proofs.clear();
      failed = true;
      continue;
    }
    if (item.method !== "walkthrough") continue;
    const proof = item.walkthrough;
    const qualifies = item.scope === "page" && item.outcome === "pass"
      && proof.text === "pass" && proof.endState === "pass" && text(proof.proofId) && proof.independent;
    if (!qualifies) {
      streak = 0;
      contexts.clear();
      proofs.clear();
      continue;
    }
    if (contexts.has(proof.contextId) || proofs.has(proof.proofId)) continue;
    contexts.add(proof.contextId);
    proofs.add(proof.proofId);
    streak += 1;
    failed = false;
  }
  return { status: failed ? "failed" : streak >= 3 ? "verified" : "unverified", streak, history: entries };
}
