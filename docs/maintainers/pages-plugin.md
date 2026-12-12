# Current repository pages

`sk docs` reads the packaged corpus of the installed version, for authors and
players. `sk pages` reads the state of main of each repository, for agents working
on it. Its freshness is the published build's `revision` and `built` timestamp;
it does not query GitHub or prove that a deployment has caught up with main.

## Installation and configuration

The plugin ships inside `@spellkave/cli`, without a new dependency. It is opt-in:
network docs discovery and local service-token access are agent workspace choices,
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
overrides this default; private remote URL settings require global user config. During the SDK hostname migration, for example:

```sh
sk config set --project pages.sdk.url https://sdk-docs.spellkave.com/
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

The owner chooses where to keep service tokens. The reversible implementation
accepts a per-site `pages.<site>.access-token-file` path; the plugin neither creates
nor relocates credentials. Prefer a file under the private directory shown by
`sk config path`. Its JSON shape is:

```json
{ "client_id": "<service client id>", "client_secret": "<service client secret>" }
```

Create it privately (mode `0600`) and configure only its path in global user
config. Both private-site URL and token-file settings must come from global
config. Any project override of either setting refuses that site's remote access
before reading or sending a token, including when a global value exists. Relative
token-file paths resolve from the global config file directory.
Never put token values in config, argv, manifests or version control. The plugin
refuses symlinks, non-regular files, files owned by another user, group/other access,
and oversized or malformed tokens. Headers are `CF-Access-Client-Id` and
`CF-Access-Client-Secret`. Missing tokens refuse private remote access before any
request. HTTPS only; redirects, authorization failures and login HTML are refused,
with no forwarded credentials or response body in errors. Hostname changes require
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
they return exit 1 with all errors retained, plus `ok: false` and a message in
the same record shape. Callers must inspect those fields.
Argument errors retain the shared CLI exit behavior. Existing outputs and exits
are unchanged; `spellkave_docs` help metadata changes across CLI, MCP and Pi.

The plugin uses `definePlugin`/`operationVerb`, following the in-repository operation
plugin examples. All validation, transport policy, search and status behavior lives
in shared operation bodies; a separate Node adapter handles byte-limited file reads,
fetch and hashing. MCP and Pi currently expose registry tools, not CLI manifest
plugins, so these four plugin verbs are CLI-only. No separate MCP/Pi implementation
or divergent behavior is added. Their existing docs tool receives the same help
change through its shared declaration.
