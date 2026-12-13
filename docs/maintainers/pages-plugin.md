---
title: "Current repository pages"
summary: "Read current repository documentation through the sk pages plugin."
kind: guide
audience: [maintainer, agent]
quality: unverified
tags: [documentation]
---

# Current repository pages

`sk docs` reads the packaged corpus of the installed version, for authors and
players. `sk pages` reads the state of main of each repository, for agents working
on it. Its freshness is the published build's `revision` and `built` timestamp;
it does not query GitHub or prove that a deployment has caught up with main.

## Installation and configuration

The plugin ships inside `@spellkave/cli`, without a new dependency. It is opt-in:
network docs discovery and operator credentials are agent workspace choices,
while the default CLI remains usable offline with its packaged docs. Following
[the packed CLI guide](packed-cli.md), add this entry to your installation's
manifest (preserve its existing entries):

```json
{ "sk": { "plugins": [{ "package": "@spellkave/cli/pages", "group": "pages" }] } }
```

The manifest must resolve the installed CLI package. The standalone runtime bundle
has no plugin loader; use the installed CLI launcher for plugins.

`sk help config` lists `pages.<site>.url` and `pages.<site>.checkout`. Site IDs are
sdk, content, sites, games (public) and server, npc-host, operations,
meta (private). Default URLs are `https://<site>.docs.spellkave.com/`. URL config
overrides this default; private remote URL settings require global user config.

```sh
sk pages list --site sdk
sk pages list --site sdk --group guides --kind guide --quality verified
sk pages search 'manifest validation' --site sdk
sk pages search 'manifest validation' --all
sk pages read sdk:guide-path
sk pages status
```

`list` and `search` default to sdk; `status` defaults to every site. List filters
accept values and combine with AND. Queries score title, summary, tags and body
matches, with verified pages first at equal score, then evidence labels `tested`
and `origin`. Pages are fetched lazily during
search; list and status read only the corpus. No disk cache is maintained.

For an offline build, point to the **built output directory**, containing
`corpus.json` and `raw/`, rather than the repository source tree:

```sh
sk pages read sdk:guide-path --checkout /path/to/built-output
sk config set --project pages.sdk.checkout /path/to/built-output
```

Precedence is `--checkout`, site checkout config, site URL config, default URL.
A checkout is a local filesystem read and needs no Cloudflare credential, including
for a private site. `--all` cannot be combined with `--site` or `--checkout`;
status with `--checkout` requires `--site`. Checkouts must stay within the output
root, including symlink targets. The opened file is checked again for path and
file identity changes before reading. Relative configured checkouts resolve from
the directory containing the config file, including when invoked from a nested
directory. Relative `--checkout` arguments resolve from the invocation directory.
No build is started by the plugin.

## Private remote sites

The owner-approved credential source is the process environment supplied by an
operator tool: `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`. Both must be
present and nonempty together; otherwise the private site is refused with a
message naming the variables, never their values. They are sent only as
`CF-Access-Client-Id` and `CF-Access-Client-Secret` headers. Credential values are
never logged or printed and are not accepted in argv or config. There is no
credential-file option or fallback.

Private-site URLs must come from global user config or the built-in default.
Any project URL override refuses that site's remote access before a request,
including when a global value exists. `SPELLKAVE_HOME` and `XDG_CONFIG_HOME`
select where the global config lives. A repository-provided environment, such as
an `.envrc` changing these variables, also changes which file is trusted for the
private-site URL and therefore where operator credentials can be sent. Do not
run `sk pages` for private sites under an untrusted repository environment; use a
trusted environment and config location.

HTTPS only; redirects, authorization failures and login HTML are refused, with
no forwarded credentials or response body in errors. Hostname changes require
updating the configured URL, including redirects on public sites. Raw Markdown
may begin with HTML syntax; raw responses are classified as login HTML by their
Content-Type, rather than the Markdown body prefix. Corpus JSON additionally
rejects a login HTML body prefix even with a misleading Content-Type.

## Output and limits

Every verb defaults to text; `--format json` (alias `jsonl`) or `toon` selects the
existing CLI structured encoder. Text read preserves Markdown and front matter,
while removing C0/C1 terminal controls except newline and tab from every text
projection. Structured output preserves the original strings.
Raw bytes must match the corpus SHA-256 before read or search uses a body. UTF-8 is
required. Corpus size is bounded to 2 MiB per site, raw pages to 1 MiB each, search
raw bytes to 8 MiB total per invocation; each HTTPS request times out after 15s.
Skipped or unvisited pages set `truncated: true`. Oversized pages are recorded in
`skipped` with their id, code and message; search continues with later pages and
sites while the total body budget remains. Size checks that reject a body before
reading it consume no body budget; partial reads consume their bounded allowance.
Results already found are retained. Corpus shape and relative file paths are
checked before any raw reads.

The plugin output port adds optional `OutputSink.rawHuman(text)` for verbatim
text; existing sinks remain valid, with `hint` as a fallback.

New records (owner-tier API):

| Record kind | Fields |
| --- | --- |
| `pages_list` | `site`, `revision`, `pages` |
| `pages_search` | `hits`, `errors`, `skipped`, `bytes`, `truncated` |
| `pages_read` | `page`, `revision`, `sha256`, `markdown` |
| `pages_status` | `sites` |

Page rows contain `id` (`site:path`), `site`, `path`, `title`, `group`, `kind`,
`quality`. Search hits add `score`, `summary`, `tags`. Reachable status rows contain
`site`, `reachability`, `revision`, `built`, `pages` (count), `quality` (counts).
Failed status rows and cross-site search errors contain `site`, `code`, `message`;
status adds `reachability` (`refused` or `unreachable`). Error codes are `refused`,
`unreachable`, `invalid_corpus`, `integrity`, `limit`, `missing`.

Single-site failures use the existing typed operation error projection and exit 1;
no raw body is returned on integrity failure. Status and `search --all` return
exit 0 for partial success, retaining per-site failures. If no site succeeds,
they return the usual `kind: error` record with exit 1, retaining per-site results
under `details` (the site rows for status, or hits/errors/skipped/bytes/truncated
for search). Usage and configuration failures carry usage scope; transport,
integrity, limits and malformed remote data carry infra scope. Both scopes use
exit 1 in the shared CLI ladder. Error rendering cannot change classification or
status. Callers must inspect the diagnostics.
Argument errors retain the shared CLI exit behavior. Existing outputs and exits
are unchanged; `spellkave_docs` help metadata changes across CLI, MCP and Pi.

The plugin uses `definePlugin`/`operationVerb`, following the in-repository operation
plugin examples. All validation, transport policy, search and status behavior lives
in shared operation bodies; a separate Node adapter handles byte-limited file reads,
fetch and hashing. MCP and Pi currently expose registry tools, not CLI manifest
plugins, so these four plugin verbs are CLI-only. No separate MCP/Pi implementation
or divergent behavior is added. Their existing docs tool receives the same help
change through its shared declaration.
