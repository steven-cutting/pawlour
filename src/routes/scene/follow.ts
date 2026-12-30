import { Quaternion, Vector3 } from 'three';
import type { Bone } from 'three';

/**
 * Follow-through. An ear or a tail is a weight on a hinge: it lags the body
 * that carries it and swings on after the body has stopped. Each bone's tip is
 * a point mass on a damped spring toward where the clip puts it, held at the
 * bone's length from its joint, and the bone is turned to point at it. So a
 * step, a turn, a leap or a shake of the head all move her ears and tail
 * without a key being authored for it.
 *
 * Nothing the eye cannot see is simulated: there are no collisions, and the
 * only gravity is the difference from the hang the authored pose already has,
 * so an ear that hangs right on a level head still hangs down from a lowered
 * one. What damps a swing is the joint, not the air: carried steadily, it
 * hangs as it was drawn.
 */
export interface Sway {
  /** How fast it swings, in cycles a second. */
  frequency: number;
  /** How quickly the swing dies: 0 swings for ever, 1 does not swing at all. */
  damping: number;
  /** The most it may leave the authored pose by, in radians. */
  limit: number;
  /** How far it falls toward straight down when its joint tips over: 0 not at all, 1 all the way. */
  gravity: number;
}

/** The longest step the spring is integrated over, so a slow frame swings like a fast one. */
const STEP = 1 / 120;
const IDENTITY = new Quaternion();
const DOWN = new Vector3(0, -1, 0);

/**
 * `chains` lists each chain from its root to its tip. Call `update` once the
 * clip and every other offset have posed the bones; the caller puts the bones
 * back before the next pose, as it does for its other offsets.
 */
export function createFollow(chains: readonly (readonly Bone[])[], sway: Sway) {
  const stiffness = (2 * Math.PI * sway.frequency) ** 2;
  const drag = 2 * sway.damping * 2 * Math.PI * sway.frequency;
  const links = chains.flatMap((chain) =>
    chain.map((bone, index) => {
      // A bone points at its child; the last one keeps its parent's length.
      const next = chain[index + 1] ?? bone;
      const upright = bone.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
      return {
        bone,
        tip: next.position.clone(),
        // Straight down as the joint sees it while she stands as authored.
        plumb: DOWN.clone().applyQuaternion(upright.invert()),
        point: new Vector3(),
        // Where the pose had the tip a frame ago: within a frame it is taken to have moved evenly.
        was: new Vector3(),
        velocity: new Vector3(),
        settled: false
      };
    })
  );
  const head = new Vector3();
  const goal = new Vector3();
  const rest = new Vector3();
  const swung = new Vector3();
  const aim = new Vector3();
  const carry = new Vector3();
  const frame = new Quaternion();
  const local = new Quaternion();
  const swing = new Quaternion();
  return {
    /** Forget every swing, when she is put somewhere new: the next update starts each tip where the pose has it. */
    reset() {
      for (const link of links) link.settled = false;
    },
    /** `weight` is how much of the swing she shows: 1 awake, 0 for a pose that must be exactly as authored. */
    update(dt: number, weight = 1) {
      const steps = Math.max(1, Math.ceil(dt / STEP));
      const step = dt / steps;
      for (const link of links) {
        const { bone, point, velocity } = link;
        // Parents first: a link already swung carries its children with it.
        bone.updateWorldMatrix(true, false);
        head.setFromMatrixPosition(bone.matrixWorld);
        goal.copy(link.tip).applyMatrix4(bone.matrixWorld);
        const length = goal.distanceTo(head);
        rest.subVectors(goal, head).normalize();
        if (bone.parent) bone.parent.getWorldQuaternion(frame);
        else frame.identity();
        if (sway.gravity > 0) {
          // Where the joint has tipped the authored hang to, against where down still is.
          swung.copy(link.plumb).applyQuaternion(frame);
          goal.addScaledVector(swung.subVectors(DOWN, swung), sway.gravity * length);
          goal.sub(head).setLength(length).add(head);
        }
        if (!link.settled) {
          point.copy(goal);
          velocity.set(0, 0, 0);
          link.settled = true;
        } else if (dt > 0) {
          // How fast the pose itself is carrying the tip, which the joint's drag pulls it toward.
          carry.subVectors(goal, link.was).divideScalar(dt);
          for (let index = 0; index < steps; index += 1) {
            aim.lerpVectors(link.was, goal, index / steps);
            velocity.addScaledVector(swung.subVectors(aim, point), stiffness * step);
            velocity.lerp(carry, Math.min(1, drag * step));
            point.addScaledVector(velocity, step);
          }
        }
        link.was.copy(goal);
        swung.subVectors(point, head).normalize();
        swing.setFromUnitVectors(rest, swung);
        const angle = 2 * Math.acos(Math.min(1, Math.abs(swing.w)));
        const most = sway.limit * weight;
        if (angle > most) swing.slerp(IDENTITY, 1 - most / angle);
        // The mass stays on the end of the bone, inside the limit.
        point.copy(rest).applyQuaternion(swing).multiplyScalar(length).add(head);
        // `swing` is a world rotation; the bone takes it in its parent's space.
        bone.quaternion.premultiply(local.copy(frame).invert().multiply(swing).multiply(frame));
      }
    }
  };
}
