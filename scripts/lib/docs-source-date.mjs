import { execFileSync } from "node:child_process";

function git(root, args) {
  try { return execFileSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return undefined; }
}

/**
 * The commits that changed one page, newest first in topological order, each with its commit time
 * in UTC: Git's per-path history with merge simplification, so a merge that
 * changed the page counts and a side commit it discarded does not. When two
 * branches reach the same text, only the one the merge kept counts. The page
 * date and the 'Source edited' list both come from this one rule (sk-6mkr).
 * In a shallow checkout this lists what the clone has; sourceDate then says
 * nothing, and the evidence readers skip the boundary commit. The list matches
 * the one before sk-6mkr only for a depth-1 clone; a deeper shallow clone can
 * differ where its boundary cuts a merge.
 */
export function sourceCommits(root, path, { rev = "HEAD", read = git } = {}) {
  const value = read(root, ["log", "--topo-order", "--format=%H %cI", rev, "--", path]);
  if (value === undefined) return undefined;
  const commits = [];
  for (const line of value.split("\n").filter(Boolean)) {
    const [id, date] = line.split(" ");
    if (!/^[a-f0-9]{40}$/.test(id ?? "") || !Number.isFinite(Date.parse(date ?? ""))) return undefined;
    commits.push({ id, date: new Date(date).toISOString() });
  }
  return commits;
}

/** One page's source commit time in UTC: the latest time among its sourceCommits. */
export function sourceDate(root, path, read = git) {
  // Nothing in a shallow checkout, where the history cannot say.
  if (read(root, ["rev-parse", "--is-shallow-repository"]) !== "false") return undefined;
  const dates = (sourceCommits(root, path, { read }) ?? []).map(commit => commit.date).sort();
  return dates.at(-1);
}
