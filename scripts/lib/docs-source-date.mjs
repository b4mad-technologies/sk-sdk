import { execFileSync } from "node:child_process";

function git(root, args) {
  try { return execFileSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return undefined; }
}

/**
 * One page's source commit time in UTC: the last commit whose change to the
 * path reaches HEAD, with Git's merge simplification, so a merge that changed
 * the page counts and a side commit it discarded does not. The SDK corpus and
 * the page-history check both use this, so they agree on the day. Nothing in
 * a shallow checkout, where the history cannot say.
 */
export function sourceDate(root, path, read = git) {
  if (read(root, ["rev-parse", "--is-shallow-repository"]) !== "false") return undefined;
  const value = read(root, ["log", "-1", "--format=%cI", "--", path]) ?? "";
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
}
