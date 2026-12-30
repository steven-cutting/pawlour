---
id: P23
title: "She moves like a dog: a gait that keeps its paws planted, a leap that obeys gravity, and every clip re-authored to carry weight"
status: open
depends_on: [P11, P22]
parallel_with: [P12, P13, P16, P17, P18]
branch: claude/epic-babbage-wdlmxv
estimated_size: L
---

# P23: She moves like a dog: a gait that keeps its paws planted, a leap that obeys gravity, and every clip re-authored to carry weight

## Context

The maintainer asked for the quality of Biscuit's animation to be raised across the
board, with the laws of physics obeyed, and for a note of what was wrong first. This
is that note, measured on the build P22 left (films and telemetry of five scenarios,
and the served `biscuit.glb` sampled clip by clip).

**Getting somewhere.**

- She walked in slow motion: 0.183 m/s, a third of a small dog's walk, 12 to 20 seconds
  a trip, on a stride whose legs swung 16 degrees. In the walk clip 19 of her 33 bones
  never moved: nothing above the legs.
- Speed was a switch. She went from standing to full speed, and back, in one frame,
  while a 250 ms crossfade slid her planted paws.
- Every turn was a turntable: a spin on the spot at exactly 180 degrees a second, the
  walk cycle still treading forwards under it. A half turn slid her planted paws 0.8 m
  across the floor; each hind paw swept at 3.4 times her walking speed.
- The path was a polyline she had to hit exactly: stop, spin, go at every waypoint, and
  a second spin into the spot's facing after she had already stopped.
- The chair and the bed were walked up an invisible ramp. She spent about three
  seconds inside the seat cushion on the way up and again on the way down, and waded
  through the bed's rim. Her shadow stayed on the floor under the chair.

**Doing something.**

- At the bowls her muzzle stopped short of the rim and above it, and she stood fully
  upright again every two seconds, because every loop began and ended on the standing
  pose.
- At the rope she shook an empty mouth. The rope lay untouched beyond her paw, the
  play bow was a 2.5 cm nod, and the shake was ten identical swings.
- Sitting and lying were lowered at constant speed: nothing landed.
- A pat, the player's one direct touch, was answered 0.3 seconds late, small, and
  always away from the bowls camera.

**Standing still.**

- Ears and tail were rigid attachments: no lag behind a turn of the head, a step or a
  stop, and the ears stood out sideways when her head was down.
- Breathing scaled a bone that carried her head and forelegs, so it slid her planted
  paws while the ribs moved less than a pixel.
- A look never ended. She stared at the last thing tapped through walks, meals and
  sleep, and the clamp flipped her head 80 degrees in a frame when it passed behind
  her.
- The tail's sway was a metronome that switched on and off by activity, popping up to
  24 degrees in a frame.

**The sweater.** Its five corrective shapes were saved in the approved model stacked on
one another: the right shoulder's also carried the left's, and each hip's carried the
shoulders' again, the left one's two and four times over. Her left sleeve stood out twice as far as her right
when she sat, and any gait that swung her forelegs properly grew fins on both flanks.

**The pipeline.** What a clip is (its name, whether it loops, its length, its travel,
which paws are down when) was written down again by hand in four tools, so no clip
could be added or retimed without editing each of them.

The director and the specification did not need to change. The director waits in
`walk` for `arrived` and does not know how far or how fast
(`docs/explanation/the-director.md`); `cabin.allium` says of the chair that she
"climbs up", which the ramp did not show.

## Goal

- Each clip script declares what the pipeline reads, as literals: `NAME`, `LOOP`,
  `FRAMES`, `STRIDE`, `TURN`, `LOOP_FROM`, `MARKS` and `AIR`. The clip checks, the
  exporter, the clip table and the model check read them from the script, by the same
  rules in Python and in Node, and no other tool lists the clips (the runtime names the
  thirteen it requires).
