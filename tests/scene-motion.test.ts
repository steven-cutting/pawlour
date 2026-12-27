import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdditiveAnimationBlendMode, LoopOnce, Quaternion, Vector3 } from 'three';
import type { AnimationAction, Bone } from 'three';
import clips from '../src/lib/assets/biscuit.clips.json';
import { initialState } from '../src/lib/domain/director';
import type { SceneState } from '../src/lib/domain/director';
import { activityFor } from '../src/lib/domain/items';
import { createFakeFrames } from '../src/lib/ports/frame';
import { createFakeRandom } from '../src/lib/ports/random';
import { requireBiscuit } from '../src/routes/scene/biscuit';
import type { ClipTable } from '../src/routes/scene/biscuit';
import { requireCabin } from '../src/routes/scene/cabin';
import type { Cabin } from '../src/routes/scene/cabin';
import { createIdle } from '../src/routes/scene/idle';
import { CORE_CLIPS, createFrameLoop, createMotion } from '../src/routes/scene/motion';
import { walkingSpeed } from '../src/routes/scene/walk';
import type { Gait } from '../src/routes/scene/walk';
import { disposeObjects } from '../src/routes/scene/scene';
import { MOUTH } from '../src/routes/scene/toy';
import { asset } from './helpers/scene';

const ASSET = 'src/lib/assets/biscuit.glb';
const DT = 1 / 60;
const DEGREES = Math.PI / 180;
const state = initialState('morning', 'clear', true);
let cabin: Cabin;
const cleanup: (() => void)[] = [];
beforeAll(async () => {
  cabin = requireCabin((await asset('src/lib/assets/cabin.glb')).scene);
});
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});
async function fixture(onArrival?: () => void) {
  const gltf = await asset(ASSET);
  const biscuit = requireBiscuit(gltf, clips);
  // Every report in the order it came, so a test can say what came before an arrival.
  const events: string[] = [];
  const arrived = vi.fn(() => {
    events.push('arrived');
    onArrival?.();
  });
  const reached = vi.fn((node: string) => {
    events.push(node);
  });
  const motion = createMotion({
    biscuit,
    clips: gltf.animations,
    table: clips,
    cabin,
    onArrived: arrived,
    onReached: reached
  });
  cleanup.push(() => {
    motion.dispose();
    biscuit.dispose();
    disposeObjects([biscuit.root]);
  });
  return { biscuit, motion, arrived, reached, events, gltf };
}
type Motion = Awaited<ReturnType<typeof fixture>>['motion'];
function action(motion: Motion, name: string): AnimationAction {
  const result = motion.actions.get(name);
  if (!result) throw new Error(`Missing test action ${name}`);
  return result;
}
function entry(name: string): ClipTable['clips'][number] {
  const found = (clips as ClipTable).clips.find((clip) => clip.name === name);
  if (!found) throw new Error(`Missing test clip ${name}`);
  return found;
}
/** How much of her pose each clip is; the additive pet is not a share of it. */
function shares(motion: Motion): Record<string, number> {
  return Object.fromEntries(
    CORE_CLIPS.filter((name) => name !== 'pet').map((name) => [
      name,
      action(motion, name).getEffectiveWeight()
    ])
  );
}
function total(weights: Record<string, number>): number {
  return Object.values(weights).reduce((sum, weight) => sum + weight, 0);
}
/** Play on, a frame at a time, as the screen would. */
function run(motion: Motion, seconds: number, each?: () => void): void {
  for (let time = 0; time < seconds - 1e-9; time += DT) {
    motion.update(DT);
    each?.();
  }
}
function walkingTo(item: 'bed' | 'chair' | 'water' | 'food' | 'toy'): SceneState {
  return { ...state, activity: 'walk', target: { item, spot: activityFor(item).spot } };
}

