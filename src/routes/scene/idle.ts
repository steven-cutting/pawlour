import { Box3, Quaternion, Vector3 } from 'three';
import type { Bone } from 'three';
import type { Activity, SceneState } from '$lib/domain/director';
import { settle } from '$lib/domain/physics';
import type { Eased } from '$lib/domain/physics';
import type { RandomPort } from '$lib/ports/random';
import type { Biscuit } from './biscuit';
import type { Cabin } from './cabin';
import { createFollow } from './follow';
import type { Gait } from './walk';

const INTERVALS = Array.from({ length: 9 }, (_, index) => 6 + index);
const RADIANS = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** Breaths a second, and how far her ribs swell with each. */
const BREATH: Partial<Record<Activity, readonly [number, number]>> = {
  sleep: [0.22, 0.04],
  walk: [0.8, 0.02],
  play: [0.9, 0.02]
};
const CALM = [0.33, 0.02] as const;
/** How wide her tail wags, in degrees, and how many times a second. */
const WAG: Partial<Record<Activity, readonly [number, number]>> = {
  'idle.stand': [6, 0.7],
  'idle.sit': [5, 0.7],
  drink: [3, 0.7],
  eat: [3, 0.7],
  play: [12, 3],
  pet: [16, 3.2]
};
/** How much of a look she gives while doing each thing: all of one at rest, half of one when busy. */
const ATTENTION: Partial<Record<Activity, number>> = {
  'idle.stand': 1,
  'idle.sit': 1,
  pet: 1,
  // Asleep she only stirs toward it, and at a bowl her muzzle stays in it.
  sleep: 0.25,
  drink: 0.25,
  eat: 0.25
};
/** Seconds a tap holds her eye before she looks away again. */
const INTEREST = 4;
const EARS = { frequency: 3, damping: 0.45, limit: 0.9, gravity: 0.6 };
const TAIL = { frequency: 4, damping: 0.7, limit: 0.5, gravity: 0 };

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/**
 * The life the clips do not carry, laid over whatever pose they have given
 * her: breath, a look, a wag, a flick of an ear, and the swing of her ears and
 * tail behind everything else she does. `clear` takes it all off again before
 * the clips pose her next, so none of it accumulates.
 */