- The physics she is held to is pure and tested to the floor
  (`src/lib/domain/physics.ts`): a critically damped spring, the arc of a leap between
  two heights under real gravity, and the short way round an angle.
- One walker (`src/routes/scene/walk.ts`) that gathers and sheds speed, spends each
  stride once between walking and turning, rounds a corner, turns on the spot with a
  turn clip, stops exactly on the spot with its facing, and leaps a spot it cannot
  step onto, all inside the director's `walk`.
- One motion layer (`motion.ts`) that keeps every clip's time but `pet`'s and eases every clip's
  share of her pose, so nothing is restarted or warped by a fade, a loop can have a
  lead-in, and walking, turning and standing are blended in step.
- Springs for what hangs (`follow.ts`), and an idle layer (`idle.ts`) whose breath,
  look, wag and ear flick follow what she is doing.
- The rope moves (`toy.ts`): in her mouth, falling, knocked home.
- Nine of the ten clips re-authored to carry weight, `sleep` kept as one held pose
  without its ear twitch, and three added: `turn.left`, `turn.right` and `jump`.
- A planted paw stays where it was put down, at full pace and at a full turn on the
  spot, held by a test on the real rig.
- The clip build gives each of the sweater's correctives back the one shape the model's
  source describes, in the derived copy only
  ([decision 0017](../docs/decisions/0017-the-clip-build-unstacks-the-sweater-correctives.md)).

## Non-goals

- Any change to the director, the specifications, the timings in
  `src/lib/domain/timing.ts`, or what a tap means.
- Any change to the room: its waypoints, approaches, spots, cameras or props.
- Runtime inverse kinematics. Paws are kept planted by moving her at the rate her
  clips were authored at, not by solving her legs each frame.
- The committed model, its rig, its weights, or the form of the sweater's corrective
  shapes and their drivers. Decision 0017 undoes how they were saved, not how they were
  drawn.
- New things for her to do: yawn, stretch, circling and the treat stay later clips.
- Stills captured from the runtime (P18).

## Files touched

| Path | Class | Change |
| --- | --- | --- |
| `blender/clips/*.py`, `blender/clips/_keys.py` | repo | every clip re-authored; `_turn.py`, `_bowl.py`, `turn_left.py`, `turn_right.py`, `jump.py` new; each declares its literals |
| `blender/build_clips.py` | repo | unstacks the sweater's correctives before the clips are keyed |
| `scripts/clip_literals.py` | repo, new | the Python reader of a clip's literals |
| `scripts/clip_table.mjs`, `scripts/check_model_asset.mjs`, `scripts/contact_sheet.py`, `blender/export_animated_glb.py` | repo | read the clips from their scripts; the table gains `turn`, `loopFrom`, `marks`; a held pose and a rotation's two signs are accepted |
| `src/lib/domain/physics.ts`, `tests/physics.test.ts` | repo, new | the spring, the leap, the angle |
| `src/routes/scene/walk.ts`, `motion.ts`, `idle.ts`, `scene.ts`, `biscuit.ts` | repo | the walker, the motion layer, the idle layer, the wiring |
| `src/routes/scene/follow.ts`, `toy.ts` | repo, new | the springs; the rope |
| `src/lib/domain/items.ts` | repo | one comment |
| `tests/scene-motion.test.ts`, `tests/assetPipeline.test.ts` | tests | rewritten for the new contracts |
| `tests/scene-walk.test.ts`, `tests/scene-follow.test.ts`, `tests/scene-toy.test.ts` | tests, new | the walker, the springs, the rope |
| `src/lib/assets/biscuit.glb`, `biscuit.clips.json`, `stills/*.webp`, `manifest.json` | assets | rebuilt |
| `docs/explanation/rendering.md`, `docs/design/the-room.md`, `docs/how-to/author-a-clip.md`, `docs/how-to/build-assets.md`, `docs/reference/testing.md`, `docs/reference/commands.md` | docs | the owning pages say the new thing |
| `docs/decisions/0017-the-clip-build-unstacks-the-sweater-correctives.md`, `docs/decisions/README.md`, `docs/manifest.yml`, `docs/how-to/export-the-model.md` | docs | the decision, indexed, and the step that carries it out |
| `docs/reference/budget.md` | docs | the served model's new size, not yet on a device |
| `tickets/C02-studio-reconciliation.md` | tickets | one open point: the stacked correctives and the poles, for the studio |
| `tickets/CONVENTIONS.md`, `tickets/README.md` | tickets | corrected by P23; the index row |

