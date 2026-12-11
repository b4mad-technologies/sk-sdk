// Publication facts come from the packaged corpus, never from a second page list.
export function publicationBanners(markdown, unverifiedSources) {
  markdown.core.ruler.push("publication", (state) => {
    if (!unverifiedSources.has(state.env.relativePath)) return;
    const token = new state.Token("html_block", "", 0);
    token.content = '<div class="warning custom-block" role="note"><p>Not yet verified against the current world; may be wrong.</p></div>\n';
    state.tokens.unshift(token);
  });
}
