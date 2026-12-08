/** Link paths mentioned by provenance notes only when they exist in the preview commit. */
export function createProvenanceNote(repository, revision, sourceKinds) {
  const escape = (text) => text.replace(/[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const pattern = /(?<![\w./-])(?:\.[\w-]+\/|[\w-]+\/)[\w.*?/-]*|(?<![\w./-])[\w.-]+\.(?:md|mjs|ts|json|toml|yaml)(?![\w./-])/g;
  return (text) => {
    let html = "";
    let at = 0;
    for (const match of text.matchAll(pattern)) {
      const path = match[0].replace(/[.,]+$/, "");
      html += escape(text.slice(at, match.index));
      const target = path.split(/[?*]/)[0].replace(/\/$/, "");
      const kind = sourceKinds.get(target);
      const encoded = target.split("/").map(encodeURIComponent).join("/");
      html += kind
        ? `<a href="${escape(repository)}/${kind}/${encodeURIComponent(revision)}/${encoded}">${escape(path)}</a>`
        : escape(path);
      at = match.index + path.length;
    }
    html += escape(text.slice(at));
    return `<p style="font-size: 0.8em; opacity: 0.75; margin: 4px 0">${html}</p>\n`;
  };
}