## Steps

1. **The clip contract.** Move what each tool knew about the clips into the clips'
   own scripts as literals, with one reader in Python and one in Node held to the same
   answers by a test, and make the four tools read from them.
2. **The physics.** `settle`, `leap` and `wrapAngle`, with their tests.
3. **The walker.** State is her heading and her speed. A stride is spent once: what
   turns her does not carry her forward. She brakes by `sqrt(a·d)`, half of what she could, rounds a corner
   inside a capture radius, turns on the spot beyond half a radian, and treats a leg
   whose ends differ by more than 3 cm in height as a leap: crouch, the arc `leap`
   gives, landing.
4. **The motion layer.** Every clip has a clock and a share. The gait's shares come
   from the walker; everything else eases with `settle`. Every action's time scale
   but `pet`'s is zero, so the mixer only blends.
5. **What hangs, and the idle layer.** Springs on `ear.1`–`ear.3` and
   `tail.2`–`tail.7`, with gravity relative to her head and let go in sleep; breath on
   the ribs; a look that leads with her head, is limited, and lets go; a wag on
   `tail.1` by mood; an ear flick.
6. **The rope.** Read the play clip's marks; hold the rope at her mouth by its middle;
   let it fall at g; knock it home.
7. **The clips.** Seven packages (walk; the turns; jump; sit and lie; the bowls; play;
   pet, the idles and sleep), each authored against a written brief with targets to
   measure, reviewed adversarially and repaired.
8. **Films.** The same five scenarios filmed before and after, with telemetry.
9. **Docs**, the conventions' corrections, and this ticket.

## Acceptance criteria

- [x] `tests/assetPipeline.test.ts`: both readers give the same answers for every clip
      script and refuse the same malformed ones.
- [x] `tests/physics.test.ts` covers `physics.ts` whole; coverage stays at the floor.
- [x] `tests/scene-walk.test.ts`: speed without a step in it, each stride spent once,
      an exact arrival with its facing, a leap only gravity bends.
- [x] `tests/scene-motion.test.ts` on the real rig: shares sum to one; a planted paw
      moves under a millimetre a frame at full pace and at a full turn on the spot;
      the leap onto the chair peaks 16 cm over the seat and lands on it.
- [x] `just model-check-clips`, `just model-export` and `just assets-build biscuit`
      accept all thirteen clips; the served model is inside its budget.
- [ ] The maintainer's eye on the thirteen clips and on her in the room: the gate
      `CONVENTIONS.md` §4.1 sets for every clip. See Open points.
- [x] `just check` green, with the story tests on the container's Chromium build and
      not the pinned one. See Hand-back notes.

## Verification

```sh
just model-clips && just model-check-clips && just model-export
just assets-build biscuit
just model-stills && just assets-manifest
just check-assets
just frontend-coverage
just check-docs
just check
```

## Hand-back notes

Executed on 2026-12-26 and 27 on `claude/epic-babbage-wdlmxv`. The maintainer was away
for all of it and said so, so every decision below was the agent's and is the
maintainer's to overturn. Nothing here has had the maintainer's eye.

**Decisions taken without the maintainer.**

- **A turn is 50 degrees a stride, not 72.** At 72 her hind cuffs crossed and no
  footfall cured it. She turns on the spot at up to 79 degrees a second, so a half turn takes
  about 2.5 s with its ease in and out. `TWIST` in `walk.ts` went from 9 to 6 to ease into the slower turn.
