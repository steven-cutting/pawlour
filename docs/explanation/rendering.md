---
title: "Rendering"
kind: "explanation"
audience: [contributor, maintainer, agent]
canonical_for: [rendering_model]
requires: []
---

# Rendering

The room and Biscuit are drawn by three.js on one canvas
([Decision 0015](../decisions/0015-three-js-is-the-renderer.md)). All of that code lives
under `src/routes/scene/`, outside the coverage floor, and holds no decisions: it is
handed a `SceneState` by the page and draws it
([Decision 0013](../decisions/0013-the-canvas-lives-outside-the-coverage-glob.md)). What
she does next is [the director's](the-director.md) business; what the picture should
look like is [Art direction's](../design/art-direction.md). This page is how the one
becomes the other.

## The parts

| Module | Does |
| --- | --- |
| `SceneCanvas.svelte` | Owns the canvas, reads the device pixel ratio and size inside `onMount`, and shows the still whenever there is no drawn frame. |
| `scene.ts` | Builds the renderer, loads both GLBs with `GLTFLoader` and `MeshoptDecoder`, reports progress, and applies each state. |
| `cabin.ts` | Refuses a room that breaks [the contract](../design/the-room.md) and returns its named nodes. |
| `biscuit.ts` | Refuses a model missing a bone of the rig, scales her to 0.55 units, stands her on the floor, adds her outlines and places her at the thing she is at. |
| `materials.ts` | The toon ramps, the ink, the contact disc, the still fire and the vignette. |
| `lighting.ts` | The three phase rigs and the window glass tint. |
| `camera.ts` | Places the camera at the preset and fits the places she settles that the preset looks at, in either orientation. |
| `hit.ts` | Turns a tap into an item, Biscuit or a floor point. |
| `still.ts` | Names the still for a state and draws a single frame. |
| `motion.ts` | Keeps each clip's time and its share of her pose; the animation mixer only blends, and plays the additive `pet`. |
| `walk.ts` | Moves her along the waypoint graph: gathers speed, leans round corners, turns on the spot, leaps what she cannot step onto, and names each place she passes. |
| `idle.ts`, `follow.ts` | Breath, a look, a wag and an ear flick over any clip; and the springs her ears and tail swing on. |
| `toy.ts` | The rope while she plays with it: in her mouth, falling, knocked back home. |

## Materials

The GLBs arrive with physically based materials, and every one is replaced when the scene
loads. Biscuit's become `MeshToonMaterial` with a four-step colour ramp sampled with
nearest filtering, so light falls in hard bands; her colour and occlusion maps are
carried across and her roughness is dropped. Each of her skinned meshes gets an outline:
a clone drawn from the back faces in a warm near-black ink, `#33221f`, pushed out along
the normal by 0.004 of the model's size. Under her sits a flat, hard-edged disc at about
0.6 of the floor's value. Nothing casts a shadow map.

The room's materials become the same toon material with a six-step ramp from `#3a2a22`
to `#f2e2c8`, multiplied by the vertex colours the room was painted with, and no
outlines. The window panes are made transparent and take the phase's sky colour. A
vignette is drawn last over the whole frame, never inside a shape.

The stock toon shader reads only the red channel of its ramp; the runtime patches it to
read the ramp's full colour, which is where the warm shadows come from.

## Light and camera

Each phase is a fixed rig built once, and a phase change switches rigs:

| Phase | Ambient | Window light | Fire light |
| --- | --- | --- | --- |
| morning | pale, strong | the key | weak |
| evening | amber, dim | weak amber | medium |
| night | blue-black, dim | off | the key |

The floor lamp and each string light are small point lights, shown when the director's
`lights` say so. The camera sits at the preset named by the state's `camera`, looking
along the preset's −Z with its vertical field of view and the horizon held level. Which
preset that is, the director decides: under Auto it follows her from zone to zone, and a
preset the player pins holds ([The director](the-director.md)). A change of preset is a
cut; nothing pans.

Each preset frames its zone and one step beyond it (`framedFor` in `camera.ts`): every
node the zone owns and every node one edge from one of them, the edges being the
waypoint graph, each approach's `extras.nav` and each spot's nearest waypoint, taken both
ways. Under Auto the picture cuts as she reaches a node of another zone, so she walks
every segment before a cut between two framed nodes, and a frustum is convex. In either
orientation the camera backs away along its own axis by the least distance that puts
every framed point, at the floor and at her height of 0.55, inside 96% of the frame, and
it never moves forward of the preset or changes the field of view. While a preset is
pinned she can walk out of its frame. The room's box is as big as the page can make it
([decision 0016](../decisions/0016-the-room-breaks-out-of-the-shell.md)), so the camera
retreats far less than it once did: from the hearth, 8.8 m on a phone held upright
rather than 15.6 m.

The device pixel ratio is capped at 2, one constant in `scene.ts`; a check in Chromium
at a ratio of 3 on the bigger room found nothing sharper worth the cost.

## When it draws

Only through the frame port, and only while animations are active — the platform's
setting and the device's reduced-motion preference together. Otherwise it draws exactly
one frame each time it is handed a state: the still diorama, with the lights cut rather
than blended and the fire at a fixed frame.

Before the first frame, and whenever drawing is impossible, the component shows the
still for the current activity and phase — `stills/<activity>.<phase>.webp` — as an image
whose alternative text is the caption. When the WebGL context is lost it reports the
loss, and the still becomes a button, "Retry 3D scene", that asks for the context back.
A device without WebGL 2, or the component given `webgl` set to `false`, builds no scene
at all and shows only the still; the story and the unit tests use that.

The component exposes two functions to the page. `capture()` draws one frame
synchronously and returns it as a PNG data URL for photo mode, without touching the
director or the frame loop. `forceContextRestore()` is what the retry button calls.

## Taps on the canvas

A tap — one pointer, primary button, moved less than eight pixels — is raycast against
every mesh under every `item.*` node and against Biscuit, and reported as the item's
node name, `biscuit`, or a point on the floor. The page turns that into a command. The
canvas itself is hidden from assistive technology: the named controls beside it are the
controls, and a tap on the picture offers nothing they do not.

## Motion

With motion on, the motion layer poses her from her clips. It keeps each clip's time
itself and gives each a share of her pose that eases toward what the director asks
for, in about a quarter of a second, and in rather more than half a second into and
out of sleep, and a little under half a second lifting her head out of a bowl; the
animation mixer only blends what it is handed. `sit` and `lie` run backwards to stand. A loop with a lead-in (`drink`, `eat`, `play`) plays the lead-in
once and then repeats only what follows it, so she does not stand up between laps.
`pet` is layered additively over whatever she was doing, played by the mixer itself,
and answers in a tenth of a second.

Getting somewhere is one gait made of clips kept in step: standing, the walk, a turn
to each side, and a leap. The walker moves her along the waypoint graph the way a dog
covers ground. She gathers speed at 1.2 m/s² and brakes onto a stop at half that, so she
comes to rest where she stops, not onto it. A stride is spent once: what turns her does not
also carry her forward, so she slows to lean round a corner and stops to turn on the
spot for anything more than half a radian off her nose. She stops exactly on the spot
and then turns into its facing; asked for the spot she is on, she only turns. She
covers ground only as far as she is in her gait, so a pose she is still leaving is not
dragged across the floor, and her legs let go of a step over a few frames, never in
one. Her pace and her turning rate are the walk and turn clips' own, `stride` and
`turn` over their length, and each clip's share of her pose is the share of that rate
she is moving at, which is what keeps a planted paw where it was put down at a steady
pace or a steady turn. While she gathers or sheds either, the shares are changing and
a planted paw creeps a few centimetres with them: the clips are blended, and nothing
here solves her legs. She reports each place she passes and then `arrived`, each once
she is posed for the frame, so a state applied from a report is laid over the pose she
is in.

A spot more than 3 cm above or below the waypoint it is reached from, the chair's seat
and the bed, is leapt. She stops, faces it and crouches with the `jump` clip; from the
clip's `takeoff` mark to its `landing` mark her root follows the arc gravity allows,
clearing the higher end by 16 cm, with those frames stretched over the arc's real
time; then the landing plays, all but its last 0.12 s, which is blended into whatever
she does next. A change of mind in the air waits for the ground.
The arc, and the spring every easing here uses, are pure functions in
`src/lib/domain/physics.ts`; the scene is in metres, so gravity is the real one.

Over any clip `idle.ts` lays what the clips do not carry: breath, whose rate and depth
follow what she is doing; a look toward what was tapped, head before neck, that holds
for four seconds (a whole look at rest, half of one when she is busy, a stir when she is
at a bowl or asleep); a wag from the root of her tail, as wide as her mood; and now and
then the flick of one ear. Her ears and the rest of her tail are not keyed to swing
(only `pet` keys an ear, at its root, to lay it back). Each hangs from its joint as a weight on a damped spring (`follow.ts`), so it lags and
swings on behind a step, a turn, a leap or a shake of her head, and it is let out of
her again as she falls asleep. The rope (`toy.ts`) is in her mouth between the play
clip's `grab` and `drop` marks, falls as anything falls when she lets go, and is
knocked back to where it lives at `pat` and `tap`. The disc of shadow under her lies
on whatever is under her and fades as she leaves it.

The fire is three flipbook planes with rising embers and a flickering light; rain or
snow falls in the boxes behind the three panes; the tea steams. A phase change blends
the rigs over 600 milliseconds.

## Related pages

- [Art direction](../design/art-direction.md)
- [The room](../design/the-room.md)
- [The director](the-director.md)
- [Performance budget](../reference/budget.md)
- [Decision 0015: three.js is the renderer](../decisions/0015-three-js-is-the-renderer.md)
