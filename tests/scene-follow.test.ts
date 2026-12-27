import { describe, expect, it } from 'vitest';
import { Bone, Object3D, Quaternion, Vector3 } from 'three';
import { createFollow } from '../src/routes/scene/follow';
import type { Sway } from '../src/routes/scene/follow';

const DT = 1 / 60;
const LOOSE: Sway = { frequency: 3, damping: 0.3, limit: 1, gravity: 0 };

/** A three-link chain hanging from a body that can be carried about. */
function chain(sway: Sway = LOOSE, hang = new Vector3(0, -0.1, 0)) {
  const body = new Object3D();
  const bones = [new Bone(), new Bone(), new Bone()];
  body.add(bones[0] as Bone);
  bones.forEach((bone, index) => {
    if (index > 0) {
      (bones[index - 1] as Bone).add(bone);
      bone.position.copy(hang);
    }
  });
  body.updateMatrixWorld(true);
  const follow = createFollow([bones], sway);
  const rest = bones.map((bone) => bone.quaternion.clone());
  /** One frame as the scene runs it: the pose is put back, then the springs swing it. */
  const frame = (dt = DT): void => {
    bones.forEach((bone, index) => bone.quaternion.copy(rest[index] as Quaternion));
    follow.update(dt);
    body.updateMatrixWorld(true);
  };
  /** How far the first link's tip is from where the pose alone would hang it. */
  const tip = (): Vector3 => {
    const first = bones[0] as Bone;
    const second = bones[1] as Bone;
    return second
      .getWorldPosition(new Vector3())
      .sub(first.getWorldPosition(new Vector3()))
      .sub(hang.clone().applyQuaternion(body.getWorldQuaternion(new Quaternion())));
  };
  const swing = (): number =>
    Math.max(...bones.map((bone, index) => bone.quaternion.angleTo(rest[index] as Quaternion)));
  return { body, bones, follow, frame, tip, swing };
}

describe('what hangs from her follows her', () => {
  it('leaves a still pose exactly as it was authored', () => {
    const { frame, swing } = chain();
    for (let index = 0; index < 30; index += 1) frame();
    expect(swing()).toBeLessThan(1e-9);
  });

  it('lags what carries it, swings on past when that stops, and settles', () => {
    const { body, frame, tip, swing } = chain();
    frame();
    // Carried off to +X: the tip is left behind as she sets off.
    let behind = Infinity;
    for (let index = 0; index < 12; index += 1) {
      body.position.x += 0.6 * DT;
      frame();
      behind = Math.min(behind, tip().x);
    }
    expect(behind).toBeLessThan(-0.005);
    // The body stops dead; the weight does not.
    let furthest = -Infinity;
    for (let index = 0; index < 30; index += 1) {
      frame();
      furthest = Math.max(furthest, tip().x);
    }
    expect(furthest).toBeGreaterThan(0.003);
    for (let index = 0; index < 240; index += 1) frame();
    expect(swing()).toBeLessThan(1e-3);
  });

  it('hangs as it was drawn from a body carried steadily, however fast', () => {
    const { body, frame, swing } = chain();
    frame();
    let most = 0;
    for (let index = 0; index < 300; index += 1) {
      body.position.x += 0.6 * DT;
      frame();
      most = Math.max(most, swing());
    }
    // It swung as she set off, and the swing died although she is still moving.
    expect(most).toBeGreaterThan(0.05);
    expect(swing()).toBeLessThan(1e-3);
  });

  it('never leaves the pose by more than its limit', () => {
    const { body, frame, swing } = chain({ ...LOOSE, limit: 0.3 });
    frame();
    let most = 0;
    for (let index = 0; index < 60; index += 1) {
      body.position.x += (index < 20 ? 2 : -2) * DT;
      frame();
      most = Math.max(most, swing());
    }
    expect(most).toBeGreaterThan(0.29);
    expect(most).toBeLessThanOrEqual(0.3 + 1e-6);
  });

  it('swings the same on a slow frame as on a fast one', () => {
    const run = (dt: number): number => {
      const { body, frame, tip } = chain();
      frame(dt);
      for (let time = 0; time < 0.1 - 1e-9; time += dt) {
        body.position.x += 0.5 * dt;
        frame(dt);
      }
      return tip().x;
    };
    const fast = run(1 / 120);
    expect(fast).toBeLessThan(-0.003);
    expect(run(1 / 30)).toBeCloseTo(fast, 4);
  });

  it('is not swung by being put somewhere else, once it is told so', () => {
    const { body, follow, frame, swing } = chain();
    frame();
    for (let index = 0; index < 6; index += 1) {
      body.position.x += 0.6 * DT;
      frame();
    }
    expect(swing()).toBeGreaterThan(0.01);
    body.position.set(3, 0, -2);
    follow.reset();
    frame();
    expect(swing()).toBeLessThan(1e-9);
  });

  it('re-applies the swing it has without moving it when no time passes', () => {
    const { body, bones, frame } = chain();
    frame();
    for (let index = 0; index < 6; index += 1) {
      body.position.x += 0.6 * DT;
      frame();
    }
    const before = bones.map((bone) => bone.quaternion.clone());
    frame(0);
    bones.forEach((bone, index) => {
      expect(bone.quaternion.angleTo(before[index] as Quaternion)).toBeLessThan(1e-6);
    });
  });
});

describe('the hang of an ear', () => {
  it('falls toward straight down when her head tips, as far as its weight says', () => {
    const tipped = (gravity: number): Vector3 => {
      // An ear that hangs straight down beside a level head.
      const { body, bones, frame } = chain({ ...LOOSE, damping: 1, gravity });
      frame();
      body.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 3);
      for (let index = 0; index < 240; index += 1) frame();
      const first = bones[0] as Bone;
      const second = bones[1] as Bone;
      return second
        .getWorldPosition(new Vector3())
        .sub(first.getWorldPosition(new Vector3()))
        .normalize();
    };
    // With no weight it stays where the pose has it: tipped over with the head.
    expect(tipped(0).y).toBeCloseTo(-Math.cos(Math.PI / 3), 3);
    // With all its weight it hangs plumb again.
    expect(tipped(1).y).toBeCloseTo(-1, 2);
    const half = tipped(0.5).y;
    expect(half).toBeLessThan(-Math.cos(Math.PI / 3) - 0.1);
    expect(half).toBeGreaterThan(-0.999);
  });
});
