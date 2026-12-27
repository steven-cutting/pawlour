/**
 * The physics her movement is held to, as pure functions of time.
 *
 * The room is modelled at true scale, in metres, so gravity is the real one
 * and a leap onto the chair takes as long as it would in a living room. The
 * scene (`src/routes/scene/`) calls these every frame; nothing here knows the
 * renderer, and every result is exact for any frame length, so she moves the
 * same on a slow phone as on a fast one.
 */

/** Metres per second squared. */
export const GRAVITY = 9.81;

/** A value on its way to a target, with the speed it is moving at. */
export interface Eased {
  value: number;
  velocity: number;
}

/**
 * A critically damped spring: the quickest approach to `target` that, from
 * rest, never overshoots it, and never changes speed in a step. `rate` is its natural
 * frequency in radians a second; the value is within a twentieth of the way
 * left after about `5 / rate` seconds.
 */
export function settle(from: Eased, target: number, dt: number, rate: number): Eased {
  const offset = from.value - target;
  const drift = from.velocity + rate * offset;
  const decay = Math.exp(-rate * dt);
  return {
    value: target + (offset + drift * dt) * decay,
    velocity: (from.velocity - rate * drift * dt) * decay
  };
}

/** A leap between two heights, once nothing is pushing her. */
export interface Leap {
  /** Seconds in the air. */
  seconds: number;
  /** Her height `time` seconds after takeoff. */
  height(time: number): number;
  /** Her vertical speed at `time`, upward positive. */
  climb(time: number): number;
}

/**
 * The ballistic arc that leaves the height `from`, clears the higher of the
 * two heights by `clearance` and lands at `to`. Gravity alone shapes it, so
 * the time in the air follows from the heights and is not a choice.
 */
export function leap(from: number, to: number, clearance: number): Leap {
  const apex = Math.max(from, to) + clearance;
  const launch = Math.sqrt(2 * GRAVITY * (apex - from));
  const seconds = launch / GRAVITY + Math.sqrt((2 * (apex - to)) / GRAVITY);
  return {
    seconds,
    height: (time) => from + launch * time - (GRAVITY * time * time) / 2,
    climb: (time) => launch - GRAVITY * time
  };
}

/** An angle wrapped into (-π, π], so a turn always takes the short way round. */
export function wrapAngle(angle: number): number {
  const turn = 2 * Math.PI;
  const wrapped = ((angle % turn) + turn) % turn;
  return wrapped > Math.PI ? wrapped - turn : wrapped;
}
