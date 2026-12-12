# @spellkave/docs-theme

Shared Spellkave VitePress chrome and build helpers. Requires Node 24, VitePress
1.6 and Vue 3.5. VitePress and Vue are peers; the package has no runtime dependencies.

Published with the SDK release at the shared release version:

```sh
pnpm add -D @spellkave/docs-theme@X.Y.Z
```

For testing changes before release, use the release packer's reviewed tarball.
See [npm releases](../../docs/maintainers/npm-releases.md#docs-theme).

In `.vitepress/theme/index.mjs`:

```js
export { default } from '@spellkave/docs-theme';
```

In `.vitepress/config.mjs`, supply the site's identity, public visibility, repository
URL and metadata from its existing parser. Resolve the build once, so the footer,
Status and corpus share the same revision and UTC timestamp:

```js
import {
  buildInfo, createCorpus, docsConfig,
} from '@spellkave/docs-theme/build';

const root = process.cwd();
const build = buildInfo(root);
const corpus = createCorpus({
  root, site: 'content', repository: 'https://github.com/example/content', build,
  metadata: {}, // source path -> parsed metadata and evidence-derived quality
  additional: [], // Markdown paths prepared from pinned packages
});
const shared = docsConfig({
  root, site: 'content', name: 'Content', isPublic: true,
  repository: corpus.repository, build,
  status: { corpus },
  sidebar: [{ text: 'Guides', items: [{ text: 'Getting started', link: '/guide' }] }],
});
export default {
  ...shared,
  themeConfig: {
    ...shared.themeConfig,
    nav: [{ text: 'Home', link: '/' }, ...shared.themeConfig.nav],
    search: { provider: 'local' },
  },
};
```

`status.md` is reserved for the generated Status page. For VitePress routing,
keep this exact component frame (an optional `title: Documentation status`
front matter block and CRLF line endings are also accepted):

```md
# Documentation status

<DocsStatus />
```

The SDK's tracked `status.md` is this frame. It is omitted from file inventory
and replaced by generated plain Markdown in the corpus, never copied to raw
output. Any other repository content at root `status.md`, even untracked, fails
the build with a reserved-source error. Nested paths such as `docs/status.md`
remain ordinary pages.
The theme registers that component. When extending the theme's enhanceApp, call
its existing hook too. Compose `transformHtml` and buildEnd with existing hooks;
the shared HTML transform retains server-rendered chrome on VitePress 1.x 404s.
Preserve `shared.vite.ssr.noExternal` when composing Vite settings: it compiles
the installed package's Vue components during server rendering.

`docsConfig` supplies the title, filtered site bar, build footer, Status nav item
and Status frame. Its page transform attaches the frame only to the Status page's
front matter; keep that transform when composing config hooks. The frame is not
stored in the global theme configuration. The consuming site retains its nav, search and sidebar. The
package keeps sidebar entries on one line with an ellipsis and full titles on hover.
Pass the site's sidebar to `docsConfig({ sidebar, ... })` and retain
`shared.themeConfig.sidebar` when composing the config. Labels are treated as
plain text and escaped in both the title attribute and visible text. Nested
items, sidebar arrays and path maps (including `base`/`items` groups) are supported.
The package's site inventory is exported from `@spellkave/docs-theme/sites`.

`buildInfo` prefers a valid `WORKERS_CI_COMMIT_SHA`, then `git rev-parse HEAD`.
It returns `revision`, `dateTime` (ISO UTC) and `dateLabel`. Revision resolution runs
in Node during the build. An unavailable revision is empty; corpus generation
requires a valid 40-hex revision and fails rather than inventing one.

`createCorpus` inventories every git-tracked Markdown file except the reserved Status frame,
plus `additional` paths relative to `root`. Raw bytes come from the prepared
working tree, including front matter. `writeCorpus` writes `/corpus.json` and
`/raw/<source>` alongside the HTML. The corpus contains `site`, `repository`,
`revision`, `built`, and `pages`. Each page has `path`, `source`, `raw`, `group`,
`title`, `summary`, `kind`, `audience`, `quality`, `tags`, `generated`, `updated`
and the raw bytes' `sha256`. Supply `route(source)` for site-specific rewrites.
Keep the working tree unchanged between inventory and writing artifacts.

For pages with no repository file, pass `extraPages` to both `createCorpus` and
`writeCorpus`: each entry has `source`, `content` (a string or UTF-8 bytes), optional
`path` and `metadata`. Duplicate sources, including collisions with tracked or
pinned files, fail. The digest covers the exact supplied bytes; writing verifies
it again. This input does not expand which repository files are published.

`docsConfig` adds Status automatically to `status.corpus` (or creates a corpus
when none is supplied), returns the completed inventory as `shared.corpus`, and
writes it through `shared.buildEnd({ outDir })`. Preserve or compose that hook.
Both HTML and `/raw/status.md` use the completed inventory, including Status
itself in page counts. The Status entry has path `/status`, source `status.md`,
kind `status`, group "Status", generated `true`, audience `["developer", "agent"]`
and quality `unverified`: it is a build snapshot for maintainers and agents,
not a claim that its supplied evidence passed. Missing update dates stay `null`.
The corpus JSON fields and CLI exit codes are unchanged; agents now see a
Status entry with this metadata in list/search/read results.

Core metadata is a nonempty `title`, `summary`, `kind`, `group`, nonempty
`audience` array and `tags` array. The repository may derive grouping and quality
from its existing evidence. Missing core metadata produces build-only quality
`undeclared`; source files are never modified. Complete metadata without a quality
verdict defaults to `unverified`. Missing update dates are `null`.

Status always shows Build, Release, Units, Tests, Pages and Checks. Pass
`branch`, `release` (last tag, tag date, commits on main since), `units` (package
versions), `tests` (counts by tier) and `checks` (commands and results) in `status`.
A missing section or value explicitly says “Cannot fill”. Pages groups counts by
group and quality, counts generated and hand-written pages, and lists undeclared
sources. The optional `beads` data hook is rendered only when `isPublic` is false.
The repository supplies facts and decides which checks have actually run.

Check data with a `Revision` different from the build revision is labeled stale,
with the recorded result shown separately. Invalidate previous check evidence when
a check starts so a failed or interrupted run cannot retain a passing report.

## Static site indexes

`@spellkave/docs-theme/index-page` works without VitePress or Vue at runtime:

```js
import { sites } from '@spellkave/docs-theme/sites';
import { writeIndexPage, checkPublicIndex } from '@spellkave/docs-theme/index-page';

writeIndexPage(outDir, { sites, variant: 'public', build });
checkPublicIndex(outDir, sites);
```

Use a clean dedicated output directory. `variant: 'public'` filters to public
sites; `variant: 'all'` includes the full inventory. `renderIndexPage` returns
an asset map instead of writing it. Both variants include static HTML, a 404
page, minimal CSS, and the same revision and UTC build date footer. The public
scan rejects private identifiers, labels, and hostnames in every file and path.
See [index Workers setup](../../docs/maintainers/docs-index.md).
