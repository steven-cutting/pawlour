import { describe, expect, it } from 'vitest';
import { Bone, BufferAttribute, Object3D, Vector3, Vector4 } from 'three';
import clips from '../src/lib/assets/biscuit.clips.json';
import { GRAVITY } from '../src/lib/domain/physics';
import { requireBiscuit } from '../src/routes/scene/biscuit';
import { disposeObjects } from '../src/routes/scene/scene';
import { createToy, MOUTH } from '../src/routes/scene/toy';
import { asset } from './helpers/scene';

const DT = 1 / 60;
const MARKS = { grab: 1, drop: 2, pat: 3, tap: 3.5 };

function stage() {
  const room = new Object3D();
  const rope = new Object3D();
  rope.position.set(0.4, 0.03, 0.1);
  rope.rotation.y = 0.4;
  room.add(rope);
  const head = new Bone();
  head.position.set(0, 0.35, 0);
  room.add(head);
  room.updateMatrixWorld(true);
  const toy = createToy(rope, head, MARKS);
  const home = rope.position.clone();
  const lie = rope.quaternion.clone();
  /** Play the clip from one time to another, a frame at a time. */
  const play = (from: number, to: number, each?: (time: number) => void): void => {
    for (let time = from; time < to - 1e-9; time += DT) {
      toy.update(DT, time);
      each?.(time);
    }
  };
  return { rope, head, toy, home, lie, play };
}

