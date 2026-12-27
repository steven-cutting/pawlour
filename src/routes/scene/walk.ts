import { Quaternion, Vector3 } from 'three';
import type { Object3D } from 'three';
import { leap, wrapAngle } from '$lib/domain/physics';
import type { Leap } from '$lib/domain/physics';
import type { ClipTable } from './biscuit';
import { assetName } from './cabin';
import type { Cabin } from './cabin';

const UP = new Vector3(0, 1, 0);
/** Metres a second, each second: about a third of a second from a stand to her walk. */
const ACCELERATION = 1.2;
/** Radians a second, each second, into and out of a turn. */
const TWIST = 6;
/** Radians off her heading she will walk a curve through; past it she stops and turns. */
const SWING = 0.5;
/**
 * The nearest to a corner of the path that she starts round it. She starts from
 * twice as far out when the leg beyond it is that long.
 */
const CORNER = 0.15;
/** The slowest she closes the last of a distance at, so she does arrive. */
const CREEP = 0.04;
/** Within this of where she must stop she shuffles straight onto it. */
const NEAR = 0.03;
/** A change of height more than this is leapt, not walked. */
const STEP = 0.03;
/** How far above the higher end of a leap she rises. */
const CLEARANCE = 0.16;
/** The last of the landing is given over to whatever she does next. */
const RECOVERED = 0.12;

function spotNode(cabin: Cabin, name: string): Object3D {
  let found: Object3D | undefined;
  cabin.root.traverse((node) => {
    if (assetName(node) === name) found = node;
  });
  if (!found) throw new Error(`cabin.glb is missing walk target ${name}`);
  return found;
}

/** The waypoint nearest a point: where a walk from there starts, and where a spot without `extras.nav` is reached from. */
export function nearest(cabin: Cabin, point: Vector3): string {
  let distance = Infinity;
  let closest = '';
  for (const [name, waypoint] of cabin.nav) {
    const next = waypoint.node.getWorldPosition(new Vector3()).distanceToSquared(point);
    if (next < distance) {
      closest = name;
      distance = next;
    }
  }
  return closest;
}

/** A point on a walk, by the name of the room's node it is at. */
export interface PathPoint {
  name: string;
  point: Vector3;
}

function route(cabin: Cabin, source: string, destination: string): string[] | undefined {
  const parents = new Map<string, string | undefined>([[source, undefined]]);
  const queue = [source];
  for (const name of queue) {
    if (name === destination) break;
    for (const edge of cabin.nav.get(name)?.edges ?? []) {
      if (parents.has(edge)) continue;
      parents.set(edge, name);
      queue.push(edge);
    }
  }
  if (!parents.has(destination)) return undefined;
  const names: string[] = [];
  for (let name: string | undefined = destination; name !== undefined; name = parents.get(name))
    names.unshift(name);
  return names;
}

/**
 * The graph is validated by requireCabin; retain its authored edge order for
 * ties. A walk starts at the waypoint nearest her, unless `sources` names the
 * ends of the stretch she is already on: then it starts at whichever of them
 * makes the shorter walk, so a change of mind never sends her the long way.
 * An end need not be a waypoint: it may be the spot itself.
 */
export function pathTo(
  cabin: Cabin,
  from: Vector3,
  spot: string,
  sources: readonly string[] = []
): PathPoint[] {
  const target = spotNode(cabin, spot);
  const end = target.getWorldPosition(new Vector3());
  const reference: unknown = target.userData.nav;
  // On the stretch that ends at the spot, she has only to go on to it.
  if (sources.includes(spot)) return [{ name: spot, point: end }];
  const destination = typeof reference === 'string' ? reference : nearest(cabin, end);
  const starts = sources.filter((name) => cabin.nav.has(name));
  let best: PathPoint[] | undefined;
  let shortest = Infinity;
  for (const source of starts.length ? starts : [nearest(cabin, from)]) {
    const names = route(cabin, source, destination);
    if (!names) continue;
    const points = names.map((name) => {
      const waypoint = cabin.nav.get(name);
      if (!waypoint) throw new Error(`Missing waypoint ${name}`);
      return { name, point: waypoint.node.getWorldPosition(new Vector3()) };
    });
    points.push({ name: spot, point: end });
    let length = 0;
    let previous = from;
    for (const { point } of points) {
      length += previous.distanceTo(point);
      previous = point;
    }
    if (length < shortest) {
      shortest = length;
      best = points;
    }
  }
  if (!best) throw new Error(`No path to ${spot}`);
  return best;
}

