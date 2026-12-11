# Changelog

API changes of the published `@spellkave/*` packages. Tool contract changes
are recorded by `check-compat` (see
[contract compatibility](docs/maintainers/contract-compatibility.md)).

## Unreleased

### Breaking: the docs corpus moves to `@spellkave/author-tools/docs`

The served authoring docs are built from page front matter in
`@spellkave/author-tools`. These exports leave `@spellkave/world-manifest`
(root and `./tooling`) without a deprecated alias; import them from the new
browser-safe entry `@spellkave/author-tools/docs`:

| Removed from `@spellkave/world-manifest` | Import from `@spellkave/author-tools/docs` |
| --- | --- |
| `listAuthoringDocs` | `listAuthoringDocs` |
| `getAuthoringDoc` | `getAuthoringDoc` |
| `queryAuthoringDocs` | `queryAuthoringDocs` |
| `authoringDocMetadata` | `authoringDocMetadata` |
| `authoringCollectionMetadata` | `authoringCollectionMetadata` |
| `authoringDocSourcePath` | `authoringDocSourcePath` (now returns an installable specifier, see below) |
| `PLAYER_DOCS_COLLECTION_ID` | `PLAYER_DOCS_COLLECTION_ID` |
| `authoringCorpusRevision` | `authoringCorpusRevision` |
| `DOC_LINK_LIMIT`, `DOC_LINK_BYTES` | `DOC_LINK_LIMIT`, `DOC_LINK_BYTES` |

`@spellkave/author-tools` drops `excerptDocBody` and `DOC_EXCERPT_CHARS`: a
search hit carries the page summary, not a body excerpt.

- `authoringDocSourcePath(id)` returns a specifier to resolve, such as
  `@spellkave/author-tools/docs/first-place.md`,
  `@spellkave/world-manifest/docs/dm-oversight.md` or, for a server page, the
  file in `@spellkave/bindings/docs/client/`. It is `undefined` for guides kept
  only in the repository. It used to return a path relative to
  `@spellkave/world-manifest/docs/`.
- `@spellkave/world-manifest` adds no new export for docs. Its
  `AuthoringDocKind` gains `overview`, `recipe`, `pattern` and `tutorial`.
- The tool pages (first-place, the onramp README and twelve others) ship in
  `@spellkave/author-tools` under `docs/`, readable through the
  `@spellkave/author-tools/docs/*` export.
