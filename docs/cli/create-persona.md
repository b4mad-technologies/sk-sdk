---
title: "Create a player persona"
summary: "Create a player persona for an authored actor body."
kind: guide
audience: [author]
quality: unverified
tags: [cli]
---

# Create a player persona

Once the DM has authored an actor body, create its PLAYER persona in one command:

```sh
sk player create workshop-player --body workshop/hero --operator-profile <author-profile>
sk --profile workshop-player scene
```

The existing operator profile supplies the world URL, database, and operator
credential. This works for local and hosted worlds. Publishing a local world
creates an AUTHOR profile. Use the profile name reported by your world plugin in
place of `<author-profile>`; list profiles with `sk config get-contexts`.

If an AUTHOR profile is selected with `sk config use-context`, the short form can
omit `--operator-profile`:

```sh
sk config use-context <author-profile>
sk player create workshop-player --body workshop/hero
```

The command says which context profile it used on stderr. It uses only that
selected AUTHOR context, without consulting environment connection overrides or
the last-used player profile. An explicit `--operator-profile` takes precedence.

`sk config create-player` is another spelling of the same operation:

```sh
sk config create-player workshop-player --body workshop/hero --operator-profile <author-profile>
```

Operator profiles support the normal credential references: file, environment
variable, inline value, or the `spacetime login` lookup when no reference is set.
The player profile stores the resolved world URL/database and its own new
credential reference; it never copies the operator credential or its reference.
`--operator-profile` is mutually exclusive with `--url`, `--db`, and
`--operator-credential-file`.

To supply the connection and operator credential file explicitly, use:

```sh
sk config create-player workshop-player \
  --url http://127.0.0.1:3000 --db workshop --body workshop/hero \
  --operator-credential-file /absolute/path/operator.token
```

Use `sk config create-author` to record an existing operator credential as an
AUTHOR persona. This writes a local profile; it does not connect or grant authority.
The credential file must already contain a bare bearer token, not a CLI config.

```sh
sk config create-author workshop-author \
  --url http://127.0.0.1:3000 --db workshop \
  --credential-file /absolute/path/operator.token
sk --profile workshop-author --live apply -k ./content
```

The operator credential must authenticate a publisher connection with the world's
operator authority to bind ordinary actors. A profile role label does not grant
that authority. Neither operation starts a node, creates a body, discovers a node
directory, or selects a current context. Explicit profile commands work outside a
git worktree. Environment connection settings do not retarget them.

The player command resolves the authored body to an actor, mints an identity,
persists its bearer privately, binds it as primary with person provenance,
then writes the persona profile. Only paths and non-secret identifiers are returned.
The result names `actor_id`, the actor the identity is bound to, and `body_id`,
the body it controls at creation; `sk seat held` gives the current one. They
can differ; PLAYER commands take the body:
`sk --profile workshop-player --actor <body_id> orient`.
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