function entry(table: ClipTable, name: string): ClipTable['clips'][number] {
  const clip = table.clips.find((candidate) => candidate.name === name);
  if (!clip || clip.seconds <= 0) throw new Error(`biscuit.clips.json needs ${name} timing`);
  return clip;
}

/** How fast the walk clip's own feet cover the ground, at the scale she is drawn at. */
export function walkingSpeed(table: ClipTable, scale: number): number {
  const walk = entry(table, 'walk');
  return (walk.stride / walk.seconds) * scale;
}

/**
 * The rates her clips were authored at. She is moved at exactly these, so at a
 * steady pace or turn a paw the clip plants stays where it was put down.
 */
export interface Pace {
  /** Metres a second the walk covers. */
  speed: number;
  /** Radians a second the turn on the spot turns. */
  spin: number;
  /** Seconds of the jump clip before her hind paws leave the ground. */
  crouch: number;
  /** Seconds the jump clip spends in the air, which a real leap stretches to its own length. */
  flight: number;
  /** Seconds the whole jump clip lasts. */
  jump: number;
}

export function paceOf(table: ClipTable, scale: number): Pace {
  const walk = entry(table, 'walk');
  const turn = entry(table, 'turn.left');
  const other = entry(table, 'turn.right');
  const jump = entry(table, 'jump');
  const { takeoff, landing } = jump.marks;
  if (turn.turn <= 0) throw new Error('turn.left needs a positive authored turn');
  if (other.turn !== -turn.turn) throw new Error('turn.right needs turn.left mirrored');
  // The three are blended in step, a stride of one against a stride of another.
  if ([turn, other].some((clip) => Math.abs(clip.seconds - walk.seconds) > 1e-6))
    throw new Error('walk and the turns need the same length');
  if (takeoff === undefined || landing === undefined || landing <= takeoff)
    throw new Error('jump needs its takeoff and landing marked');
  return {
    speed: walkingSpeed(table, scale),
    spin: (turn.turn * Math.PI) / 180 / turn.seconds,
    crouch: takeoff,
    flight: landing - takeoff,
    jump: jump.seconds
  };
}

/** What her body is doing this frame, for the clips, her head and her shadow to follow. */
export interface Gait {
  /** How much of her walking speed she is moving at, 0 to 1: the walk clip's share. */
  walk: number;
  /** How much of her turning rate she is turning on the spot at, -1 to 1, left positive. */
  turn: number;
  /** Seconds into the jump clip, while she leaps. */
  jump: number | undefined;
  /** The height of whatever is under her. */
  ground: number;
  /** The way she is about to turn, in radians, left positive: her head goes first. */
  lean: number;
}

function clamp(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}

/**
 * Walks the model along the path to a spot, the way a dog covers ground. Her
 * feet can do so much in a stride: what goes into turning her is not there for
 * carrying her forward. So she walks straight at her full pace, slows to lean
 * round a corner, and turns on the spot only for what lies more than half a
 * radian off her nose; she gathers speed and sheds it; and what she cannot step
 * onto she leaps. The shares of walking and turning she reports are exactly
 * what moved her, so at a steady pace or turn the clips' planted paws stay
 * where they were put down.
 *
 * `onReached` names each point as she gets to it, the waypoints and then the
 * spot itself, so the camera can follow her into another part of the room;
 * `update` answers whether she has arrived, which is once she has also turned
 * into the spot's facing.
 */
