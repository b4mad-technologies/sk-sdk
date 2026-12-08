# @spellkave/test-lab

Test helpers for TypeScript clients that exercise the Spellkave world API.
The package tests run offline, without a Spellkave server or recorded fixtures.
End-to-end tests run outside sk-sdk.
Use `connectTestWorld` for test connections, `scene` for prefixed test data,
and the helpers in `patterns.ts` to record before-and-after state.

```sh
npm install -D @spellkave/test-lab
```

[Guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/guides/run-and-test/test-lab.md) · [API reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/test-lab.md)