export function createIdle(biscuit: Biscuit, cabin: Cabin, random: RandomPort) {
  const bone = (name: string): Bone => {
    const found = biscuit.bones.get(name);
    if (!found) throw new Error(`biscuit.glb is missing ${name}`);
    return found;
  };
  const chest = bone('chest');
  const neck = bone('neck');
  const head = bone('head');
  const tail = Array.from({ length: 7 }, (_, index) => bone(`tail.${String(index + 1)}`));
  const ears = ['L', 'R'].map((side) => [1, 2, 3].map((n) => bone(`ear.${String(n)}.${side}`)));
  // What hangs off her chest must not swell with it, or her planted paws would pump.
  const carried = [neck, bone('front.upper.L'), bone('front.upper.R')];
  const poses = [chest, head, ...carried, ...tail, ...ears.flat()].map((item) => ({
    bone: item,
    position: item.position.clone(),
    quaternion: item.quaternion.clone(),
    scale: item.scale.clone()
  }));
  const hang = createFollow(ears, EARS);
  const whip = createFollow([tail.slice(1)], TAIL);
  let applied = false;
  let time = 0;
  let nextEar = random.uniformChoice(INTERVALS);
  let earStart = -Infinity;
  let ear = 0;
  let breath = 0;
  let breathing: readonly [number, number] = CALM;
  let wag = 0;
  let awake = 1;
  let wagging: readonly [number, number] = [0, 0.7];
  let look: SceneState['lookAt'];
  let interest = 0;
  let sight: Vector3 | undefined;
  // Her head gets there before her neck does.
  let quick: Eased = { value: 0, velocity: 0 };
  let slow: Eased = { value: 0, velocity: 0 };
  let tilt: Eased = { value: 0, velocity: 0 };
  const turn = new Quaternion();
  const axis = new Vector3();
  const rotate = (target: Bone, around: Vector3, angle: number): void => {
    target.quaternion.multiply(turn.setFromAxisAngle(around, angle));
  };
  /** Turn a bone about one of her own axes, whatever pose the clip has it in. */
  const swivel = (target: Bone, around: Vector3, angle: number): void => {
    axis
      .copy(around)
      .applyQuaternion(biscuit.root.quaternion)
      .applyQuaternion(target.getWorldQuaternion(turn).invert());
    rotate(target, axis, angle);
  };
  const clear = (): void => {
    if (!applied) return;
    for (const pose of poses) {
      pose.bone.position.copy(pose.position);
      pose.bone.quaternion.copy(pose.quaternion);
      pose.bone.scale.copy(pose.scale);
    }
    applied = false;
  };
  return {
    clear,
    /** She has been put somewhere new: nothing swings from where she was. */
    reset() {
      hang.reset();
      whip.reset();
    },
    update(state: SceneState, dt: number, gait?: Readonly<Gait>) {
      // Clear before mixer.update, even when a constant track would not write again.
      time += dt;
      for (const pose of poses) {
        pose.position.copy(pose.bone.position);
        pose.quaternion.copy(pose.bone.quaternion);
        pose.scale.copy(pose.bone.scale);
      }
      applied = true;
      const activity = state.activity === 'pet' ? state.resume?.activity : state.activity;
      const asleep = activity === 'sleep';
      const ease = (from: number, to: number, seconds: number): number =>
        to + (from - to) * Math.exp(-dt / seconds);

      // Breath: quicker in than out, and slow to settle after exercise.
      const [rate, depth] = (activity && BREATH[activity]) ?? CALM;
      breathing = [ease(breathing[0], rate, 2), ease(breathing[1], depth, 2)];
      breath += 2 * Math.PI * breathing[0] * dt;
      const swell = 1 + breathing[1] * Math.sin(breath + 0.3 * Math.sin(breath));
      chest.scale.multiplyScalar(swell);
      for (const child of carried) {
        child.position.divideScalar(swell);
        child.scale.divideScalar(swell);
      }

      // A look: toward what was tapped, for as long as it holds her interest. Each tap
      // is its own object, so the same thing tapped again is looked at again.
      if (look !== state.lookAt) {
        look = state.lookAt;
        interest = state.lookAt ? INTEREST : 0;
        sight = undefined;
        if (state.lookAt && 'item' in state.lookAt) {
          const item = cabin.items[state.lookAt.item];
          const box = new Box3().setFromObject(item);
          sight = box.isEmpty()
            ? item.getWorldPosition(new Vector3())
            : box.getCenter(new Vector3());
        } else if (state.lookAt) sight = new Vector3(state.lookAt.x, 0, state.lookAt.z);
      }
      interest = Math.max(0, interest - dt);
      const attention = ATTENTION[state.activity] ?? 0.5;
      let yaw = (gait?.lean ?? 0) * 0.5;
      let pitch = 0;
      // Only the root's own world matrix is read here; getWorldQuaternion
      // refreshes each bone's chain itself, and transforms() walks the rest.
      biscuit.root.updateWorldMatrix(true, false);
      if (sight && interest > 0) {
        const point = biscuit.root.worldToLocal(sight.clone());
        const eye = biscuit.root.worldToLocal(head.getWorldPosition(new Vector3()));
        const bearing = Math.atan2(point.x, point.z);
        // What is behind her she turns toward as far as a neck goes, and straight behind
        // is either side: she keeps to the one she has already turned to.
        const behind = Math.abs(bearing) > 2.5 && Math.abs(slow.value) > 0.1;
        yaw +=
          attention *
          clamp(behind ? Math.sign(slow.value) * Math.PI : bearing, -40 * RADIANS, 40 * RADIANS);
        pitch =
          attention *
          clamp(
            Math.atan2(point.y - eye.y, Math.hypot(point.x - eye.x, point.z - eye.z)),
            -30 * RADIANS,
            25 * RADIANS
          );
      }
      quick = settle(quick, yaw, dt, 12);
      slow = settle(slow, yaw, dt, 7);
      tilt = settle(tilt, pitch, dt, 9);
      // Bone rest axes are not world axes: turn about her own up, and her own side.
      swivel(neck, Y, slow.value / 2);
      swivel(neck, X, -0.4 * tilt.value);
      swivel(head, Y, quick.value - slow.value / 2);
      swivel(head, X, -0.6 * tilt.value);

      // A wag starts at the root of her tail; the rest of it follows below.
      const [width, beat] = (state.activity === 'pet' ? WAG.pet : activity && WAG[activity]) ?? [
        0,
        wagging[1]
      ];
      wagging = [ease(wagging[0], width, 0.25), ease(wagging[1], beat, 0.25)];
      wag += 2 * Math.PI * wagging[1] * dt;
      rotate(tail[0] as Bone, Z, wagging[0] * RADIANS * Math.sin(wag));

      // Asleep she is posed as she was drawn: the swing is let out of her ears and tail.
      awake = ease(awake, asleep ? 0 : 1, 0.4);
      whip.update(dt, awake);
      hang.update(dt, awake);
      if (asleep) return;
      // One ear flicks at something only she heard.
      if (time >= nextEar) {
        earStart = time;
        ear = random.uniformChoice([0, 1]);
        nextEar = time + random.uniformChoice(INTERVALS);
      }
      const age = (time - earStart) / 0.2;
      if (age < 1)
        rotate((ears[ear] as Bone[])[0] as Bone, X, 14 * RADIANS * Math.sin(Math.PI * age) ** 2);
    }
  };
}
