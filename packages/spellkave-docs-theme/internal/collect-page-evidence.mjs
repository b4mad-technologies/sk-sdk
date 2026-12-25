import { sourceCommits } from "../../../scripts/lib/docs-source-date.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { evaluatePageEvidence } from "./page-evidence.mjs";

/**
 * Unpublished, offline collector used by the SDK's private build bridge.
 * The caller supplies trusted public repository page paths and current versions.
 * Additional publicVersions are complete historical version maps approved by
 * the caller. Imported versions participate in exact matching, but are omitted
 * from the result unless their complete map is on this trusted allowlist:
 * syntactically valid prerelease/build tags can still contain private metadata.
 * Imported events use schemaVersion=1, kind=review|ci|run, a durable sequence,
 * id, revision, source, sha256, exact versions, method, scope and outcome.
 * Reviews require explicit=true. CI accepts build/example, runs accept
 * example/walkthrough; executable methods require a runId. Walkthrough fields
 * follow the internal evaluator. Optional date and actor are projected safely.
 * Sequence is trusted event order, never a build time or fabricated timestamp.
 * Git edits precede imported events (edits have no verification credit).
 *
 * IDs/context/proof references are domain-separated digests, never log links.
 * Only fixed component names, actor categories and assistance harnesses escape.
 * No names, emails, models, commit subjects/bodies, paths from errors, links,
 * transcripts or arbitrary metadata are returned. This projection does not
 * authorize publication of the allowlisted page paths themselves.
 *
 * Blob/revision checks establish structural consistency, not authenticity:
 * forged external events, claimed independence, outcome and event order still
 * require a trusted upstream source. No network or execution is inferred here.
 * History covers this path only, without rename following. Shallow root-like
 * boundaries are omitted because their actual edit/date cannot be established.
 */
const hash = value => createHash("sha256").update(value).digest("hex");
const opaque = (domain, value) => hash(`${domain}\0${value}`);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const nonempty = value => typeof value === "string" && value.trim().length > 0;
const sha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const components = new Set(["cli", "sdk", "server", "world-node", "docs-theme"]);
const harnesses = new Set(["codex", "claude", "pi", "opencode"]);
const validDate = value => typeof value === "string" && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;

function requireValid(value) {
  if (!value) throw new TypeError("Invalid internal collector input");
}

function versions(value) {
  requireValid(object(value) && Object.keys(value).every(key => components.has(key)));
  // Delegate exact version syntax and nonempty-map validation to the model.
  const result = Object.fromEntries(Object.entries(value));
  evaluatePageEvidence({ source: "page.md", sha256: "0".repeat(64), versions: result });
  return result;
}

function readGit(root, args) {
  try {
    return execFileSync("git", ["--no-optional-locks", "--no-replace-objects", "--literal-pathspecs", "-c", "core.fsmonitor=false", ...args], {
      cwd: root, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024,
    });
  } catch { return undefined; }
}

