# Create personas for an explicit world

Use `sk config create-author` to record an existing operator credential as an
AUTHOR persona. This writes a local profile; it does not connect or grant authority.
The credential file must already contain a bare bearer token, not a CLI config.

```sh
sk config create-author workshop-author \
  --url http://127.0.0.1:3000 --db workshop \
  --credential-file /absolute/path/operator.token
sk --profile workshop-author --live apply -k ./content
```

Once the world contains an authored actor body, create its PLAYER persona:

```sh
sk config create-player workshop-player \
  --url http://127.0.0.1:3000 --db workshop --body workshop/hero \
  --operator-credential-file /absolute/path/operator.token
sk --profile workshop-player scene
```

The operator credential must authenticate a publisher connection with the world's
operator authority to bind ordinary actors. A profile role label does not grant
that authority. Neither command starts a node, creates a body, discovers a node
directory, or selects a current context. Both work outside a git worktree.
URL and database are explicit; environment connection settings do not retarget them.

The player command resolves the authored body to an actor, mints an identity,
persists its bearer privately, binds it as primary with person provenance,
then writes the persona profile. Only paths and non-secret identifiers are returned.
The credential is created exclusively with mode 0600, and flushed before binding;
new parent directories have mode 0700. Existing profiles or credential destinations
are refused before connecting. There is no overwrite or rotation option.

Profiles use the normal `config/profiles/<name>.toml` location under
`SPELLKAVE_HOME` (or the XDG Spellkave configuration directory). Player credentials
default to `state/personas/<name>/credential.token` under `SPELLKAVE_HOME` (or the
XDG Spellkave state directory). Use `--credential-file /absolute/path/player.token`
on `create-player` to choose another output location. On `create-author`, that flag
instead references an existing input file. A world manager can supply its chosen
output location without the CLI knowing its directory layout.

A confirmed binding refusal removes the new credential and writes no profile.
If binding acknowledgement is lost, the private credential is retained and the
command reports an unknown binding state. If profile writing fails after binding,
the credential is also retained. Its path appears in the error. Verify the binding,
then write a profile referencing that file, or delete the file and retry once safe.
The retained file blocks an accidental retry. A minted identity may remain unused
when a later step fails; identity minting and binding are not a transaction.
