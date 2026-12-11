---
title: "`RemoveItem` deletes a fully-consumed stack — it does not leave a zero-quantity row"
summary: "`RemoveItem`'s quantity split has two"
kind: repair
tags: [repair, troubleshooting, gotcha, RemoveItem, quantity, stack]
audience: author
---

# `RemoveItem` deletes a fully-consumed stack — it does not leave a zero-quantity row

(The worked example — an ammo-tracked ranged attack — was retired `spellkave-srd` content; the rule still holds.)

`RemoveItem`'s quantity split has two
branches: `current_quantity > requested_count` decrements in place, but
`current_quantity == requested_count` **deletes the entity outright**. A
consequence that draws down a stackable resource (ammunition, charges,
consumable reagents) to exactly zero leaves NO entity to read back —
`readItem`/`readEntity` returns `null`, not a row with `quantity: 0`. An
assertion written as "quantity drops to 0" after the last unit is consumed
will hang or misfire; assert "the item is now absent" instead (the
ammo-tracked ranged attack: 2 arrows, 2 shots, the second shot's
post-consumption read is `null`).

---

Related: start at `onramp`; search repairs with `sk docs --query "…"`.
