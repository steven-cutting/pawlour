---
title: "Author a clip"
kind: "how-to"
audience: [contributor, maintainer, agent]
canonical_for: [clip_authoring]
requires: []
---

# Author a clip

Every animation Biscuit plays is a Python script under `blender/clips/` that keyframes
the approved rig. There is no pose tweening in the browser: a clip is authored in
Blender, reviewed on a contact sheet, and exported with the model. This page is how to
write or change one.

## The shape of a clip

One file per clip, named after the clip with the dot as an underscore
(`blender/clips/idle_sit.py` is `idle.sit`). It declares what the rest of the pipeline
needs to know about the clip, and one function that keyframes it:

```python
from _keys import begin, endpoints, finish, key_bone

NAME = "idle.sit"   # the clip's name, as the runtime asks for it
LOOP = True
FRAMES = 120        # samples at 30 fps; the clip lasts (FRAMES - 1) / 30 seconds


def build(rig, start):
    begin(rig, NAME, "sitting", start, FRAMES)
    endpoints(rig, start, FRAMES, all_ik=True)
    ...
    return finish(rig, start)
```

`build` creates an Action named `NAME`, keyframes it from frame `start`, pushes it as a
strip on an NLA track of the same name, and returns the first free frame after it.
`blender/clips/_keys.py` holds the shared helpers — applying a preset pose, keying a bone
as an offset from it, planting and stepping paws, easing — and `build_clips.py` skips any
file whose name starts with `_`.

## What a clip declares

The script is the only place a clip is described. The clip checks, the exporter, the
clip table and the model check all learn a clip's name, length, loop, travel and paw
contacts from these upper-case names, and nothing else lists the clips.

| Literal | Type | Meaning | When absent |
| --- | --- | --- | --- |
| `NAME` | string | the clip's name: lower-case letters, with at most one dot | required |
| `LOOP` | `True` or `False` | whether the clip repeats | required |
| `FRAMES` | integer | the clip's event frames run `0..FRAMES`; it lasts `(FRAMES - 1) / 30` seconds | required |
| `STRIDE` | decimal | model units of floor the runtime carries her forward per cycle | `0` |
| `TURN` | signed decimal | degrees the runtime yaws her per cycle about the root, positive to her left: anticlockwise seen from above | `0` |
| `LOOP_FROM` | number | the event frame where the loop body starts. The clip plays `0..FRAMES` once, then repeats `LOOP_FROM..FRAMES`. Only with `LOOP = True` | `0` |
| `MARKS` | dict | named event frames the runtime reads, as `{"takeoff": 10, "landing": 22}` | `{}` |
| `AIR` | dict | for each paw that leaves the floor, the event-frame intervals `(lift, land)` it spends off it, as `{"front.L": ((8, 22),), "hind.R": ((10, 24), (30, 33))}` | `{}` |

Event frames are the frame numbers `build` keys on: frame `f` falls at `f / FRAMES` of
the clip.

Each is a **literal that starts on its own line**. The Node tools and the Python tools
read them by the same regular expressions and neither runs the script, so a name
assigned an expression, a call or a second time is refused, not guessed at, and so is
any other line that starts with one of these names. A dict may span lines and carry
comments, though no comment inside it may hold a `}`. Keep the forms the table shows:
double-quoted strings, plain decimals such as `0.5` and never `.5`, `+1` or `1e0`, and
tuples of `(lift, land)` pairs in `AIR`.

`AIR` names the paws `front.L`, `front.R`, `hind.L` and `hind.R`. A paw it does not name
is planted for the whole clip. Its intervals are in order, satisfy
`0 <= lift < land <= FRAMES`, and never wrap: a flight that crosses a loop's seam is
written as two intervals, one ending at `FRAMES` and one starting at `0`.

## The rules

- **Authored in place.** No clip moves `root` along the floor or turns it. `walk` bobs
  `root` vertically and cycles the legs; the runtime moves her. A clip's forward travel
  per cycle is its `STRIDE`, in model units, and its turn per cycle is its `TURN`, in
  degrees; the runtime scales the one and applies the other so the feet do not slide.
- **Paws are planted unless the clip says otherwise.** Outside its `AIR` intervals a paw
  has its whole sole on the floor, level, and still. Still means still in the room: by
  fraction `c` of the clip the runtime has carried her `STRIDE * c` forward and yawed her
  `TURN * c` about the root's origin, so a planted paw of a clip that travels or turns
  moves the opposite way in the clip, exactly as much. In a loop that travels or turns, a
  paw planted at the last frame stays planted through the seam. No sole ever goes below
  the floor, in the air or out of it.
- **Start and end on the approved poses.** `idle.stand`, `walk`, `turn.left`,
  `turn.right`, `jump`, `drink`, `eat`, `play` and `pet` start from `standing`; `idle.sit` from `sitting`; `sleep` from `lying`. `sit`
  goes standing to sitting and `lie` sitting to lying; the runtime plays them in reverse
  to stand up. Clip-level limb corrections are allowed so the soles rest on the ground;
  the pose files themselves never change.
- **IK is allowed, and is baked.** A clip may turn on a paw's `IK influence` and key its
  target. Every clip keys every paw's influence on its own first and last frame, so no
  clip inherits a value another left behind. The export bakes the result into the deform
  bones.