export function collectPageEvidence({ root, source, publicSources, versions: testedVersions, publicVersions = [], revision, records = [] }, git = readGit) {
  requireValid(typeof source === "string" && /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.md$/.test(source)
    && Array.isArray(publicSources) && publicSources.includes(source) && Array.isArray(records));
  const currentVersions = versions(testedVersions);
  requireValid(Array.isArray(publicVersions));
  const versionKey = value => JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
  const safeVersions = new Set([currentVersions, ...publicVersions.map(versions)].map(versionKey));
  requireValid(revision === undefined || sha(revision));
  const unavailable = { status: "unverified", streak: 0, history: [], attribution: [], rejected: 0, page: "unbound", git: { availability: "unavailable", scope: "path" } };
  let bytes;
  try {
    // Reject every symlink component, including links that stay inside the tree.
    let path = realpathSync(root);
    for (const part of source.split("/")) {
      path = join(path, part);
      if (lstatSync(path).isSymbolicLink()) return { ...unavailable, page: "unavailable" };
    }
    if (!lstatSync(path).isFile()) return { ...unavailable, page: "unavailable" };
    bytes = readFileSync(path);
  } catch { return { ...unavailable, page: "unavailable" }; }
  const target = { source, sha256: hash(bytes), versions: currentVersions };
  // Even an injected/refusing Git reader cannot leak exception diagnostics.
  const cache = new Map();
  const read = args => {
    const key = JSON.stringify(args);
    if (!cache.has(key)) {
      try { const result = git(root, args); cache.set(key, result === undefined ? undefined : Buffer.from(result)); }
      catch { cache.set(key, undefined); }
    }
    return cache.get(key);
  };
  const text = args => read(args)?.toString("utf8").trim();
  const top = text(["rev-parse", "--show-toplevel"]);
  let ownRepository = false;
  try { ownRepository = top !== undefined && realpathSync(top) === realpathSync(root); } catch { /* No diagnostic passthrough. */ }
  const head = text(["rev-parse", "--verify", "HEAD^{commit}"]);
  const selected = revision ?? head;
  const ancestor = value => text(["merge-base", "--is-ancestor", value, head]) === "";
  if (!ownRepository || !sha(head) || !sha(selected) || !ancestor(selected)) {
    return { ...unavailable, target, rejected: records.length };
  }
  // The inventory adapter hashes public blobs once in a bounded batch. The
  // ordinary path reader retains its original behavior and exact binding.
  const blob = ref => typeof git.blobHash === 'function' ? git.blobHash(ref, source)
    : (() => { const bytes = read(["cat-file", "blob", `${ref}:${source}`]); return bytes === undefined ? undefined : hash(bytes); })();
  const selectedContent = blob(selected);
  const page = selectedContent === target.sha256 ? "revision-bound" : "unbound";
  // Working bytes, including new/dirty pages, must not acquire a commit binding
  // from HEAD alone. Historical imports remain visible but cannot be current.
  if (page === "revision-bound") target.revision = selected;
  const shallow = text(["rev-parse", "--is-shallow-repository"]);
  // One rule with the page date: the commits sourceCommits names (sk-6mkr).
  const commits = sourceCommits(root, source, { rev: selected, read: (_root, args) => text(args) });
  const historyAvailable = ["true", "false"].includes(shallow) && commits !== undefined;
  const edits = [];
  const attribution = [];
  for (const commit of historyAvailable ? commits.map(item => item.id).reverse() : []) {
    const parents = text(["show", "-s", "--format=%P", commit]);
    if (parents === undefined || (shallow === "true" && parents === "")) continue;
    const content = blob(commit);
    if (content === undefined) continue; // Deletions do not describe page bytes.
    const parentRefs = parents.split(" ").filter(sha);
    const previous = parentRefs.map(blob);
    // A missing file differs from a refused blob read. Require an empty tree
    // lookup before treating an absent parent blob as a newly introduced page.
    if (previous.some((value, i) => value === undefined && text(["ls-tree", "-z", parentRefs[i], "--", source]) !== "")
      || previous.some(value => value !== undefined && value === content)) continue;
    const item = { schemaVersion: 1, id: opaque("edit", commit), sequence: edits.length, method: "edit",
      source, revision: commit, sha256: content, outcome: "unknown", scope: "page" };
    const date = text(["show", "-s", "--format=%cI", commit]);
    if (typeof date === "string" && Number.isFinite(Date.parse(date))) item.date = new Date(date).toISOString();
    edits.push(item);
    // Git's trailer parser avoids classifying prose in the commit body.
    const trailers = text(["show", "-s", "--format=%(trailers:key=Assisted-by,valueonly,unfold)", commit]) ?? "";
    const assistance = [...new Set(trailers.split("\n").map(line => /^(codex|claude|pi|opencode)(?::[A-Za-z0-9._-]+)?$/.exec(line)?.[1])
      .filter(value => harnesses.has(value)))].sort();
    if (assistance.length) attribution.push({ id: item.id, assistance });
  }
  const imported = [];
  let rejected = 0;
  for (const input of records) {
    try {
      requireValid(object(input) && input.schemaVersion === 1 && nonempty(input.id)
        && Number.isSafeInteger(input.sequence) && input.sequence >= 0
        && input.source === source && sha(input.revision) && ancestor(input.revision));
      requireValid((input.kind === "review" && input.method === "review" && input.explicit === true)
        || (input.kind === "ci" && ["build", "example"].includes(input.method))
        || (input.kind === "run" && ["example", "walkthrough"].includes(input.method)));
      const content = blob(input.revision);
      requireValid(content !== undefined && content === input.sha256);
      const item = { schemaVersion: 1, id: opaque("event", input.id), sequence: edits.length + input.sequence,
        method: input.method, source, revision: input.revision, sha256: input.sha256,
        versions: versions(input.versions), outcome: input.outcome, scope: input.scope };
      if (validDate(input.date)) item.date = input.date;
      if (["human", "agent", "unknown"].includes(input.actor)) item.actor = input.actor;
      if (input.method !== "review") {
        requireValid(nonempty(input.runId));
        item.runId = opaque("run", input.runId);
      }
      if (input.method === "walkthrough") {
        const proof = input.walkthrough;
        requireValid(object(proof) && nonempty(proof.contextId));
        item.walkthrough = { independent: proof.independent, contextId: opaque("context", proof.contextId), text: proof.text, endState: proof.endState };
        if (proof.proofId !== undefined) { requireValid(nonempty(proof.proofId)); item.walkthrough.proofId = opaque("proof", proof.proofId); }
      }
      evaluatePageEvidence(target, [item]);
      imported.push(item);
    } catch { rejected += 1; }
  }
  // Conflicting event/run/sequence imports fail closed rather than hiding a failure.
  const evaluation = evaluatePageEvidence(target, [...edits, ...imported]);
  // An unusable import could be a later failed run: never silently verify past it.
  if (rejected) { evaluation.status = evaluation.status === "failed" ? "failed" : "unverified"; evaluation.streak = 0; }
  // This is a safe result projection, not a replayable model record archive.
  // Keep the outcome/scope of stale runs without exposing unapproved versions.
  for (const item of evaluation.history) {
    if (item.versions && !safeVersions.has(versionKey(item.versions))) delete item.versions;
  }
  return { target, ...evaluation, attribution, rejected, page,
    git: { availability: historyAvailable ? "available" : "unavailable", scope: "path", ...(historyAvailable ? { depth: shallow === "true" ? "shallow" : "full" } : {}) } };
}