describe('named playback on the real rig', () => {
  it('requires every core clip, and keeps their time itself', async () => {
    const { biscuit, motion, gltf } = await fixture();
    expect([...motion.actions.keys()]).toEqual(CORE_CLIPS);
    const make = (animations: typeof gltf.animations, table: typeof clips) => () =>
      createMotion({
        biscuit,
        clips: animations,
        table,
        cabin,
        onArrived: vi.fn(),
        onReached: vi.fn()
      });
    expect(
      make(
        gltf.animations.filter((clip) => clip.name !== 'jump'),
        clips
      )
    ).toThrow('missing clip jump');
    expect(
      make(gltf.animations, {
        ...clips,
        clips: clips.clips.filter((clip) => clip.name !== 'turn.left')
      })
    ).toThrow('turn.left');
    motion.apply(state);
    motion.update(0.5);
    // The mixer blends; it never steps a clip on.
    expect(action(motion, 'idle.stand').getEffectiveTimeScale()).toBe(0);
    expect(action(motion, 'idle.stand').time).toBeCloseTo(0.5);
    expect(shares(motion)['idle.stand']).toBe(1);
  });

  it('eases one pose into the next, and is not restarted by a caption, a camera or the clock', async () => {
    const { motion } = await fixture();
    motion.apply(state);
    motion.update(0.5);
    const idle = action(motion, 'idle.stand');
    motion.apply({
      ...state,
      elapsed: 0.5,
      camera: 'chair',
      caption: { text: 'Still here.', sequence: 1 }
    });
    expect(idle.time).toBeCloseTo(0.5);
    motion.apply({ ...state, activity: 'drink' });
    let before = 0;
    let steepest = 0;
    const quarter: number[] = [];
    run(motion, 0.25, () => {
      const weights = shares(motion);
      expect(total(weights)).toBeCloseTo(1, 9);
      const drink = weights.drink ?? 0;
      expect(drink).toBeGreaterThanOrEqual(before);
      steepest = Math.max(steepest, drink - before);
      before = drink;
      quarter.push(drink);
    });
    // It starts gently, moves, and is nearly there in a quarter of a second.
    expect(quarter[0]).toBeLessThan(0.06);
    expect(steepest).toBeLessThan(0.13);
    expect(before).toBeGreaterThan(0.9);
    run(motion, 0.35);
    expect(shares(motion)).toMatchObject({ drink: 1, 'idle.stand': 0 });
    expect(action(motion, 'drink').time).toBeCloseTo(0.6, 5);
  });

  it('plays a lead-in once and then only the body after it, and holds the end of a one-shot', async () => {
    const { motion } = await fixture();
    const drink = entry('drink');
    expect(drink.loopFrom).toBeGreaterThan(0);
    motion.apply({ ...state, activity: 'drink' });
    let played = 0;
    let wrapped = false;
    let last = 0;
    run(motion, drink.seconds * 2.5, () => {
      played += DT;
      const time = action(motion, 'drink').time;
      if (time < last) {
        wrapped = true;
        // The seam: back to where the body starts, never to her standing up again.
        expect(time).toBeGreaterThanOrEqual(drink.loopFrom - 1e-6);
        expect(time).toBeLessThan(drink.loopFrom + 2 * DT);
      }
      if (played > drink.seconds) expect(time).toBeGreaterThanOrEqual(drink.loopFrom - 1e-6);
      expect(time).toBeLessThanOrEqual(drink.seconds + 1e-6);
      last = time;
    });
    expect(wrapped).toBe(true);
    motion.apply({ ...state, activity: 'sit' });
    motion.update(2);
    expect(action(motion, 'sit').time).toBe(action(motion, 'sit').getClip().duration);
  });

  it('stands up by lying and then sitting in reverse, on the director’s time', async () => {
    const { motion } = await fixture();
    motion.apply({ ...state, activity: 'sit' });
    motion.update(2);
    motion.apply({ ...state, activity: 'sleep' });
    motion.update(0.25);
    motion.apply({ ...state, activity: 'stand', standFrom: 'lying' });
    motion.update(0);
    const lie = action(motion, 'lie');
    const start = lie.time;
    expect(start).toBe(lie.getClip().duration);
    motion.update(0.1);
    expect(lie.time).toBeCloseTo(start - 0.1);
    motion.apply({ ...state, activity: 'stand', standFrom: 'lying', elapsed: 1.25 });
    motion.update(0);
    const sit = action(motion, 'sit');
    expect(sit.time).toBeCloseTo(sit.getClip().duration - 0.05);
    motion.update(0.1);
    expect(sit.time).toBeCloseTo(sit.getClip().duration - 0.15);
    // Setting off does not snap what she was doing: it runs on as it fades.
    motion.apply(walkingTo('toy'));
    motion.update(0.1);
    expect(sit.time).toBeCloseTo(sit.getClip().duration - 0.25);
    motion.reset();
    motion.apply({ ...state, activity: 'idle.sit' });
    motion.update(0.5);
    motion.apply({ ...state, activity: 'stand', standFrom: 'sitting' });
    motion.update(0.1);
    expect(sit.time).toBeCloseTo(sit.getClip().duration - 0.1);
    expect(shares(motion).lie).toBe(0);
  });

  it('tucks into sleep, lifts out of it, and lifts her head from a bowl, more slowly than she changes her mind', async () => {
    const { motion } = await fixture();
    motion.apply({ ...state, activity: 'lie' });
    motion.update(2);
    motion.apply({ ...state, activity: 'sleep' });
    run(motion, 0.25);
    expect(shares(motion).sleep).toBeGreaterThan(0.4);
    expect(shares(motion).sleep).toBeLessThan(0.8);
    run(motion, 1);
    expect(shares(motion).sleep).toBe(1);
    motion.apply({ ...state, activity: 'stand', standFrom: 'lying' });
    run(motion, 0.25);
    expect(shares(motion).sleep).toBeGreaterThan(0.2);
    for (const [bowl, slow] of [
      ['drink', true],
      ['eat', true],
      ['play', false]
    ] as const) {
      motion.apply({ ...state, activity: bowl });
      run(motion, 2);
      motion.apply({ ...state, activity: 'idle.stand' });
      run(motion, 0.25);
      expect((shares(motion)[bowl] ?? 0) > 0.1).toBe(slow);
    }
  });

  it('pets additively over a continuously playing drink and resumes without resetting it', async () => {
    const { motion, gltf } = await fixture();
    motion.apply({ ...state, activity: 'drink' });
    motion.update(0.5);
    const drink = action(motion, 'drink');
    const pet = action(motion, 'pet');
    motion.apply({ ...state, activity: 'pet', resume: { activity: 'drink', elapsed: 0.5 } });
    motion.update(0.05);
    // A touch is answered at once: half way in after a twentieth of a second.
    expect(pet.getEffectiveWeight()).toBeCloseTo(0.5);
    motion.update(0.2);
    expect(drink.time).toBeCloseTo(0.75);
    expect(shares(motion).drink).toBe(1);
    expect(pet.blendMode).toBe(AdditiveAnimationBlendMode);
    expect(pet.loop).toBe(LoopOnce);
    expect(pet.getEffectiveWeight()).toBe(1);
    expect(shares(motion).sit).toBe(0);
    expect(gltf.animations.find((clip) => clip.name === 'pet')?.blendMode).not.toBe(
      AdditiveAnimationBlendMode
    );
    motion.update(1.75);
    // The clip has finished and its own fade-out is half way when the director resumes.
    motion.update(0.125);
    expect(pet.getEffectiveWeight()).toBeCloseTo(0.5);
    const resumedAt = drink.time;
    motion.apply({ ...state, activity: 'drink', elapsed: 0.5 });
    expect(drink.time).toBe(resumedAt);
    motion.update(0.0625);
    expect(pet.getEffectiveWeight()).toBeCloseTo(0.25);
    motion.update(0.1875);
    expect(drink.time).toBeCloseTo(resumedAt + 0.25);
    expect(pet.getEffectiveWeight()).toBe(0);
  });

  it('lets go of a touch once, whether the director or the clip ends it first', async () => {
    const { motion } = await fixture();
    const pet = action(motion, 'pet');
    motion.apply({ ...state, activity: 'pet', resume: { activity: 'idle.stand', elapsed: 0 } });
    // The director hands her back a little before the clip has finished.
    run(motion, 1.85);
    expect(pet.getEffectiveWeight()).toBe(1);
    motion.apply(state);
    let weight = 1;
    run(motion, 0.5, () => {
      expect(pet.getEffectiveWeight()).toBeLessThanOrEqual(weight);
      weight = pet.getEffectiveWeight();
    });
    expect(weight).toBe(0);
  });
});

