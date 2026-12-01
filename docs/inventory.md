# Documentation inventory

## Existing docs folders

| Folder | Markdown pages | Other files |
| --- | ---: | ---: |
| `packages/spellkave-agent-observability/docs` | 1 | 0 |
| `packages/spellkave-behaviour/src/docs` | 0 | 11 |
| `packages/spellkave-cli/docs` | 6 | 2 |
| `packages/spellkave-gateway-identity/docs` | 2 | 0 |
| `packages/spellkave-mcp/docs` | 2 | 0 |
| `packages/spellkave-tool-authoring/docs` | 1 | 0 |
| `packages/spellkave-tool-player/docs` | 3 | 1 |
| `packages/spellkave-world-author/docs` | 122 | 27 |

The behaviour package’s `src/docs` directory contains the TypeScript implementation of its docs tooling.

## Existing READMEs

- [README.md](../README.md)
- [adr/README.md](../adr/README.md)
- [packages/spellkave-behaviour/README.md](../packages/spellkave-behaviour/README.md)
- [packages/spellkave-cli/README.md](../packages/spellkave-cli/README.md)
- [packages/spellkave-gateway-identity/README.md](../packages/spellkave-gateway-identity/README.md)
- [packages/spellkave-mcp/README.md](../packages/spellkave-mcp/README.md)
- [packages/spellkave-mcp/static/fonts/README.md](../packages/spellkave-mcp/static/fonts/README.md)
- [packages/spellkave-sdk/README.md](../packages/spellkave-sdk/README.md)
- [packages/spellkave-sdk/src/__tests__/fixtures/README.md](../packages/spellkave-sdk/src/__tests__/fixtures/README.md)
- [packages/spellkave-session-node-tests/README.md](../packages/spellkave-session-node-tests/README.md)
- [packages/spellkave-test-lab/README.md](../packages/spellkave-test-lab/README.md)
- [packages/spellkave-tool-authoring/README.md](../packages/spellkave-tool-authoring/README.md)
- [packages/spellkave-tool-node/README.md](../packages/spellkave-tool-node/README.md)
- [packages/spellkave-tool-player/README.md](../packages/spellkave-tool-player/README.md)
- [packages/spellkave-world-author/README.md](../packages/spellkave-world-author/README.md)
- [packages/spellkave-world-author/docs/README.md](../packages/spellkave-world-author/docs/README.md)
- [packages/spellkave-world-map/README.md](../packages/spellkave-world-map/README.md)

## npm packages and exports

The npm packing script selects the published packages from `scripts/lib/sdk-npm-packages.mjs`. All workspace manifests use `private: true`, which the packing script removes from staged public manifests.

| Package | Published by SDK CI | Export keys |
| --- | --- | --- |
| `@spellkave/agent-observability` | Yes | `.`, `./resource`, `./node` |
| `@spellkave/behaviour` | No | `./endpoint`, `./cli`, `./narrate`, `./steps`, `./setup`, `./vitest`, `./docs`, `./world`, `./git-env` |
| `@spellkave/cli` | No | `.` |
| `@spellkave/cli-plugin` | No | `.` |
| `@spellkave/gateway-identity` | No | `.` |
| `@spellkave/player-mcp` | No | `.` |
| `@spellkave/sdk` | Yes | `.`, `./readers`, `./schema-surface`, `./replay`, `./actor-control`, `./profiles`, `./node`, `./world-events`, `./environment-state` |
| `@spellkave/session` | Yes | `.`, `./node`, `./node/observability`, `./player-tools`, `./authoring` |
| `@spellkave/session-node-tests` | No | None |
| `@spellkave/test-lab` | No | `.`, `./environment-ownership-fixture`, `./privileged-acts-fixture`, `./seal-break-evidence`, `./seal-break-fixture`, `./lanes`, `./reporter`, `./vitest-setup` |
| `@spellkave/tool-agent-adapter` | No | `.` |
| `@spellkave/tool-authoring` | Yes | `.`, `./browser` |
| `@spellkave/tool-contracts` | Yes | `.`, `./schemas`, `./roster`, `./metadata`, `./contract-guard`, `./snapshot-storage` |
| `@spellkave/tool-node` | Yes | `.`, `./authoring` |
| `@spellkave/tool-player` | Yes | `.` |
| `@spellkave/tool-runtime` | Yes | `.` |
| `@spellkave/world-author` | Yes | `./npc-dm-documents`, `./npc-dm-presentation`, `./npc-dm-srd`, `./npc-quests`, `./npc-kinds`, `./corpus`, `.`, `./browser`, `./tooling`, `./tooling-browser`, `./observation-tokens`, `./docs/*` |
| `@spellkave/world-events` | Yes | `.` |
| `@spellkave/world-map` | Yes | `.`, `./tiles`, `./svg`, `./node`, `./node/terminal`, `./cli` |

The website consumes authoring content from the published `@spellkave/world-author/docs` tree, including `docs/patterns`. The workspace package includes `docs` in its published files and exposes the `./docs/*` asset export.