- **The sweater's correctives are unstacked in the build** (decision 0017). This changes
  an approved look: her left sleeve no longer stands out twice as far as her right, and
  sitting, both sleeve mouths now stand a little off the foreleg where only the right
  one showed it. The approved `.blend` is byte for byte what it was.
- **A look is given to every tap, as the specification says, and is let go.** A whole
  look at rest, half of one when she is busy, a quarter at a bowl or asleep, for four
  seconds.
  Before this ticket it never ended; the first cut here gave none while she ate, drank,
  played or slept, which the specification does not allow.
- **A place is reported once she is posed for the frame.** `reached` and `arrived`
  used to be called part-way through a frame, so a state applied inside one drew her
  forelegs, head and tail a frame stale. The page applies from an effect and never
  showed it; a caller that applies at once now cannot.
- **`sleep` is one held pose,** and the exporter writes it as its two ends.
- **The served model grew from 2.53 MB to 3.95 MB** of its 6.29 MB budget: thirteen
  clips where there were ten, each sampled at 600 Hz. A `resample` pass saved 0.56 MB
  and was not adopted, because it thins exactly the contact samples the 600 Hz is for.
- **`source` in the manifest** is `built:2026-12-27` for the model, its clip table and
  the eighteen stills, all of which were rebuilt.

**How the clips were made.** Seven packages (walk, turns, jump, sit and lie, the two
bowls, play, the three small ones), each authored against a written brief, measured in
Blender (planted-sole drift, floor, seam, joint speeds, sweater width), viewed on
sheets and repaired, twice where needed. Then two adversarial reviews, the last of six
reviewers over the runtime, the pipeline, the gait clips, the pose clips, the docs and
films of her in the room, with each finding checked by a second reader before it was
acted on.

**What the last review found and what was done.** Fixed: the `ruff` failure in the
exporter's `verify`; the look that contradicted the specification; the stale frame on
a state applied inside a report; a frame's leftover time dropped at takeoff and at
touchdown; the tail root that drooped ten degrees in a turn; the build's guard, which
looked at one corrective only; `just frontend-test`, a recipe that does not exist; C02
not carrying the model defect decision 0017 says it carries; the pages that said her
feet never slide; four smaller untruths in the handbook and this ticket. Left open:
everything under Open points.

**Measured on films of her in the room** (the scene and the director run from source
by a probe page on the dev server, stepped at 30 frames a second, six scenarios; not
the built app): top pace 0.418 m/s with no step in speed but the last 2.5 mm of a stop;
turning never faster than 1.38 rad/s; a planted paw still to the tenth of a millimetre
at full pace and at a full turn; every leap fitting g between 9.80 and 9.82 m/s²,
16 cm over the higher end; the rope taken at her mouth, falling 17 cm in 0.2 s and
patted home.

**What the gate needs that is not committed.** `just model-sheets` writes the thirteen
contact sheets to `ai_tmp/clips/<name>.jpg`. The films of her in the room and their
before-and-after sheets (`ai_tmp/handback/`) are scratch, in the worktree this was
executed in and nowhere else; the harness that filmed them was a disposable probe and
is not kept.

**What ran, and what could not.** On the final tree, in the container this was
executed in (Linux, Blender 5.2.1, Node 26.5.1):

- `just model-clips`, `just model-check-clips`, `just model-export`,
  `just assets-build biscuit`, `just model-stills`, `just assets-manifest` and
  `just check-assets`: all green. The export wrote `sleep` as two samples and the other
  twelve clips on the full 600 Hz grid.