describe('getting somewhere', () => {
  for (const item of ['bed', 'chair', 'water', 'food', 'toy'] as const)
    it(`reaches ${item}, adopts its facing and reports one arrival`, async () => {
      const { biscuit, motion, arrived } = await fixture();
      const walking = walkingTo(item);
      motion.apply(walking);
      let frames = 0;
      run(motion, 40, () => {
        frames += 1;
        // The director's clock runs on; the walk must not start again for it.
        if (frames % 15 === 0) motion.apply({ ...walking, elapsed: frames * DT });
      });
      expect(arrived).toHaveBeenCalledTimes(1);
      const node = item === 'bed' || item === 'chair' ? cabin.spots[item] : cabin.approaches[item];
      expect(biscuit.root.position.distanceTo(node.getWorldPosition(new Vector3()))).toBeLessThan(
        1e-6
      );
      const expected = new Vector3(0, 0, -1).applyQuaternion(
        node.getWorldQuaternion(new Quaternion())
      );
      expect(
        new Vector3(0, 0, 1).applyQuaternion(biscuit.root.quaternion).distanceTo(expected)
      ).toBeLessThan(1e-6);
      // Arrived, she is standing: nothing of the walk, the turn or the leap is left in her.
      expect(motion.gait).toMatchObject({ walk: 0, turn: 0, jump: undefined });
      run(motion, 0.5);
      expect(shares(motion)).toMatchObject({ 'idle.stand': 1, walk: 0, jump: 0 });
    });

  it('names every place she passes, in order, and then arrives once', async () => {
    const { motion, arrived, reached, events } = await fixture();
    const walking = walkingTo('water');
    motion.apply(walking);
    run(motion, 40, () => {
      // The page hands each report back as a new state; the walk must not start again.
      motion.apply({ ...walking, passed: reached.mock.lastCall?.[0] ?? state.passed });
    });
    expect(events).toEqual(['nav.0', 'nav.3', 'item.water.approach', 'arrived']);
    expect(arrived).toHaveBeenCalledTimes(1);
  });

  it('walks at the pace her feet step at, as a blend of standing, walking and turning in step', async () => {
    const { biscuit, motion } = await fixture();
    const pace = walkingSpeed(clips, biscuit.scale);
    // A small dog going somewhere, not a shuffle.
    expect(pace).toBeGreaterThan(0.35);
    expect(pace).toBeLessThan(0.5);
    motion.apply(walkingTo('water'));
    const walk = action(motion, 'walk');
    let fastest = 0;
    let turned = 0;
    const position = biscuit.root.position.clone();
    run(motion, 3, () => {
      const weights = shares(motion);
      expect(total(weights)).toBeCloseTo(1, 9);
      expect(weights.jump).toBe(0);
      turned = Math.max(turned, (weights['turn.left'] ?? 0) + (weights['turn.right'] ?? 0));
      // Never more than one stride's worth of walking and turning together.
      expect(motion.gait.walk + Math.abs(motion.gait.turn)).toBeLessThanOrEqual(1 + 1e-9);
      for (const name of ['turn.left', 'turn.right'] as const) {
        const turn = action(motion, name);
        expect(turn.time / turn.getClip().duration).toBeCloseTo(
          walk.time / walk.getClip().duration,
          9
        );
      }
      const moved = biscuit.root.position.distanceTo(position) / DT;
      position.copy(biscuit.root.position);
      fastest = Math.max(fastest, moved);
      // The share of the walk in her pose is the share of its pace she is moving at.
      expect(weights.walk).toBeCloseTo(moved / pace, 1);
    });
    // She turned toward the bowls first, then walked at her full pace and no faster.
    expect(turned).toBeGreaterThan(0.9);
    expect(fastest).toBeCloseTo(pace, 2);
    expect(fastest).toBeLessThanOrEqual(pace + 1e-9);
    expect(shares(motion).walk).toBeCloseTo(1, 2);
  });

  it('keeps a planted paw where she put it down, walking and turning on the spot', async () => {
    const cycle = entry('walk').seconds;
    for (const [item, clip, seconds] of [
      ['water', 'walk', 3.6],
      // The bed is behind her: half a turn on the spot before she sets off.
      ['bed', 'turn.right', 1.2]
    ] as const) {
      const { biscuit, motion } = await fixture();
      motion.apply(walkingTo(item));
      const paws = ['front.paw.L', 'front.paw.R', 'hind.paw.L', 'hind.paw.R'].map(
        (name) => biscuit.bones.get(name) as Bone
      );
      const tracks = paws.map(() => [] as Vector3[]);
      run(motion, seconds, () => {
        // The last of a turn's lean goes out of a walk slowly: within a hundredth is her full pace.
        if ((shares(motion)[clip] ?? 0) < 0.99) return;
        biscuit.root.updateMatrixWorld(true);
        paws.forEach((paw, index) => tracks[index]?.push(paw.getWorldPosition(new Vector3())));
      });
      for (const track of tracks) {
        // A whole stride at least, at the clip's full rate.
        expect(track.length * DT).toBeGreaterThan(cycle);
        const floor = Math.min(...track.map((point) => point.y));
        let planted = 0;
        for (let index = 1; index < track.length; index += 1) {
          const before = track[index - 1] as Vector3;
          const after = track[index] as Vector3;
          // Down means down: the last half millimetre of a landing is still a landing.
          if (before.y > floor + 0.0005 || after.y > floor + 0.0005) continue;
          planted += 1;
          // Under a fifth of a millimetre a frame, where the walk carries her seven.
          expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.0002);
        }
        // Each paw is on the floor for most of every stride.
        expect(planted / track.length).toBeGreaterThan(0.45);
      }
    }
  });

  for (const item of ['water', 'chair'] as const)
    it(`comes to rest at ${item} without her legs letting go of a step in one frame`, async () => {
      const { motion, arrived } = await fixture();
      motion.apply({ ...state, activity: 'idle.stand' });
      motion.update(DT);
      motion.apply(walkingTo(item));
      let before = shares(motion);
      let most = 0;
      for (let time = 0; time < 40 && arrived.mock.calls.length === 0; time += DT) {
        motion.update(DT);
        const now = shares(motion);
        // A leap takes her pose over quickly, and by design; what is on the ground does not.
        if (now.jump === 0 && before.jump === 0)
          for (const name of ['walk', 'turn.left', 'turn.right', 'idle.stand'])
            most = Math.max(most, Math.abs((now[name] ?? 0) - (before[name] ?? 0)));
        before = now;
      }
      expect(arrived).toHaveBeenCalledTimes(1);
      run(motion, 0.5, () => {
        const now = shares(motion);
        most = Math.max(most, Math.abs((now.walk ?? 0) - (before.walk ?? 0)));
        before = now;
      });
      expect(most).toBeGreaterThan(0.01);
      expect(most).toBeLessThan(0.1);
      expect(shares(motion)['idle.stand']).toBe(1);
    });

  it('says how far into her play she is, for the rope, and only while she is playing', async () => {
    const { motion } = await fixture();
    const { grab = Infinity, drop = 0 } = entry('play').marks;
    motion.apply({ ...state, activity: 'idle.stand' });
    motion.update(DT);
    expect(motion.playing('play')).toBeUndefined();
    motion.apply({ ...state, activity: 'play' });
    run(motion, grab + 0.2);
    expect(motion.playing('play')).toBeGreaterThan(grab);
    expect(motion.playing('play')).toBeLessThan(drop);
    // A pat does not take the rope out of her mouth.
    motion.apply({ ...state, activity: 'pet', resume: { activity: 'play', elapsed: grab + 0.2 } });
    run(motion, 0.2);
    expect(motion.playing('play')).toBeGreaterThan(grab + 0.2);
    motion.apply(walkingTo('water'));
    motion.update(DT);
    expect(motion.playing('play')).toBeUndefined();
  });

  it('leaps what she cannot step onto, with the jump clip stretched over the real arc', async () => {
    const { biscuit, motion } = await fixture();
    const jump = entry('jump');
    const seat = cabin.spots.chair.getWorldPosition(new Vector3());
    motion.apply(walkingTo('chair'));
    let highest = 0;
    let airborne = 0;
    let last = 0;
    run(motion, 30, () => {
      const height = biscuit.root.position.y;
      highest = Math.max(highest, height);
      const time = motion.gait.jump;
      if (time === undefined) return;
      expect(time).toBeGreaterThanOrEqual(last);
      last = time;
      expect(action(motion, 'jump').time).toBeCloseTo(time, 9);
      if (height > 1e-6 && height !== seat.y) {
        airborne += 1;
        // In the air she is in the clip's flight, and all but wholly the leap.
        expect(time).toBeGreaterThanOrEqual((jump.marks.takeoff ?? 0) - 1e-6);
        expect(time).toBeLessThanOrEqual((jump.marks.landing ?? 0) + 1e-6);
        expect(shares(motion).jump).toBeGreaterThan(0.85);
        // Her shadow lies on what is under her: the floor, then the seat.
        expect([0, seat.y]).toContain(motion.gait.ground);
      }
    });
    expect(highest).toBeCloseTo(seat.y + 0.16, 2);
    // A real leap onto a chair is about half a second in the air.
    expect(airborne * DT).toBeGreaterThan(0.4);
    expect(airborne * DT).toBeLessThan(0.7);
    expect(biscuit.root.position.distanceTo(seat)).toBeLessThan(1e-6);
    expect(shares(motion).jump).toBe(0);
  });

  it('retargets a walk from where she is, and a light look does not restart it', async () => {
    const { biscuit, motion, arrived } = await fixture();
    motion.apply(walkingTo('bed'));
    run(motion, 3);
    const position = biscuit.root.position.clone();
    const next = walkingTo('toy');
    motion.apply(next);
    expect(biscuit.root.position.toArray()).toEqual(position.toArray());
    motion.apply({ ...next, lookAt: { item: 'lamp' }, lights: { lamp: false, strings: false } });
    motion.update(DT);
    // No jump in where she is, however her mind changed.
    expect(biscuit.root.position.distanceTo(position)).toBeLessThan(0.01);
    run(motion, 40);
    expect(arrived).toHaveBeenCalledTimes(1);
    expect(
      biscuit.root.position.distanceTo(cabin.approaches.toy.getWorldPosition(new Vector3()))
    ).toBeLessThan(1e-6);
  });

  it('covers ground only as far as she is in her gait, so a pose she is leaving is not dragged', async () => {
    const { biscuit, motion } = await fixture();
    const turn = entry('turn.left');
    const spin = (turn.turn * DEGREES) / turn.seconds;
    motion.apply({ ...state, activity: 'drink' });
    run(motion, 2);
    // The bed is behind her: she turns on the spot first, out of a pose with her head down.
    motion.apply(walkingTo('bed'));
    const heading = biscuit.root.quaternion.clone();
    let turned = 0;
    run(motion, 1.5, () => {
      const rate = heading.angleTo(biscuit.root.quaternion) / DT;
      heading.copy(biscuit.root.quaternion);
      turned += rate * DT;
      // No faster than the share of her that is turning.
      expect(rate).toBeLessThanOrEqual((1 - (shares(motion).drink ?? 0)) * spin + 1e-6);
    });
    expect(turned).toBeGreaterThan(1);
    expect(shares(motion).drink).toBe(0);
  });

  it('tells of a place only once she is posed for the frame', async () => {
    const { biscuit, motion, reached } = await fixture();
    const paw = biscuit.bones.get('front.paw.L');
    if (!paw) throw new Error('front.paw.L');
    const where = (): Vector3 => {
      biscuit.root.updateMatrixWorld(true);
      return paw.getWorldPosition(new Vector3());
    };
    // What the page applies from a report is laid over the pose she is in as it hears.
    const told: Vector3[] = [];
    reached.mockImplementation(() => {
      told.push(where());
    });
    motion.apply(walkingTo('toy'));
    let heard = 0;
    for (let time = 0; time < 40 && told.length < 2; time += DT) {
      motion.update(DT);
      if (told.length > heard) expect(told[heard]?.distanceTo(where())).toBe(0);
      heard = told.length;
    }
    expect(told.length).toBe(2);
  });

  it('survives an arrival that turns motion off', async () => {
    const switched: { off?: () => void } = {};
    const { motion, arrived } = await fixture(() => switched.off?.());
    switched.off = () => {
      motion.reset();
    };
    motion.apply(walkingTo('toy'));
    expect(() => {
      run(motion, 40);
    }).not.toThrow();
    expect(arrived).toHaveBeenCalledTimes(1);
    expect(CORE_CLIPS.some((name) => action(motion, name).isScheduled())).toBe(false);
  });
});

