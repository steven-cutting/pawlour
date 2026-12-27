import { beforeAll, describe, expect, it } from 'vitest';
import { Object3D, Vector3 } from 'three';
import { GRAVITY } from '../src/lib/domain/physics';
import type { ClipTable } from '../src/routes/scene/biscuit';
import { requireCabin } from '../src/routes/scene/cabin';
import type { Cabin } from '../src/routes/scene/cabin';
import { createWalk, paceOf, pathTo, walkingSpeed } from '../src/routes/scene/walk';
import type { Pace } from '../src/routes/scene/walk';
import { asset } from './helpers/scene';

/** Round figures near her real ones, so the walker is tested without the clips. */
const PACE: Pace = { speed: 0.42, spin: 1.4, crouch: 0.3, flight: 0.4, jump: 1.2 };
const DT = 1 / 60;
let cabin: Cabin;
beforeAll(async () => {
  cabin = requireCabin((await asset('src/lib/assets/cabin.glb')).scene);
});

function place(node: string): Vector3 {
  let found: Object3D | undefined;
  cabin.root.traverse((item) => {
    if ((item.userData.name ?? item.name) === node) found = item;
  });
  if (!found) throw new Error(`no ${node}`);
  return found.getWorldPosition(new Vector3());
}

function yawOf(model: Object3D): number {
  return 2 * Math.atan2(model.quaternion.y, model.quaternion.w);
}

/** Walk her until she arrives, keeping what she did each frame. */
function journey(spot: string, from = 'nav.0', yaw = 0, pace = PACE) {
  const model = new Object3D();
  model.position.copy(place(from));
  model.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  const reached: string[] = [];
  const walk = createWalk(model, cabin, pace, (node) => reached.push(node));
  walk.apply(spot);
  const frames: {
    position: Vector3;
    yaw: number;
    walk: number;
    turn: number;
    jump: number | undefined;
    ground: number;
  }[] = [];
  const record = (): void => {
    frames.push({ position: model.position.clone(), yaw: yawOf(model), ...walk.gait });
  };
  record();
  const step = (dt = DT): boolean => {
    const arrived = walk.update(dt);
    record();
    return arrived;
  };
  const run = (limit = 40): boolean => {
    for (let time = 0; time < limit; time += DT) if (step()) return true;
    return false;
  };
  return { model, walk, reached, frames, step, run };
}

function speeds(frames: { position: Vector3 }[]): number[] {
  return frames.slice(1).map((frame, index) => {
    const before = (frames[index] as { position: Vector3 }).position;
    return Math.hypot(frame.position.x - before.x, frame.position.z - before.z) / DT;
  });
}

describe('the rates her clips were authored at', () => {
  const table: ClipTable = {
    height: 3,
    clips: [
      { name: 'walk', seconds: 0.5, loop: true, stride: 1.5, turn: 0, loopFrom: 0, marks: {} },
      { name: 'turn.left', seconds: 0.5, loop: true, stride: 0, turn: 90, loopFrom: 0, marks: {} },
      {
        name: 'turn.right',
        seconds: 0.5,
        loop: true,
        stride: 0,
        turn: -90,
        loopFrom: 0,
        marks: {}
      },
      {
        name: 'jump',
        seconds: 1.2,
        loop: false,
        stride: 0,
        turn: 0,
        loopFrom: 0,
        marks: { takeoff: 0.3, landing: 0.7 }
      }
    ]
  };
  const without = (name: string): ClipTable => ({
    ...table,
    clips: table.clips.filter((clip) => clip.name !== name)
  });

  it('moves her as fast as the walk steps, turns and leaps', () => {
    expect(walkingSpeed(table, 0.2)).toBeCloseTo(0.6);
    const pace = paceOf(table, 0.2);
    expect(pace.speed).toBeCloseTo(0.6);
    expect(pace.spin).toBeCloseTo(Math.PI);
    expect(pace.crouch).toBe(0.3);
    expect(pace.flight).toBeCloseTo(0.4);
    expect(pace.jump).toBe(1.2);
  });

  it('refuses a table that cannot say how', () => {
    expect(() => walkingSpeed(without('walk'), 1)).toThrow('walk timing');
    expect(() => paceOf(without('turn.left'), 1)).toThrow('turn.left timing');
    expect(() =>
      paceOf(
        {
          ...table,
          clips: table.clips.map((clip) => (clip.name === 'jump' ? { ...clip, marks: {} } : clip))
        },
        1
      )
    ).toThrow('takeoff and landing');
    expect(() =>
      paceOf(
        {
          ...table,
          clips: table.clips.map((clip) =>
            clip.name === 'turn.left' ? { ...clip, turn: 0 } : clip
          )
        },
        1
      )
    ).toThrow('positive authored turn');
    const changed = (name: string, change: Partial<ClipTable['clips'][number]>): ClipTable => ({
      ...table,
      clips: table.clips.map((clip) => (clip.name === name ? { ...clip, ...change } : clip))
    });
    expect(() => paceOf(changed('turn.right', { turn: -80 }), 1)).toThrow('mirrored');
    // A stride of the walk is blended with a stride of a turn, so they take the same time.
    expect(() => paceOf(changed('turn.left', { seconds: 0.6 }), 1)).toThrow('same length');
    expect(() => paceOf(changed('turn.right', { seconds: 0.4 }), 1)).toThrow('same length');
  });
});

