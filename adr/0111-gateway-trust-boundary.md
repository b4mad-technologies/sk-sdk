---
title: "ADR-0111: Explicit Gateway Trust Boundary"
summary: "Make the hosted player gateway trust boundary explicit."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

# ADR-0111: Explicit Gateway Trust Boundary

**Status:** Active
**Date:** 2026-08-26
**Author:** @durandom (operator-directed; drafted by implementation agent)
**Work Item:** Bead `sk-jay0.6.15.14.1`
**Amends:** ADR-0102
**Moved from:** sk-server ADR-0111 on 2026-11-29

---

## Context

The hosted PLAYER MCP gateway has inherited Triton's network-namespace trust
boundary: it binds only `127.0.0.1:8080` and connects only to
`http://127.0.0.1:3000`. Those runtime checks ensure that only the co-located
Cloudflare connector can reach the gateway and that the gateway can reach only
its co-located SpacetimeDB host.

The phobos Kubernetes deployment will separate SpacetimeDB, the gateway, the
Account API, and cloudflared into independently scheduled workloads. Loopback
addresses cannot connect those pods. Kubernetes can preserve the same trust
properties through Service selectors and namespace-scoped NetworkPolicies, but
the gateway must distinguish that deployment boundary from an accidental
relaxation of the Triton defaults. This refines ADR-0102 D-5's Cloudflare edge
without changing its requirement that token validation remain in the gateway.

## Decision

### D-1: The gateway names its trust boundary

`SPELLKAVE_MCP_TRUST_BOUNDARY` will select one of two modes:

- `loopback` is the default and preserves the existing runtime contract byte
  for byte: listen host `127.0.0.1`, listen port `8080`, and world URL
  `http://127.0.0.1:3000`, including the existing validation errors.
- `network-policy` is an explicit deployment opt-in. An unset value will never
  infer this mode from another environment variable or from the host platform.

### D-2: Kubernetes enforces the network-policy mode

In `network-policy` mode, the gateway may bind a non-loopback host and use an
absolute `http://` or `https://` world URL. The phobos deployment will enforce
the boundary with the `world` Service's selector plus the `default-deny`,
`world-ingress`, and `egress-to-world` NetworkPolicies defined in
`infra/phobos-player-mcp/workloads.ts`. When the workloads are separated, those
policies will admit world port 3000 only from the gateway, Account API, and NPC
host selectors; a gateway Service and its ingress policy will admit port 8080
only from the cloudflared selector.

Selecting `network-policy` without those Service selectors and NetworkPolicies
is a deployment error. The runtime mode is permission to rely on that external
boundary, not an implementation of the boundary itself.

### D-3: The gateway port remains fixed

`SPELLKAVE_MCP_LISTEN_PORT` will remain fixed at `8080` in both modes, with the
existing validation error. Service and probe wiring therefore retain one
stable target port.

### D-4: Startup reports the selected boundary

The resolved runtime configuration will expose the mode, and the gateway will
include it in its single startup-ready log line. An operator can therefore see
which boundary a running process believes is enforcing isolation.

### D-5: Other security semantics do not change

`SPELLKAVE_MCP_TRUST_FORWARDED_HEADERS` remains an independent, explicit
setting. The new mode does not trust proxy headers, weaken canonical-origin or
OAuth validation, expose operator surfaces, permit a URL scheme other than
HTTP(S), or change ADR-0102's rule that Cloudflare performs edge routing while
the gateway validates tokens.

This is deployment-policy vocabulary only. It does not add or alter a
world-interaction kernel primitive, reducer, closed enum, manifest field, or
DSL surface, so the K-rule change process in
`openspec/specs/world-interaction-kernel/architecture.md` section 17 is not
invoked.

## Rationale

An explicit mode makes the enforcing mechanism reviewable. Loopback remains a
safe default for local and Triton deployments, while Kubernetes must opt into
the more permissive bind and destination configuration only when its network
policy layer supplies the equivalent isolation. Keeping the port fixed limits
the new configuration surface and avoids unnecessary Service drift.

## Consequences

### Positive

- Stateless gateway, API, and connector workloads can leave the world
  StatefulSet without silently weakening the gateway boundary.
- Existing local and Triton configuration behaves exactly as before when the
  new variable is absent.
- Startup logs make boundary selection observable.

### Negative

- Correctness in `network-policy` mode depends on deployment resources outside
  the gateway process.
- Operators must keep workload selectors, Services, and NetworkPolicies aligned
  with the configured hosts and URLs.

### Known Gaps

- **G-1:** The phobos workload separation and corresponding Service and
  NetworkPolicy changes belong to bead `sk-jay0.6.15.14.2`; this ADR and runtime
  opt-in do not apply that stack change.

## Alternatives Considered

### Alternative A: Remove the loopback checks unconditionally

Rejected. Any environment typo could then expose the gateway or route it to an
unowned world without demonstrating an equivalent trust boundary.

### Alternative B: Infer Kubernetes from hostnames or platform variables

Rejected. Inference makes the security decision implicit and couples runtime
validation to deployment naming conventions.

### Alternative C: Keep every process in the world StatefulSet

Rejected. It preserves loopback isolation but couples independent stateless
services to SpacetimeDB scheduling, rollout, and restart behavior.

### Alternative D: Make the listen port configurable in network-policy mode

Rejected. Separating network namespaces requires configurable addresses, not a
new port; changing it adds Service and probe complexity without strengthening
the boundary.

## References

- [ADR-0102: Hosted Identity, In-World Seats, Persistent Worlds, Cloudflare Edge](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0102-hosted-identity-seats-and-edge.md)
- [`infra/phobos-player-mcp/workloads.ts`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/infra/phobos-player-mcp/workloads.ts)
- [`packages/spellkave-mcp/src/runtime.ts`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/packages/spellkave-mcp/src/runtime.ts)
- [World-interaction kernel K-rule discipline, section 17](https://github.com/b4mad-technologies/sk-server/blob/main/specs/world-interaction-kernel/architecture.md#17-change-control-contract)