describe('the life the clips do not carry', () => {
  async function idling() {
    const { biscuit } = await fixture();
    const idle = createIdle(biscuit, cabin, createFakeRandom());
    const bone = (name: string): Bone => biscuit.bones.get(name) as Bone;
    const pose = (name: string): Quaternion => bone(name).quaternion.clone();
    /** One frame as the scene runs it: last frame's offsets off, then this frame's on. */
    const frame = (next: SceneState = state, gait?: Gait): void => {
      idle.clear();
      idle.update(next, DT, gait);
    };
    const play = (seconds: number, next: SceneState = state, each?: () => void): void => {
      for (let time = 0; time < seconds - 1e-9; time += DT) {
        frame(next);
        each?.();
      }
    };
    return { biscuit, idle, bone, pose, frame, play };
  }

  it('breathes: ribs that swell without pumping her legs, deeper and slower asleep', async () => {
    const { idle, bone, play } = await idling();
    const chest = bone('chest');
    const leg = bone('front.upper.L');
    const scale = chest.scale.x;
    const shoulder = leg.position.clone();
    const breathing = (seconds: number, next: SceneState) => {
      const swell: number[] = [];
      play(seconds, next, () => {
        swell.push(chest.scale.x / scale);
        // What hangs off her chest stays where it was.
        expect(
          leg.position
            .clone()
            .multiplyScalar(chest.scale.x / scale)
            .distanceTo(shoulder)
        ).toBeLessThan(1e-9);
      });
      const breaths = swell.flatMap((value, index) =>
        index > 0 && value >= 1 && (swell[index - 1] as number) < 1 ? [index * DT] : []
      );
      return {
        deepest: Math.max(...swell) - 1,
        shallowest: 1 - Math.min(...swell),
        // Seconds from one breath in to the next.
        every: ((breaths.at(-1) ?? 0) - (breaths[0] ?? 0)) / (breaths.length - 1)
      };
    };
    const awake = breathing(12, state);
    expect(awake.deepest).toBeCloseTo(0.02, 3);
    expect(awake.shallowest).toBeCloseTo(0.02, 3);
    expect(awake.every).toBeCloseTo(1 / 0.33, 1);
    play(10, { ...state, activity: 'sleep' });
    const asleep = breathing(18, { ...state, activity: 'sleep' });
    expect(asleep.deepest).toBeCloseTo(0.04, 2);
    expect(asleep.every).toBeCloseTo(1 / 0.22, 1);
    idle.clear();
    expect(chest.scale.x).toBe(scale);
    expect(leg.position.equals(shoulder)).toBe(true);
  });

  it('looks at what was tapped, head before neck, no further than a neck turns, and then away again', async () => {
    const { biscuit, bone, pose, frame, play } = await idling();
    const head = bone('head');
    const neck = bone('neck');
    const [headPose, neckPose] = [pose('head'), pose('neck')];
    const looking: SceneState = { ...state, lookAt: { x: 5, z: 0.01 } };
    const mouth = (): Vector3 => {
      biscuit.root.updateMatrixWorld(true);
      return MOUTH.clone().applyMatrix4(head.matrixWorld);
    };
    const ahead = mouth();
    play(0.1, looking);
    // Her head has gone further than her neck: it leads.
    expect(head.quaternion.angleTo(headPose)).toBeGreaterThan(neck.quaternion.angleTo(neckPose));
    play(1.4, looking);
    // To her left, forty degrees between them and no more, and down toward the floor.
    expect(neck.quaternion.angleTo(neckPose)).toBeGreaterThan(15 * DEGREES);
    expect(head.quaternion.angleTo(headPose)).toBeGreaterThan(15 * DEGREES);
    expect(head.quaternion.angleTo(headPose) + neck.quaternion.angleTo(neckPose)).toBeLessThan(
      48 * DEGREES
    );
    // She stands facing +Z, so a tap at +X is to her left: that way, and down.
    expect(mouth().x - ahead.x).toBeGreaterThan(0.05);
    expect(mouth().y - ahead.y).toBeLessThan(-0.003);
    // It holds her for a few seconds and no longer.
    play(4.5, looking);
    expect(head.quaternion.angleTo(headPose)).toBeLessThan(1 * DEGREES);
    expect(neck.quaternion.angleTo(neckPose)).toBeLessThan(1 * DEGREES);
    // The same thing tapped again is looked at again; the other side, the other way.
    play(1.5, { ...state, lookAt: { x: 5, z: 0.01 } });
    expect(mouth().x - ahead.x).toBeGreaterThan(0.05);
    play(1.5, { ...state, lookAt: { x: -5, z: 0.01 } });
    expect(mouth().x - ahead.x).toBeLessThan(-0.05);
    play(4.5, state);
    // What is behind her she turns toward as far as a neck goes.
    play(1.5, { ...state, lookAt: { x: 0.01, z: -5 } });
    expect(mouth().x - ahead.x).toBeGreaterThan(0.05);
    // Straight behind is either side: she does not swing across for it.
    play(1.5, { ...state, lookAt: { x: -0.01, z: -5 } });
    expect(mouth().x - ahead.x).toBeGreaterThan(0.05);
    play(4.5, state);
    // Busy, she gives it half a look; asleep, she only stirs.
    const turned = (): number =>
      head.quaternion.angleTo(headPose) + neck.quaternion.angleTo(neckPose);
    play(1.5, { ...state, activity: 'play', lookAt: { x: 5, z: 0.02 } });
    expect(turned()).toBeGreaterThan(15 * DEGREES);
    expect(turned()).toBeLessThan(26 * DEGREES);
    play(4.5, state);
    for (const activity of ['sleep', 'drink'] as const) {
      play(1.5, { ...state, activity, lookAt: { x: 5, z: activity === 'sleep' ? 0.03 : 0.04 } });
      expect(turned()).toBeGreaterThan(5 * DEGREES);
      expect(turned()).toBeLessThan(14 * DEGREES);
      play(4.5, state);
    }
    // On a walk her head goes first into a turn.
    const turning: Gait = { walk: 0.5, turn: 0.5, jump: undefined, ground: 0, lean: 0.6 };
    for (let index = 0; index < 60; index += 1) frame({ ...state, activity: 'walk' }, turning);
    expect(head.quaternion.angleTo(headPose) + neck.quaternion.angleTo(neckPose)).toBeCloseTo(
      0.3,
      1
    );
  });

  it('wags by what she is doing, from the root of her tail, with the rest following', async () => {
    const { bone, pose, play } = await idling();
    const root = bone('tail.1');
    const rootPose = pose('tail.1');
    const tip = bone('tail.6');
    const tipPose = pose('tail.6');
    const widest = (seconds: number, next: SceneState) => {
      let wag = 0;
      let follow = 0;
      play(seconds, next, () => {
        wag = Math.max(wag, root.quaternion.angleTo(rootPose));
        follow = Math.max(follow, tip.quaternion.angleTo(tipPose));
      });
      return { wag, follow };
    };
    play(1);
    const standing = widest(3, state);
    expect(standing.wag).toBeCloseTo(6 * DEGREES, 2);
    // The rest of her tail is not keyed: it swings because its root does.
    expect(standing.follow).toBeGreaterThan(0.2 * DEGREES);
    play(1, { ...state, activity: 'pet', resume: { activity: 'idle.stand', elapsed: 0 } });
    const petted = widest(2, {
      ...state,
      activity: 'pet',
      resume: { activity: 'idle.stand', elapsed: 0 }
    });
    expect(petted.wag).toBeCloseTo(16 * DEGREES, 2);
    expect(petted.follow).toBeGreaterThan(standing.follow);
    play(2, { ...state, activity: 'walk' });
    expect(widest(2, { ...state, activity: 'walk' }).wag).toBeLessThan(0.1 * DEGREES);
  });

  it('flicks an ear now and then, and lies as she was drawn when asleep', async () => {
    const { idle, bone, pose, play } = await idling();
    const left = bone('ear.1.L');
    const right = bone('ear.1.R');
    const [leftPose, rightPose, tailPose] = [pose('ear.1.L'), pose('ear.1.R'), pose('tail.1')];
    play(5.9);
    expect(left.quaternion.angleTo(leftPose)).toBeLessThan(1e-6);
    let flick = 0;
    play(0.4, state, () => {
      flick = Math.max(flick, left.quaternion.angleTo(leftPose));
      expect(right.quaternion.angleTo(rightPose)).toBeLessThan(1e-6);
    });
    expect(flick).toBeGreaterThan(13 * DEGREES);
    expect(flick).toBeLessThanOrEqual(14 * DEGREES + 1e-9);
    play(10, { ...state, activity: 'sleep' });
    for (const [item, was] of [
      [left, leftPose],
      [right, rightPose],
      [bone('tail.1'), tailPose]
    ] as const)
      expect(item.quaternion.angleTo(was)).toBeLessThan(1e-4);
    // Nothing of any of it is left behind once it is taken off.
    idle.clear();
    expect(left.quaternion.toArray()).toEqual(leftPose.toArray());
    expect(bone('tail.1').quaternion.toArray()).toEqual(tailPose.toArray());
  });
});

describe('the frame loop', () => {
  it('subscribes once, clamps long gaps, stops immediately, restarts without catch-up and stops on failure', () => {
    const frames = createFakeFrames();
    const each = vi.spyOn(frames, 'each');
    const tick = vi.fn();
    const failed = vi.fn();
    const loop = createFrameLoop(frames, tick, failed);
    frames.step(500);
    expect(each).not.toHaveBeenCalled();
    expect(loop.running).toBe(false);
    loop.start();
    loop.start();
    expect(each).toHaveBeenCalledTimes(1);
    expect(loop.running).toBe(true);
    frames.step(1000);
    frames.step(1100);
    frames.step(1116);
    expect(tick.mock.calls).toEqual([[0], [0.05], [0.016]]);
    loop.stop();
    expect(loop.running).toBe(false);
    frames.step(5000);
    expect(tick).toHaveBeenCalledTimes(3);
    loop.start();
    frames.step(6000);
    expect(tick).toHaveBeenLastCalledWith(0);
    tick.mockImplementationOnce(() => {
      throw new Error('draw failed');
    });
    frames.step(6016);
    expect(failed).toHaveBeenCalledOnce();
    frames.step(6032);
    expect(tick).toHaveBeenCalledTimes(5);
  });
});