describe('how she covers the floor', () => {
  it('gathers speed, holds her pace, and eases to a stop exactly on the spot, facing it', () => {
    const { model, frames, reached, run } = journey('item.jar.approach');
    expect(run()).toBe(true);
    // From a stand: the first frame gathers no more speed than any other.
    const pace = [0, ...speeds(frames)];
    expect(Math.max(...pace)).toBeLessThanOrEqual(PACE.speed + 1e-6);
    expect(Math.max(...pace)).toBeGreaterThan(PACE.speed * 0.95);
    // No frame gains more speed than her legs can give her, and none sheds more: she is
    // down to a creep before she stops, the last frame included.
    for (let index = 1; index < pace.length; index += 1) {
      const gained = (pace[index] as number) - (pace[index - 1] as number);
      expect(gained).toBeLessThan(1.2 * DT + 1e-6);
      expect(gained).toBeGreaterThan(-1.2 * DT - 0.05);
    }
    expect(model.position.distanceTo(place('item.jar.approach'))).toBeLessThan(1e-9);
    // The jar's spot faces +Z in the room, which is yaw 0 for her.
    expect(Math.abs(yawOf(model))).toBeLessThan(1e-6);
    expect(reached).toEqual(['nav.0', 'nav.5', 'item.jar.approach']);
  });

  it('goes where she is facing: she never slides sideways', () => {
    const { frames, run } = journey('item.water.approach');
    run();
    for (let index = 1; index < frames.length; index += 1) {
      const before = frames[index - 1] as (typeof frames)[number];
      const after = frames[index] as (typeof frames)[number];
      const step = after.position.clone().sub(before.position);
      const moved = Math.hypot(step.x, step.z);
      // The last three centimetres onto a spot are a shuffle, whichever way she faces.
      const shuffle = ['nav.0', 'item.water.approach'].some(
        (node) => after.position.distanceTo(place(node)) < 0.031
      );
      if (moved < 1e-4 || after.jump !== undefined || shuffle) continue;
      const along = (step.x * Math.sin(after.yaw) + step.z * Math.cos(after.yaw)) / moved;
      expect(along).toBeGreaterThan(0.999);
    }
  });

  it('rounds a corner of the path, slowing to lean into it and never standing idle', () => {
    const { frames, reached, run } = journey('item.water.approach');
    expect(run()).toBe(true);
    expect(reached).toEqual(['nav.0', 'nav.3', 'item.water.approach']);
    const pace = speeds(frames);
    const corner = frames.findIndex(
      (frame) => frame.position.distanceTo(place('nav.3')) < 0.31 && frame.position.x < -1
    );
    expect(corner).toBeGreaterThan(0);
    // She was at her full pace coming to it, and is slower through it.
    expect(pace[corner - 20]).toBeCloseTo(PACE.speed, 3);
    expect(Math.min(...pace.slice(corner, corner + 40))).toBeLessThan(PACE.speed * 0.8);
    // From her first step to her last she is always walking, turning, or both.
    for (const frame of frames.slice(1, -1))
      expect(frame.walk + Math.abs(frame.turn)).toBeGreaterThan(0);
  });

  it('spends each stride once: what turns her does not also carry her', () => {
    const { frames, run } = journey('item.water.approach', 'nav.0', 2);
    run();
    const pace = speeds(frames);
    for (let index = 1; index < frames.length; index += 1) {
      const frame = frames[index] as (typeof frames)[number];
      const before = frames[index - 1] as (typeof frames)[number];
      expect(frame.walk + Math.abs(frame.turn)).toBeLessThanOrEqual(1 + 1e-9);
      // The shares she reports are the speed and the turn she was moved by.
      // (The frame that puts her on a spot moves her the last millimetres and reports none.)
      expect(Math.abs((pace[index - 1] as number) - frame.walk * PACE.speed) * DT).toBeLessThan(
        frame.walk === 0 ? 0.0035 : 1e-6
      );
      const turned = Math.atan2(Math.sin(frame.yaw - before.yaw), Math.cos(frame.yaw - before.yaw));
      // (As does the frame that puts her on a heading, the last tenth of a radian a second.)
      expect(Math.abs(turned / DT)).toBeLessThanOrEqual(
        Math.abs(frame.turn) * PACE.spin + (frame.turn === 0 ? 0.15 : 1e-6)
      );
    }
  });

  it('turns on the spot, easing in and out, for a way that lies behind her', () => {
    // The toy lies toward +Z of the middle of the room; she starts facing away from it.
    const { frames, step } = journey('item.toy.approach', 'nav.0', Math.PI);
    const start = place('nav.0');
    let turning = 0;
    let previous = 0;
    for (let index = 0; index < 600; index += 1) {
      step();
      const frame = frames.at(-1) as (typeof frames)[number];
      if (frame.walk > 0) break;
      turning += 1;
      // On the spot: she has not left it.
      expect(frame.position.distanceTo(start)).toBeLessThan(1e-9);
      const before = frames.at(-2) as (typeof frames)[number];
      const rate =
        Math.atan2(Math.sin(frame.yaw - before.yaw), Math.cos(frame.yaw - before.yaw)) / DT;
      expect(Math.abs(rate)).toBeLessThanOrEqual(PACE.spin + 1e-6);
      expect(Math.abs(frame.turn)).toBeLessThanOrEqual(1 + 1e-9);
      // The turn clip's share is her turning rate, so its paws keep their places.
      expect(frame.turn * PACE.spin).toBeCloseTo(rate, 1);
      expect(Math.abs(rate - previous)).toBeLessThan(9 * DT + 1e-6);
      previous = rate;
    }
    expect(turning).toBeGreaterThan(30);
    expect(turning).toBeLessThan(200);
  });

  it('slows into the facing she stops in: no turn ends in a step', () => {
    const { frames, run } = journey('item.jar.approach', 'nav.0', Math.PI);
    expect(run()).toBe(true);
    for (let index = 1; index < frames.length; index += 1) {
      const lost =
        Math.abs((frames[index - 1] as (typeof frames)[number]).turn) -
        Math.abs((frames[index] as (typeof frames)[number]).turn);
      // An eighth of the turn clip's share is the most that goes in a frame, the one that
      // puts her on the heading; the motion layer lets go of it more slowly still.
      expect(lost).toBeLessThan(0.125);
    }
  });

  it('does nothing in no time, and nothing without somewhere to go', () => {
    const { model, walk, step } = journey('item.toy.approach');
    step(0.5);
    const position = model.position.clone();
    const quaternion = model.quaternion.clone();
    expect(step(0)).toBe(false);
    expect(model.position.equals(position)).toBe(true);
    expect(model.quaternion.equals(quaternion)).toBe(true);
    walk.apply(undefined);
    expect(step()).toBe(false);
    expect(walk.gait).toMatchObject({ walk: 0, turn: 0, jump: undefined, lean: 0 });
  });
});

