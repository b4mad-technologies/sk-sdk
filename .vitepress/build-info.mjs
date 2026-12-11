import { execFileSync } from "node:child_process";

/** Git is optional in source archives and Workers supplies the deployed revision. */
export function readGit(root, args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

export function buildInfo(root, env = process.env, now = new Date(), git = readGit) {
  const validSha = (value) => /^[a-f0-9]{40}$/i.test(value ?? "");
  const supplied = env.WORKERS_CI_COMMIT_SHA?.trim();
  const fallback = validSha(supplied) ? supplied : git(root, ["rev-parse", "HEAD"]);
  return {
    revision: validSha(fallback) ? fallback : "",
    dateTime: now.toISOString(),
    dateLabel: now.toISOString().slice(0, 16).replace("T", " ") + " UTC",
  };
}
