---
title: "@spellkave/author-tools/node"
summary: "Compose Node filesystem, credential, raster and telemetry adapters for authoring tools."
kind: guide
audience: [developer]
quality: unverified
tags: [authoring]
---

# `@spellkave/author-tools/node`

Node-only implementations of the narrow filesystem/path, local credential,
raster-output, and host-telemetry ports exported by `@spellkave/tool-contracts/runtime`.
It is an opt-in host adapter, never a browser dependency.

Browser hosts compose `@spellkave/tool-contracts/runtime` without these ports. A
capability-bound definition is omitted from a role roster; if a host binds one
directly anyway, execution fails before its body runs with
`ToolCapabilityUnavailableError` (`code: "tool_capability_unavailable"`).
No conditional Node import or gameplay fallback is attempted.