describe('what she cannot step onto she leaps', () => {
  it('stops, faces the chair, crouches, and flies an arc only gravity bends', () => {
    const { model, frames, reached, run } = journey('spot.chair');
    expect(run()).toBe(true);
    const seat = place('spot.chair');
    expect(model.position.distanceTo(seat)).toBeLessThan(1e-9);
    expect(reached).toEqual(['nav.0', 'nav.2', 'spot.chair']);
    const air = frames.filter((frame) => frame.position.y > 1e-6 && frame.position.y < seat.y + 1);
    const first = frames.indexOf(air[0] as (typeof frames)[number]);
    const flight = frames.slice(first - 1).filter((frame) => frame.jump !== undefined);
    // Before her paws leave the floor she has stopped, at the foot of the chair, facing it.
    const takeoff = frames[first - 1] as (typeof frames)[number];
    expect(takeoff.position.distanceTo(place('nav.2'))).toBeLessThan(1e-9);
    expect(takeoff.walk).toBe(0);
    expect(Math.sin(takeoff.yaw)).toBeCloseTo(1, 6);
    // She crouched first: the clip was already under way.
    expect(takeoff.jump).toBeCloseTo(PACE.crouch, 1);
    // In the air nothing pushes her: steady over the ground, and falling at g.
    const heights = flight.map((frame) => frame.position.y).filter((y) => y > 1e-6);
    const rising = heights.slice(1, 12);
    for (let index = 2; index < rising.length; index += 1) {
      const bend =
        ((rising[index] as number) -
          2 * (rising[index - 1] as number) +
          (rising[index - 2] as number)) /
        (DT * DT);
      expect(bend).toBeCloseTo(-GRAVITY, 3);
    }
    expect(Math.max(...heights)).toBeCloseTo(seat.y + 0.16, 2);
    const across = speeds(frames.slice(first, first + 12));
    for (const speed of across) expect(speed).toBeCloseTo(across[0] as number, 6);
    // The clip runs on through the landing, and her shadow is under her on the seat.
    expect(Math.max(...frames.map((frame) => frame.jump ?? 0))).toBeGreaterThan(PACE.jump - 0.2);
    expect(frames.at(-1)?.ground).toBeCloseTo(seat.y);
    // She ends facing out of the chair.
    expect(Math.sin(yawOf(model))).toBeCloseTo(-1, 6);
  });

  it('leaps down again, and over the rim of her bed', () => {
    const down = journey('item.toy.approach', 'spot.chair', -Math.PI / 2);
    expect(down.run()).toBe(true);
    expect(down.reached.slice(0, 2)).toEqual(['nav.2', 'nav.4']);
    expect(Math.max(...down.frames.map((frame) => frame.position.y))).toBeCloseTo(0.42 + 0.16, 2);
    expect(down.model.position.y).toBe(0);
    const bed = journey('spot.bed');
    expect(bed.run()).toBe(true);
    expect(bed.reached).toEqual(['nav.0', 'nav.1', 'spot.bed']);
    expect(Math.max(...bed.frames.map((frame) => frame.position.y))).toBeCloseTo(0.06 + 0.16, 2);
    expect(bed.model.position.distanceTo(place('spot.bed'))).toBeLessThan(1e-9);
  });

  it('keeps a change of mind in the air until she has landed', () => {
    const { model, walk, frames, step, run } = journey('spot.chair');
    for (let index = 0; index < 2000; index += 1) {
      step();
      if (model.position.y > 0.2) break;
    }
    const seat = place('spot.chair');
    walk.apply('item.water.approach');
    step();
    // Still on her arc to the seat.
    for (let index = 0; index < 60 && model.position.y !== seat.y; index += 1) step();
    expect(model.position.distanceTo(seat)).toBeLessThan(1e-9);
    expect(run()).toBe(true);
    expect(model.position.distanceTo(place('item.water.approach'))).toBeLessThan(1e-9);
    // And she never passed through the air to get there, but came down first.
    const after = frames.slice(frames.findIndex((frame) => frame.position.y === seat.y));
    expect(Math.max(...after.map((frame) => frame.position.y))).toBeCloseTo(seat.y + 0.16, 2);
  });
});