describe('the rope she plays with', () => {
  it('lies where it lives until she takes it', () => {
    const { rope, toy, home, play } = stage();
    for (let index = 0; index < 30; index += 1) toy.update(DT, undefined);
    play(0, 1);
    expect(rope.position.distanceTo(home)).toBeLessThan(1e-9);
  });

  it('is in her mouth from the grab to the drop, and goes where her head goes', () => {
    const { rope, head, home, play } = stage();
    play(0, 1.5);
    const held = rope.position.clone();
    expect(held.distanceTo(home)).toBeGreaterThan(0.2);
    expect(held.y).toBeGreaterThan(head.position.y);
    head.position.x += 0.1;
    head.rotation.y = 0.5;
    head.updateMatrixWorld(true);
    play(1.5, 1.9);
    // The same place in her head, wherever her head now is.
    const mouth = head.worldToLocal(rope.position.clone());
    head.position.x -= 0.1;
    head.rotation.y = 0;
    head.updateMatrixWorld(true);
    expect(mouth.distanceTo(head.worldToLocal(held.clone()))).toBeLessThan(1e-3);
    // And it turned with her head.
    expect(rope.quaternion.angleTo(stage().lie)).toBeCloseTo(0.5, 2);
  });

  it('stays in her mouth through a shake, once she has taken it', () => {
    const { rope, head, play } = stage();
    play(0, 1.3);
    const held = head.worldToLocal(rope.position.clone());
    // Her head goes two metres a second one way and then the other.
    play(1.3, 1.9, (time) => {
      expect(head.worldToLocal(rope.position.clone()).distanceTo(held)).toBeLessThan(1e-9);
      head.position.x += (time < 1.6 ? 2 : -2) * DT;
      head.updateMatrixWorld(true);
    });
  });

  it('falls as anything falls when she lets go, and lies where it lands', () => {
    const { rope, home, play } = stage();
    play(0, 2);
    const heights: number[] = [];
    play(2, 2.12, () => heights.push(rope.position.y));
    for (let index = 2; index < heights.length; index += 1) {
      const bend =
        ((heights[index] as number) -
          2 * (heights[index - 1] as number) +
          (heights[index - 2] as number)) /
        (DT * DT);
      expect(bend).toBeCloseTo(-GRAVITY, 6);
    }
    play(2.12, 2.9);
    expect(rope.position.y).toBe(home.y);
    // Under her mouth, not back where it lives: nothing has moved it there yet.
    const landed = rope.position.clone();
    expect(Math.hypot(landed.x - home.x, landed.z - home.z)).toBeGreaterThan(0.2);
    play(2.9, 2.98);
    expect(rope.position.distanceTo(landed)).toBeLessThan(1e-3);
  });

  it('is knocked back to where it lives by her paw, and lies flat again', () => {
    const { rope, home, lie, play } = stage();
    play(0, 3);
    const before = Math.hypot(rope.position.x - home.x, rope.position.z - home.z);
    play(3, 3.1);
    const after = Math.hypot(rope.position.x - home.x, rope.position.z - home.z);
    expect(after).toBeLessThan(before * 0.6);
    play(3.1, 5);
    expect(rope.position.distanceTo(home)).toBeLessThan(1e-3);
    expect(rope.quaternion.angleTo(lie)).toBeLessThan(1e-3);
  });

  it('falls where it is if she stops playing with it in her mouth, and goes home on a reset', () => {
    const { rope, toy, home, lie, play } = stage();
    play(0, 1.5);
    for (let index = 0; index < 120; index += 1) toy.update(DT, undefined);
    expect(rope.position.y).toBe(home.y);
    expect(Math.hypot(rope.position.x - home.x, rope.position.z - home.z)).toBeGreaterThan(0.2);
    toy.reset();
    expect(rope.position.equals(home)).toBe(true);
    expect(rope.quaternion.equals(lie)).toBe(true);
  });

  it('is only let fall, not flung, when she is called away mid-shake, and is home before she next takes it', () => {
    const { rope, head, toy, home, play } = stage();
    play(0, 1.2);
    // A shake: her head is going sideways at speed when she is called away.
    play(1.2, 1.5, () => {
      head.position.x += 2.5 * DT;
      head.updateMatrixWorld(true);
    });
    const held = rope.position.clone();
    for (let index = 0; index < 120; index += 1) toy.update(DT, undefined);
    expect(rope.position.y).toBe(home.y);
    expect(Math.hypot(rope.position.x - held.x, rope.position.z - held.z)).toBeLessThan(1e-9);
    // She comes back to play: it is where it lives by the time she reaches for it.
    play(0, 0.9);
    expect(rope.position.distanceTo(home)).toBeLessThan(1e-3);
  });

  it('lies on the floor, never under it, however low she let it go', () => {
    const { rope, head, home, play } = stage();
    head.position.y = -0.5;
    head.updateMatrixWorld(true);
    play(0, 2);
    expect(rope.position.y).toBeLessThan(home.y);
    play(2, 2.1);
    expect(rope.position.y).toBe(home.y);
  });

  it('does nothing in no time', () => {
    const { rope, toy, play } = stage();
    play(0, 1.5);
    const held = rope.position.clone();
    toy.update(0, 1.5);
    expect(rope.position.distanceTo(held)).toBeLessThan(1e-9);
  });

  it('is held at her mouth: just behind the tip of her nose, and a little below it', async () => {
    const biscuit = requireBiscuit(await asset('src/lib/assets/biscuit.glb'), clips);
    biscuit.root.updateMatrixWorld(true);
    const head = biscuit.bones.get('head') as Bone;
    // The tip of her nose: the foremost point of her that only her head moves.
    const nose = new Vector3(0, 0, -Infinity);
    const joints = new Vector4();
    const weights = new Vector4();
    const point = new Vector3();
    for (const mesh of biscuit.meshes) {
      const bone = mesh.skeleton.bones.indexOf(head);
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      if (!position) continue;
      if (!(skinIndex instanceof BufferAttribute && skinWeight instanceof BufferAttribute))
        continue;
      for (let index = 0; index < position.count; index += 1) {
        joints.fromBufferAttribute(skinIndex, index);
        weights.fromBufferAttribute(skinWeight, index);
        let weight = 0;
        for (let slot = 0; slot < 4; slot += 1)
          if (joints.getComponent(slot) === bone) weight += weights.getComponent(slot);
        if (weight < 0.9) continue;
        mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
        if (point.z > nose.z) nose.copy(point);
      }
    }
    const mouth = MOUTH.clone().applyMatrix4(head.matrixWorld);
    // She stands at the origin facing +Z, drawn at her true size, in metres.
    expect(Math.abs(mouth.x - nose.x)).toBeLessThan(0.005);
    expect(nose.z - mouth.z).toBeGreaterThan(0.005);
    expect(nose.z - mouth.z).toBeLessThan(0.04);
    expect(nose.y - mouth.y).toBeGreaterThan(0.005);
    expect(nose.y - mouth.y).toBeLessThan(0.04);
    biscuit.dispose();
    disposeObjects([biscuit.root]);
  });
});
