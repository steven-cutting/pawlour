import { Box3, Quaternion, Vector3 } from 'three';
import type { Bone, Object3D } from 'three';
import { GRAVITY } from '$lib/domain/physics';

/**
 * Where her mouth is, in her head bone's own space: just behind the tip of her
 * nose and a little below it, measured on the approved model.
 */
export const MOUTH = new Vector3(0, 0.4, -0.57);
/** How quickly the rope comes to her mouth, and slides back to where it lives. */
const GRIP = 30;
const SLIDE = 9;
/** Seconds she takes to have it: after that it is in her mouth, not following it. */
const TAKE = 0.15;
/** How much of its fall the rope keeps when it lands. */
const BOUNCE = 0.25;
/** How quickly the floor stops it sliding. */
const FRICTION = 12;

/**
 * The rope, while she plays with it. Between the play clip's `grab` and `drop`
 * marks it is in her mouth and goes where her head goes; let go, it falls as
 * anything falls and lies where it lands; and a pat of her paw (`pat`, `tap`)
 * knocks it back to where it lives, which is where she will reach for it next.
 * Called away with it in her mouth she only lets it fall, and it is back where
 * it lives by the time she next takes it up.
 */
export function createToy(
  toy: Object3D,
  head: Bone,
  marks: Readonly<Record<string, number | undefined>>
) {
  const { grab = Infinity, drop = Infinity } = marks;
  const pats = [marks.pat, marks.tap].filter((mark) => mark !== undefined);
  const home = { position: toy.position.clone(), quaternion: toy.quaternion.clone() };
  // She takes it by its middle, which is not where it is measured from: it lies on the floor.
  toy.updateWorldMatrix(true, true);
  const box = new Box3().setFromObject(toy);
  const middle = box.isEmpty() ? new Vector3() : toy.worldToLocal(box.getCenter(new Vector3()));
  const grip = new Vector3();
  const velocity = new Vector3();
  const mouth = new Vector3();
  const before = new Vector3();
  const held = new Quaternion();
  const now = new Quaternion();
  let gripped = false;
  /** How firmly she has it, from nothing to all of it. */
  let grasp = 0;
  let homing = true;
  let previous: number | undefined;
  return {
    reset() {
      toy.position.copy(home.position);
      toy.quaternion.copy(home.quaternion);
      velocity.set(0, 0, 0);
      gripped = false;
      grasp = 0;
      homing = true;
      previous = undefined;
    },
    /** `time` is how far into the play clip she is, or undefined when she is not playing. */
    update(dt: number, time: number | undefined) {
      const holding = time !== undefined && time >= grab && time < drop;
      const ease = 1 - Math.exp(-GRIP * dt);
      if (holding) {
        head.updateWorldMatrix(true, false);
        head.getWorldQuaternion(now);
        if (!gripped) held.copy(now).invert().multiply(toy.quaternion);
        gripped = true;
        // It comes to her mouth as she takes it; once she has it, a shake does not leave it behind.
        grasp = Math.min(1, grasp + dt / TAKE);
        const pull = ease + (1 - ease) * grasp;
        homing = false;
        before.copy(toy.position);
        // It turns with her head from however it lay when she took it.
        toy.quaternion.slerp(now.multiply(held), pull);
        mouth.copy(MOUTH).applyMatrix4(head.matrixWorld);
        toy.parent?.worldToLocal(mouth);
        toy.position.lerp(mouth.sub(grip.copy(middle).applyQuaternion(toy.quaternion)), pull);
        if (dt > 0) velocity.subVectors(toy.position, before).divideScalar(dt);
      } else {
        // Dropped because she was called away, it is not flung with her head.
        if (gripped && time === undefined) velocity.set(0, 0, 0);
        gripped = false;
        grasp = 0;
        if (time !== undefined)
          homing ||=
            previous === undefined || pats.some((pat) => (previous ?? pat) < pat && time >= pat);
        if (toy.position.y > home.position.y || velocity.y > 0) {
          velocity.y -= GRAVITY * dt;
          toy.position.addScaledVector(velocity, dt);
          if (toy.position.y <= home.position.y) {
            toy.position.y = home.position.y;
            velocity.y = velocity.y < -0.5 ? -velocity.y * BOUNCE : 0;
            velocity.x *= BOUNCE;
            velocity.z *= BOUNCE;
          }
        } else {
          // On the floor it stops where friction leaves it, and lies flat again.
          velocity.multiplyScalar(Math.exp(-FRICTION * dt)).setY(0);
          toy.position.addScaledVector(velocity, dt).setY(home.position.y);
          const settle = 1 - Math.exp(-SLIDE * dt);
          toy.quaternion.slerp(home.quaternion, settle);
          if (homing) toy.position.lerp(home.position, settle);
        }
      }
      previous = time;
    }
  };
}
