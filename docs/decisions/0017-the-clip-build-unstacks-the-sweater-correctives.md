---
title: "Decision 0017: The clip build unstacks the sweater's correctives"
kind: "decision"
audience: [contributor, maintainer, agent]
canonical_for: [decision_sweater_correctives]
requires: []
---

# Decision 0017: The clip build unstacks the sweater's correctives

## Context

Biscuit's sweater has five corrective shapes — one per shoulder, one per hip and one for
the belly — each driven by how far a bone has turned, so the fabric makes room for the
leg under it. `blender/src/rig.py`, the copied source that built the approved model,
describes each as one small bulge on its own side.

The approved `.blend` does not hold that. Every corrective was saved on top of all the
ones before it: the right shoulder's shape also carries the left shoulder's, the left
hip's carries both shoulders', and so on. Measured against the source's own formula, each
stored shape is the sum of every earlier stored shape plus its own, to seven decimal
places. So when her right foreleg swings, the left sleeve is pushed out as well; sitting,
her left sleeve stands out twice as far as her right; and the wider a gait swings the
forelegs, the more the sweater flares into fins on both flanks.

[Decision 0014](0014-this-repository-owns-its-animated-model.md) keeps the committed
`.blend` byte for byte, and the studio that owns the model has no ticket open for this.

## Decision

`blender/build_clips.py` subtracts the stack as it opens the approved file, before any
clip is keyed: each corrective is left holding the one shape its source describes. The
change is made in the derived copy `just model-clips` writes, so the clips, the exported
GLB and the fallback stills all see the same sweater, and the committed `.blend` and its
provenance hashes are untouched.

The build refuses to go on if taking the earlier shapes from a corrective leaves more
movement than it was saved with. That is what a shape saved on its own looks like, so a
model fixed upstream stops the build, and the cure then is to delete the repair.

## Consequences

**The served sweater differs from the approved file's.** Her seated and lying poses were
approved with the stacked shapes in them; with the repair her left sleeve sits where her
right one does. It is the shape the model's source asks for, but it is not the one the
maintainer looked at, so it goes to the maintainer's eye with the clips.

**The fork from the studio is one step wider.** The studio's viewer still shows the
stacked shapes. Until the model is rebuilt there, the same pose looks slightly different
in the two places.

**It is not the whole cure.** A corrective at full strength still pushes a sleeve out a
third of a unit, so a clip that turns the upper foreleg far from its bind pose still
widens the sweater. The clips keep that turn modest; refitting the shape is the model's.

## What would reopen this

A model rebuilt in the studio with each corrective saved from the basis, arriving here as
a new approved copy. The guard in the build fails on it, and this decision and the repair
are removed together. Ticket C02, the studio reconciliation, carries it as an open point.

## Related pages

- [Export the model](../how-to/export-the-model.md)
- [Author a clip](../how-to/author-a-clip.md)
- [Decision 0014: This repository owns its animated model](0014-this-repository-owns-its-animated-model.md)