- `just check`: all twelve steps green, `frontend-coverage` with 479 tests and 100%
  statements, 97.5% branches, 100% functions and 100% lines over `src/lib/**`,
  `storybook-test` with 52 story tests. **One caveat.** The container has no Chromium
  of the build the pinned Playwright asks for (1234), and `just storybook-browsers` is
  a network download that was not authorised, so the story tests ran against the
  Chromium the container does have (build 1243), pointed at through
  `PLAYWRIGHT_BROWSERS_PATH`. No component or story changed in this ticket. CI, which
  installs the pinned browser, is the run that settles it.
- Not run: anything on a device; Chromatic; `just check-links-online`.

## Open points

1. **The maintainer's eye.** All thirteen clips and her in the room wait for it; so
   does decision 0017, which changes how the approved sweater sits. Until then the
   first unticked criterion stands and this ticket stays `open`.
2. **Her paws creep while her pace or her turn is changing.** Blended clips hold a
   planted paw only at a steady rate. Setting off, stopping, cornering and starting a
   turn on the spot, a paw in its stance moves up to 5 to 8 cm and sinks up to 11 mm,
   in about a quarter of all stance frames in this small room. The cure is to solve
   her legs in the runtime, or to change a clip's share only as a paw lifts; both are
   more machinery than this ticket allowed itself. Recommend a ticket of its own if
   it shows at game size on a device.
3. **The chair's leaps change speed in a frame.** The `jump` clip leaves the ground at
   about 2 m/s, which is what the bed asks; the chair asks 3.4 m/s up and gives 3.4 m/s
   coming down, so her body gains or loses 1 to 2 m/s in the frame her paws leave or
   meet the ground. Gravity is exact; the push and the catch are not to scale.
   At every landing, the bed's included, her body also sheds 0.7 to 1.1 m/s of forward
   speed in the frame her forepaws touch, because the clip carries less forward past
   its landing than the arc brought. Recommend a second, higher leap clip, chosen by
   the arc, with more follow-through after the landing in both.
4. **She sits and sleeps part-way inside the chair's back pillow,** and in the bed her
   hind paws stand in the draped blanket, whose cloth also covers her shadow. Both were
   so before this ticket; the room's
   spots and props are P22's and a non-goal here. Leaving the chair she also rises
   16 cm over the seat before she drops, where a dog would hop out and down.
5. **Turning is unhurried.** At 79 degrees a second the walk from the water to the
   rope takes 11.8 s, about 4 s of it turning on the spot. A faster turn wants a turn
   clip of its own footfall, not this one played faster.
6. **The bowls.** Her muzzle stops 1.8 cm above the water, at the bowl's rim, and from
   the bowls camera the laps barely show. Eating dips lower and rocks her body 1.1 cm.
7. **Play.** The rope lands 5 cm from where it lives and is patted home. Coming out of
   the bow, the crossfade to standing takes her front paws under the floor for about
   four frames; leaving a bowl does the same, less deeply.
8. **The sweater, close up.** A small tab of sleeve points back behind the elbow as
   each foreleg starts its swing; the inside shoulder folds at an angle in a turn;
   the sleeve mouths stand off the forelegs sitting; a hole shows behind the elbows at
   the bowls. All are the model's weights and correctives, which is C02's open point.
9. **The hind legs' IK poles are both on +X,** so her knees do not track alike. A
   model fix, with C02.
10. **Small things an eye may want changed.** `pet` lifts her tail by twisting
    `tail.1` about its length; `idle.stand` is subtle at game size and always shifts
    to her left; the walk's front paw crests late, at 59% of its swing.
11. **A held clip is told by a margin under two.** `sleep`'s keys vary by 5.3e-5 and
    the exporter calls anything under 1e-4 held; the next smallest clip varies by
    0.013, so nothing is near, but the margin on `sleep` itself is thin.
12. **No device has run this.** Up to five clips blend at once where two did, with
    springs on her ears and tail and a rope that falls; the model is 1.4 MB larger. Nothing was measured on a
    phone, and the frame rate, served file and first load in
    `docs/reference/budget.md` are due again at the next device pass.
