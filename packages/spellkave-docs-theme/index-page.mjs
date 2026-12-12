import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { visibleSites } from "./sites.mjs";

const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

const css = `:root{color-scheme:light dark;font-family:Inter,system-ui,sans-serif;color:#3c3c43;background:#fff}body{margin:0}a{color:#3451b2;text-decoration:none}a:hover{text-decoration:underline}.docs-sites{display:flex;align-items:center;gap:16px;min-height:36px;padding:0 24px;overflow-x:auto;white-space:nowrap;border-bottom:1px solid #e2e2e3;font-size:13px}.docs-sites a{flex-shrink:0}main{max-width:760px;margin:64px auto;padding:0 24px;min-height:55vh}h1{font-size:36px;letter-spacing:-.02em}li{margin:20px 0}.docs-build{padding:16px 24px;border-top:1px solid #e2e2e3;color:#67676c;font-size:12px;text-align:center}@media(prefers-color-scheme:dark){:root{color:#dfdfe5;background:#1b1b1f}a{color:#a8b1ff}.docs-sites,.docs-build{border-color:#2e2e32}.docs-build{color:#a5a5af}}\n`;

/** Render a script-free index. Filter the inventory before producing any assets. */
export function renderIndexPage({ sites, variant, build }) {
  if (!["public", "all"].includes(variant)) throw new Error("Unknown index variant");
  const selected = visibleSites(variant === "public", sites);
  const links = selected.map((site) => `<a href="${escape(site.url)}">${escape(site.label)}</a>`);
  const title = variant === "all" ? "All Spellkave documentation" : "Spellkave documentation";
  const footer = `${build.revision ? `Revision <a href="https://github.com/b4mad-technologies/sk-sdk/commit/${escape(build.revision)}">${escape(build.revision.slice(0, 7))}</a> &middot; ` : ""}Built <time datetime="${escape(build.dateTime)}">${escape(build.dateLabel)}</time>`;
  const page = (heading, body) => `<!doctype html>\n<html lang="en"><head><title>${heading}</title><link rel="stylesheet" href="/index.css"></head><body><nav class="docs-sites" aria-label="Spellkave documentation sites">${links.join("\n")}</nav><main><h1>${heading}</h1>${body}</main><footer class="docs-build" aria-label="Documentation build">${footer}</footer></body></html>\n`;
  return {
    "index.html": page(title, `<ul>${links.map((link) => `<li>${link}</li>`).join("\n")}</ul>${variant === "public" ? '<p><a href="https://all.docs.spellkave.com/">All sites, sign-in required</a></p>' : ""}`),
    "404.html": page("Page not found", '<p><a href="/">Back to documentation</a></p>'),
    "index.css": css,
  };
}

/** Write the complete static site into a dedicated output directory. */
export function writeIndexPage(directory, options) {
  const files = renderIndexPage(options);
  mkdirSync(directory, { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(directory, name), content);
}

/** Scan every output file and path, including any unexpected nested assets. */
export function checkPublicIndex(directory, sites) {
  const forbidden = sites.filter((site) => !site.public).flatMap((site) => [
    site.id, site.label, new URL(site.url).hostname,
  ]).map((value) => value.toLowerCase());
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error("Index output must not contain symlinks");
      const name = relative(directory, path).toLowerCase();
      const content = entry.isDirectory() ? "" : readFileSync(path).toString("utf8").toLowerCase();
      if (forbidden.some((value) => name.includes(value) || content.includes(value))) {
        throw new Error("Public index contains a private site value");
      }
      if (entry.isDirectory()) visit(path);
    }
  };
  visit(directory);
}
