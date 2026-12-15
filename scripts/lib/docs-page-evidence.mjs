/** A recorded pass belongs to the exact tutorial bytes the tester read. */
export function tutorialPasses(records, pages) {
  if (!Array.isArray(records)) throw Error("Expected an array of tutorial runs");
  const tutorials = new Map(pages.filter(p => p.kind === "tutorial").map(p => [p.source, p.sha256]));
  const passes = new Map();
  for (const record of records) {
    const { source, sha256, version, date, result } = record ?? {};
    if (!tutorials.has(source) || typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)
      || typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)
      || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
      || !["pass", "fail"].includes(result)) throw Error("Invalid tutorial run record");
    if (result === "pass" && tutorials.get(source) === sha256 && (!passes.has(source) || passes.get(source).date <= date))
      passes.set(source, { date, version });
  }
  return passes;
}

export function checkDate(checks, build) {
  const date = checks?.["Checked (UTC)"];
  if (!build.revision || checks?.Revision !== build.revision || checks.Result !== "passed"
    || typeof date !== "string" || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString() !== date
    || date > build.dateTime) return undefined;
  return date.slice(0, 16).replace("T", " ") + " UTC";
}

export function pageEvidence({ page, repository, build, checked, tracked, pass, generated, sourceKinds }) {
  if (!page || !(page.generated || page.kind === "tutorial" || page.kind === "guide")) return "";
  const parts = [];
  if (page.generated) parts.push("Generated");
  if (tracked && page.updated && /^\d{4}-\d{2}-\d{2}/.test(page.updated))
    parts.push("Source updated " + page.updated.slice(0, 10));
  parts.push("Built " + build.dateLabel);
  if (generated) {
    const link = path => generated.revision && /^[a-f0-9]{40}$/.test(build.revision ?? "")
      && ["blob", "tree"].includes(sourceKinds?.get(path))
      ? `<a href="${repository}/${sourceKinds.get(path)}/${build.revision}/${path}">${path}</a>` : path;
    parts.push(`Generator ${link(generated.generator)}`, `Sources ${generated.sources.map(link).join(", ")}`);
    parts.push(generated.revision ? `Source/generator checkout revision ${generated.revision}` : "Source/generator revision unbound");
    parts.push(generated.apiVersion ? `Checkout-source API ${generated.api} ${generated.apiVersion} (release artifact unproven)` : "API version unknown");
    if (generated.checkoutVersion) parts.push(`Checkout SDK ${generated.checkoutVersion} (package.json; release artifact unproven)`);
    if (generated.comparison) {
      const comparison = generated.comparison;
      parts.push(`Output comparison passed ${comparison.date} · revision ${comparison.revision} · SHA-256 ${comparison.sha256}`);
    } else parts.push("Output comparison unverified for this text and revision");
    parts.push(generated.example ? `Examples executed: ${generated.example.calls} offline author tool calls (live connection examples excluded)` : "Example execution unverified for this text and revision");
  }
  if (checked && (!generated || generated.comparison)) parts.push((page.source.startsWith("docs/reference/") ? "Reference checked " : "Docs checked ") + checked);
  if (page.kind === "tutorial") {
    parts.push(pass ? `Last walkthrough pass ${pass.date} · CLI ${pass.version}` : "Walkthrough unverified for this text");
  }
  if (tracked && /^[a-f0-9]{40}$/.test(build.revision ?? "")) {
    const path = page.source.split("/").map(encodeURIComponent).join("/");
    parts.push(`<a href="${repository}/commits/${build.revision}/${path}">History</a>`,
      `<a href="${repository}/blame/${build.revision}/${path}">Blame</a>`);
  }
  return `<div class="page-evidence" role="note" aria-label="Page history and checks">${parts.map(part => `<span>${part}</span>`).join("")}</div>\n`;
}
