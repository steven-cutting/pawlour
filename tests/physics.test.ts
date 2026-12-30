import { describe, expect, it } from 'vitest';
import { GRAVITY, leap, settle, wrapAngle } from '../src/lib/domain/physics';
import type { Eased } from '../src/lib/domain/physics';

describe('settle', () => {
  const still: Eased = { value: 0, velocity: 0 };

  it('starts from rest without a jump in speed and never overshoots its target', () => {
    let state = still;
    let fastest = 0;
    for (let frame = 0; frame < 240; frame += 1) {
      const next = settle(state, 1, 1 / 60, 9);
      // Speed changes smoothly: no step is more than a frame of the stiffest pull.
      expect(Math.abs(next.velocity - state.velocity)).toBeLessThan((9 * 9) / 60 + 1e-9);
      expect(next.value).toBeLessThanOrEqual(1);
      expect(next.value).toBeGreaterThanOrEqual(state.value);
      fastest = Math.max(fastest, next.velocity);
      state = next;
    }
    expect(fastest).toBeGreaterThan(0);
    expect(state.value).toBeCloseTo(1, 6);
    expect(state.velocity).toBeCloseTo(0, 6);
  });

  it('is within a twentieth of the way after 5 / rate seconds', () => {
    expect(settle(still, 1, 5 / 9, 9).value).toBeGreaterThan(0.95);
  });

  it('gives the same answer in one long frame as in many short ones', () => {
    const moving: Eased = { value: 0.3, velocity: -2 };
    let stepped = moving;
    for (let frame = 0; frame < 50; frame += 1) stepped = settle(stepped, 2, 0.001, 7);
    const once = settle(moving, 2, 0.05, 7);
    expect(stepped.value).toBeCloseTo(once.value, 9);
    expect(stepped.velocity).toBeCloseTo(once.velocity, 9);
  });

  it('carries the speed it had when the target moves', () => {
    const moving = settle(still, 1, 0.1, 9);
    const turned = settle(moving, -1, 0, 9);
    expect(turned.value).toBeCloseTo(moving.value, 12);
    expect(turned.velocity).toBeCloseTo(moving.velocity, 12);
  });
});

describe('leap', () => {
  it('leaves one height, clears the higher by the clearance and lands on the other', () => {
    for (const [from, to] of [
      [0, 0.42],
      [0.42, 0],
      [0, 0.06],
      [0.2, 0.2]
    ] as const) {
      const arc = leap(from, to, 0.1);
      expect(arc.height(0)).toBeCloseTo(from, 9);
      expect(arc.height(arc.seconds)).toBeCloseTo(to, 9);
      const top = arc.climb(0) / GRAVITY;
      expect(arc.climb(top)).toBeCloseTo(0, 9);
      expect(arc.height(top)).toBeCloseTo(Math.max(from, to) + 0.1, 9);
    }
  });

  it('falls at one g the whole way, so the time in the air is not a choice', () => {
    const arc = leap(0, 0.42, 0.1);
    for (const time of [0, 0.1, 0.2, 0.3]) {
      expect((arc.climb(time + 0.01) - arc.climb(time)) / 0.01).toBeCloseTo(-GRAVITY, 6);
      expect((arc.height(time + 1e-6) - arc.height(time)) / 1e-6).toBeCloseTo(arc.climb(time), 3);
    }
    // 0.52 m up and 0.10 m back down: a third of a second, then a seventh.
    expect(arc.seconds).toBeCloseTo(Math.sqrt(1.04 / GRAVITY) + Math.sqrt(0.2 / GRAVITY), 9);
    expect(leap(0.42, 0, 0.1).seconds).toBeCloseTo(arc.seconds, 9);
  });
});

describe('wrapAngle', () => {
  it('takes the short way round', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle((3 * Math.PI) / 2)).toBeCloseTo(-Math.PI / 2, 12);
    expect(wrapAngle((-3 * Math.PI) / 2)).toBeCloseTo(Math.PI / 2, 12);
    expect(wrapAngle(7 * Math.PI)).toBeCloseTo(Math.PI, 9);
  });
});