describe('a change of mind on the way', () => {
  it('carries on from where she is, by the shorter way round', () => {
    const { model, walk, reached, frames, step, run } = journey('item.water.approach');
    for (let time = 0; time < 2.5; time += DT) step();
    const turned = model.position.clone();
    const changed = frames.length;
    // Partway from the middle of the room toward the bowls: the lamp is back the way she came.
    expect(turned.x).toBeLessThan(-0.4);
    walk.apply('item.lamp.approach');
    step();
    expect(model.position.distanceTo(turned)).toBeLessThan(PACE.speed * DT + 1e-9);
    expect(run()).toBe(true);
    // A change of mind sheds her speed as a stop does, never in a frame.
    const pace = speeds(frames);
    for (let index = changed - 2; index < changed + 60; index += 1)
      expect(Math.abs((pace[index] as number) - (pace[index - 1] as number))).toBeLessThan(
        1.2 * DT + 1e-6
      );
    expect(reached).toEqual(['nav.0', 'nav.0', 'nav.6', 'item.lamp.approach']);
    expect(model.position.distanceTo(place('item.lamp.approach'))).toBeLessThan(1e-9);
  });

  it('remembers the stretch she is on through a second change of mind', () => {
    for (const passed of [1, 2]) {
      const { walk, reached, frames, step, run } = journey('item.water.approach');
      // On the way to the corner, and then past it on the last stretch to the bowl.
      for (let time = 0; time < 60 && reached.length < passed; time += DT) step();
      for (let index = 0; index < (passed === 1 ? 150 : 30); index += 1) step();
      expect(reached).toHaveLength(passed);
      const turned = frames.length;
      const far = (frames.at(-1) as (typeof frames)[number]).position.distanceTo(place('nav.0'));
      walk.apply('item.toy.approach');
      step();
      walk.apply('item.water.approach');
      expect(run()).toBe(true);
      // She goes on to the bowl: she does not walk back the way she came first.
      expect(reached.slice(passed)).not.toContain('nav.0');
      expect(reached.at(-1)).toBe('item.water.approach');
      for (const frame of frames.slice(turned))
        expect(frame.position.distanceTo(place('nav.0'))).toBeGreaterThan(far - 0.01);
    }
  });

  it('only turns when she is asked for the spot she is on', () => {
    const { model, walk, reached, frames, step, run } = journey('spot.bed');
    expect(run()).toBe(true);
    const leaps = (): number =>
      frames.filter((frame, index) => frame.jump === 0 && frames[index - 1]?.jump === undefined)
        .length;
    expect(leaps()).toBe(1);
    // Sent off, and called back while she is still turning round in her bed.
    walk.apply('item.water.approach');
    for (let index = 0; index < 20; index += 1) step();
    expect(model.position.distanceTo(place('spot.bed'))).toBeLessThan(1e-9);
    walk.apply('spot.bed');
    expect(run()).toBe(true);
    expect(leaps()).toBe(1);
    expect(model.position.distanceTo(place('spot.bed'))).toBeLessThan(1e-9);
    expect(reached.filter((node) => node === 'spot.bed')).toHaveLength(1);
    // Under a millimetre off it is on it, and she is put on it exactly.
    model.position.x += 0.0005;
    walk.apply('item.water.approach');
    walk.apply('spot.bed');
    expect(run()).toBe(true);
    expect(model.position.distanceTo(place('spot.bed'))).toBeLessThan(1e-9);
  });

  it('plans from the nearer end of the stretch she is on', () => {
    const start = place('nav.0').lerp(place('nav.3'), 0.9);
    expect(
      pathTo(cabin, start, 'item.food.approach', ['nav.0', 'nav.3']).map((p) => p.name)
    ).toEqual(['nav.3', 'item.food.approach']);
    expect(
      pathTo(cabin, start, 'item.lamp.approach', ['nav.0', 'nav.3']).map((p) => p.name)
    ).toEqual(['nav.0', 'nav.6', 'item.lamp.approach']);
    expect(() => pathTo(cabin, start, 'spot.nowhere')).toThrow('missing walk target');
  });
});
