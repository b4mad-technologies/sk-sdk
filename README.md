# Spellkave SDK

For SDK integrators on the Spellkave team and in sibling repositories. Use
this checkout to build and test the TypeScript SDK, authoring tools, CLI and
player gateway. Start with Node 24.22.1 or later within Node 24 and pnpm 11.13.1.

## Build and test

Install from the lockfile, build the packages, and run the test suites. The
final command checks that the checkout can serve the CLI's validator help.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm --filter @spellkave/cli exec node bin/sk.js help validate
```

For tests with a live world, see the [test-lab guide](docs/guides/run-and-test/test-lab.md).
For workspace dependencies and entry points, see the [generated package map](docs/reference/packages.md).

## Documentation viewer

Open the [documentation start page](docs/README.md) or run
`scripts/docs-serve` from the checkout after installing dependencies.

Update the source of a generated reference page and run `pnpm docs:generate`.
Run `pnpm docs:check` to check generated output, links, names and TypeScript
examples. Run `pnpm docs:build` to build the viewer. The
[contract reference](docs/reference/contracts.md) links the shared schemas. The
[SDK npm workflow](.github/workflows/sdk-npm.yml) defines the package checks.

## Licence

The SDK uses [PolyForm Shield 1.0.0](LICENSE). See [NOTICE](NOTICE) for the
copyright notice and third-party attribution.

## Packaging

See the [package and release runbook](docs/maintainers/npm-releases.md).
