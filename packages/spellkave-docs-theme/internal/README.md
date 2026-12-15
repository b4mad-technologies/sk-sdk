# Internal page evidence model

This experiment has no package entry point, published declaration, runtime
consumer or connection to the current page/status renderer. Its record shape is
an implementation detail and is excluded from npm packaging.

Each version 1 record describes one edit, explicit review, build, example or
walkthrough. `source` and `sha256` identify the page and its exact bytes.
`versions` maps component names to exact releases or immutable source digests;
the complete map must match the evaluation target. Floating version selectors
are rejected. An omitted actor/date stays unknown; an edit does not imply a
review. `scope` distinguishes the whole page from selected steps.

A collector assigns stable event IDs and an unambiguous sequence. Dates are
optional canonical UTC timestamps, not the ordering mechanism. Evaluation sorts
by sequence, returns detached history in that order, and marks each entry's
current applicability. Previous text and version evidence stays in history but
cannot contribute to the current summary. A presentation layer can reverse the
history when displaying it.

Verification needs three successive qualifying walkthrough passes. Each must
cover the whole current page, report successful text and end-state checks,
assert independent execution, and identify an end-state proof. Distinct runs
also need distinct independent context and proof IDs. Repeated context/proof
assertions cannot increase the streak. An incomplete walkthrough interrupts it;
an intervening successful review, build or example adds no walkthrough credit.
Any current failed check clears the streak and yields a failed summary. A new
qualifying walkthrough begins recovery; three passes are needed again. The
failed event remains in history.

Repeated event imports collapse exactly. A repeated run may have a different
import event ID, sequence or date; the earliest import represents it. Its other
fields must agree. Conflicting reuse of IDs or event sequence throws rather than
producing a verification result. Missing records produce an unverified result;
malformed records/targets throw. Callers must treat validation errors as no
usable verification evidence.

The evaluator checks assertions, not their authenticity. A forged hash, claimed
independence or invented proof ID can satisfy structural validation. Trusted
collectors and provenance verification are required before relying on a result.
Opaque strings are not privacy guarantees: this module neither redacts secrets
nor checks publication permission. Any later public reader needs a separate
allowlist/projection for safe metadata and must not expose raw records or private
logs. Generated-page provenance, Git/CI collection and public presentation need
separate implementation; this model grants them no verification by inference.