- **Loops loop.** A clip with `LOOP = True` has identical frames at `LOOP_FROM` and at
  `FRAMES`: the first and the last, unless it declares an intro. A clip with an intro
  still starts on its approved pose at frame 0.
- **`pet` is additive.** It moves only `neck`, `head`, `tail.1`, `ear.1.L` and `ear.1.R`
  and holds every other bone at the preset, so the runtime can layer it over whatever is
  playing. Keep any lean above the legs: a lean through the spine drags planted feet.
- **Leave the sweater alone.** Its corrective shape keys are driven by the bones, and
  the exporter bakes them. No clip keyframes a shape key.
- **Leave what swings to the runtime.** No clip keys an ear or `tail.2` to `tail.7`:
  they hang on springs in the runtime and follow whatever the clip does to her head and
  the root of her tail. `tail.1` is keyed for carriage only, and `pet` alone may key
  `ear.1`. Breathing, the look toward a tap, the wag and the flick of an ear are the
  runtime's too, so no clip breathes, wags or flicks an ear, and a clip moves her head
  only as part of what it shows her doing: the glance up from her food, the shake of
  the rope.
- **The gait is one set.** `walk`, `turn.left` and `turn.right` are blended in step, a
  stride of one against a stride of another: they have the same `FRAMES` and the same
  `AIR`, and `turn.right` turns as far as `turn.left` the other way. The runtime
  refuses a set whose lengths differ or whose turns are not mirrored, and the walk's
  and the turns' own builds refuse an `AIR` that is not the footfalls they key.
- **`jump` is stretched over a real arc.** It is authored in place, with `takeoff` and
  `landing` in `MARKS` where the hind paws leave the floor and the front paws meet it.
  The runtime plays what is before `takeoff` on the spot, carries her along the arc
  gravity gives while it plays the frames between the marks over the arc's own time,
  and plays the rest where she lands, all but the last 0.12 s, which is blended into
  what she does next: she must have settled by then. So the frames between the marks
  pose her about a point that moves in a straight line, and must still read when they
  are played slower or faster than they were keyed.
- **`play` marks what the rope does.** `grab`, where it is in her mouth; `drop`, where
  she lets go; `pat` and `tap`, where a paw knocks it.

## The clips

| Clip | Samples at 30 fps | Kind | Reads as |
| --- | --- | --- | --- |
| `idle.stand` | 120 | loop | standing, her weight settling onto one hip and back |
| `idle.sit` | 120 | loop | sitting, one small settle of the chest with the head following |
| `walk` | 20 | loop, travels | one four-beat stride: hips and shoulders rising over the leg that carries them, head steady |
| `turn.left`, `turn.right` | 20 | loop, turns | a turn on the spot, a stride to 50 degrees, on the walk's footfalls |
| `jump` | 36 | one-shot, marked | a crouch, a spring off the hind legs, forepaws tucked then reaching, a landing that gives |
| `sit` | 30 | one-shot | standing to sitting, the rump dropping the last of the way and settling |
| `lie` | 36 | one-shot | sitting to lying, the front paws walked out, the chest landing, the head coming down last |
| `sleep` | 180 | loop | lying still, head turned away from the hearth camera, because her eyes stay open |
| `drink` | 116 | loop from 20 | down to the bowl nose first, then laps in bursts with a swallow between |
| `eat` | 128 | loop from 20 | down to the bowl, a bite, chewing, one glance up, another bite |
| `play` | 154 | loop from 14, marked | a play bow, a pounce on the rope, a shake of it, a drop, a pat and a tap |
| `pet` | 60 | one-shot, additive | pressing up into the hand at once, ears back, tail root lifting, a slow settle |

Yawn, stretch, circling, the treat and a directed look are later clips.

## Change or add a clip

1. Edit or create the script under `blender/clips/`.
2. Build the working copy and check it:

   ```console
   just model-clips
   just model-check-clips
   ```

   The check holds every clip in the built file to what its script declares, so after
   `PAWLOUR_CLIPS=walk,sit just model-clips` it checks those two alone. It rejects a
   loop whose seam differs, a sole below the floor, a paw that moves or tilts outside
   its `AIR`, root travel along the floor, keys outside the clip's own frames, and an
   additive `pet` that moves any other bone.

3. Render its contact sheet: twelve evenly spaced frames, from a fixed review camera,
   written to `ai_tmp/clips/<name>.jpg`:

   ```console
   just model-sheet idle.sit
   ```

4. **The maintainer approves the sheet.** That approval is the gate for the clip, and a
   refused clip is reworked, not shipped.
5. Export and build the served model, as [Export the model](export-the-model.md) and
   [Build assets](build-assets.md) describe. `just assets-build biscuit` rewrites the
   clip table and runs `scripts/check_model_asset.mjs` (`just check-model-asset`), which plays every clip in three.js and
   holds the exported file to the same rules: the clips the scripts declare and no
   others, each of its declared length, seam and paw contacts.

A new clip needs no other file changed: the script's literals are the whole of what the
tools know about it. The export also requires that every lift and landing of a clip that
declares `AIR` with `STRIDE` or `TURN` falls on its sampling grid, twentieths of a frame
at 30 fps, so that a paw meets the floor on a sample.

## Related pages

- [Export the model](export-the-model.md)
- [Build assets](build-assets.md)
- [The director](../explanation/the-director.md)
- [Terminology](../project/terminology.md)