export function createWalk(
  model: Object3D,
  cabin: Cabin,
  pace: Pace,
  onReached: (node: string) => void
) {
  let points: PathPoint[] = [];
  let index = 0;
  let target: string | undefined;
  let waiting: string | undefined;
  let facing = 0;
  let yaw = 0;
  let speed = 0;
  let spin = 0;
  /** The ends of the stretch of floor she is on, which a change of mind sets out from. */
  let stretch: string[] = [];
  let hop: { from: Vector3; to: Vector3; arc: Leap; time: number; air: number } | undefined;
  const gait: Gait = { walk: 0, turn: 0, jump: undefined, ground: 0, lean: 0 };

  const rest = (): void => {
    speed = 0;
    spin = 0;
    gait.walk = 0;
    gait.turn = 0;
    gait.lean = 0;
    gait.jump = undefined;
    gait.ground = model.position.y;
  };
  const plan = (spot: string): void => {
    const node = spotNode(cabin, spot);
    // Already on it, she has only to turn into it.
    const place = node.getWorldPosition(new Vector3());
    const there = model.position.distanceTo(place) < 1e-3;
    if (there) model.position.copy(place);
    points = there ? [] : pathTo(cabin, model.position, spot, stretch);
    index = 0;
    // The asset faces +Z; navigation nodes describe their forward as -Z.
    const forward = new Vector3(0, 0, -1).applyQuaternion(
      node.getWorldQuaternion(new Quaternion())
    );
    facing = Math.atan2(forward.x, forward.z);
  };
  const face = (angle: number): void => {
    yaw = angle;
    model.quaternion.setFromAxisAngle(UP, yaw);
  };
  /**
   * Turn toward a heading with whatever her feet have left over from walking,
   * easing in and out. Standing, she ends exactly on it, and that is `true`.
   */
  const veer = (toward: number, dt: number): boolean => {
    const error = wrapAngle(toward - yaw);
    const size = Math.abs(error);
    const standing = speed === 0;
    const most = pace.spin * (1 - speed / pace.speed);
    // Standing, she slows into the heading at half the rate she could; walking, she leans toward it.
    const want = Math.min(most, standing ? Math.sqrt(TWIST * size) : (pace.spin * size) / SWING);
    spin += clamp(Math.sign(error) * want - spin, TWIST * dt);
    spin = clamp(spin, most);
    gait.lean = clamp(error, 0.6);
    const there = size <= Math.abs(spin) * dt + (standing ? 1e-4 : 0);
    const turned = there ? error : spin * dt;
    face(there ? toward : yaw + turned);
    gait.turn = turned / dt / pace.spin;
    if (there) spin = 0;
    return standing && there;
  };
  const leaps = (at: number): boolean => {
    const next = points[at];
    const before = at === index ? model.position.y : points[at - 1]?.point.y;
    return next !== undefined && before !== undefined && Math.abs(next.point.y - before) > STEP;
  };
  const passed = (): void => {
    const point = points[index];
    if (!point) return;
    index += 1;
    stretch = [point.name, points[index]?.name].filter((name) => name !== undefined);
    onReached(point.name);
  };
  /** The crouch, the arc gravity allows, and the landing; true while any of it is left. */
  const leaping = (dt: number): boolean => {
    if (!hop) return false;
    // What a frame has left when the crouch ends, or the arc, goes on into what follows.
    let left = dt;
    if (hop.air === 0 && hop.time < pace.crouch) {
      const spent = Math.min(left, pace.crouch - hop.time);
      hop.time += spent;
      left -= spent;
    }
    if (left > 0 && hop.air < hop.arc.seconds) {
      const spent = Math.min(left, hop.arc.seconds - hop.air);
      left -= spent;
      hop.air = left > 0 ? hop.arc.seconds : hop.air + spent;
      const flown = hop.air / hop.arc.seconds;
      model.position.lerpVectors(hop.from, hop.to, flown);
      model.position.y = hop.arc.height(hop.air);
      hop.time = pace.crouch + flown * pace.flight;
      gait.ground = flown < 0.5 ? hop.from.y : hop.to.y;
      if (flown === 1) {
        model.position.copy(hop.to);
        passed();
      }
    }
    if (hop.air >= hop.arc.seconds) hop.time += left;
    gait.jump = hop.time;
    if (hop.time < pace.jump - RECOVERED) return true;
    hop = undefined;
    rest();
    if (waiting !== undefined) {
      plan(waiting);
      target = waiting;
      waiting = undefined;
    }
    return false;
  };

  return {
    gait,
    apply(spot: string | undefined) {
      if (spot === (waiting ?? target)) return;
      if (spot === undefined) {
        target = undefined;
        waiting = undefined;
        hop = undefined;
        points = [];
        index = 0;
        stretch = [];
        rest();
      } else if (hop)
        waiting = spot; // A change of mind in the air waits for the ground.
      else {
        plan(spot);
        target = spot;
      }
    },
    update(dt: number): boolean {
      if (!target || dt <= 0) return false;
      yaw = 2 * Math.atan2(model.quaternion.y, model.quaternion.w);
      if (leaping(dt)) return false;
      for (;;) {
        const here = points[index];
        if (!here) {
          // Finish the facing in place as well; arrival must not spin her into a pose.
          if (!veer(facing, dt)) return false;
          rest();
          return true;
        }
        const dx = here.point.x - model.position.x;
        const dz = here.point.z - model.position.z;
        const distance = Math.hypot(dx, dz);
        const toward = Math.atan2(dx, dz);
        if (leaps(index)) {
          if (!veer(toward, dt)) return false;
          hop = {
            from: model.position.clone(),
            to: here.point.clone(),
            arc: leap(model.position.y, here.point.y, CLEARANCE),
            time: 0,
            air: 0
          };
          rest();
          gait.jump = 0;
          return false;
        }
        // She stops where the path ends and where it leaves the ground.
        const stop = index === points.length - 1 || leaps(index + 1);
        // She rounds a corner from no further out than the leg beyond it is long, or she
        // would be past the end of that leg before she had made the turn.
        const beyond = points[index + 1]?.point.distanceTo(here.point) ?? 0;
        const corner = Math.max(CORNER, Math.min(2 * CORNER, beyond));
        if (distance <= (stop ? Math.max(1e-3, speed * dt) : corner)) {
          if (stop) {
            model.position.x = here.point.x;
            model.position.z = here.point.z;
            speed = 0;
            gait.walk = 0;
          }
          passed();
          continue;
        }
        let remaining = distance;
        for (let at = index; at < points.length - 1 && !leaps(at + 1); at += 1)
          remaining += (points[at] as PathPoint).point.distanceTo(
            (points[at + 1] as PathPoint).point
          );
        // The last few centimetres are a shuffle onto the spot, not a manoeuvre.
        const near = stop && distance < NEAR;
        const error = near ? 0 : wrapAngle(toward - yaw);
        // What she must turn, she cannot also walk.
        const cruise = pace.speed * Math.max(0, 1 - Math.abs(error) / SWING);
        // She brakes to arrive at rest, at half of what she could so a late frame is made
        // up, but never so early that she does not arrive.
        const want = Math.min(
          cruise,
          Math.max(stop && cruise > 0 ? CREEP : 0, Math.sqrt(ACCELERATION * remaining))
        );
        speed = Math.max(0, speed + clamp(want - speed, ACCELERATION * dt));
        if (near) {
          // What turn she had left runs out; she does not steer the last of it.
          spin -= clamp(spin, TWIST * dt);
          face(yaw + spin * dt);
          gait.turn = spin / pace.spin;
          gait.lean = 0;
        } else veer(toward, dt);
        const travel = Math.min(distance, speed * dt);
        model.position.x += Math.sin(near ? toward : yaw) * travel;
        model.position.z += Math.cos(near ? toward : yaw) * travel;
        gait.walk = speed / pace.speed;
        gait.ground = model.position.y;
        return false;
      }
    }
  };
}
