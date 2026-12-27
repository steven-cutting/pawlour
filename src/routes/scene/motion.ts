import { AdditiveAnimationBlendMode, AnimationMixer, AnimationUtils, LoopOnce } from 'three';
import type { AnimationAction, AnimationClip } from 'three';
import type { SceneState } from '$lib/domain/director';
import { settle } from '$lib/domain/physics';
import type { Eased } from '$lib/domain/physics';
import type { FramePort } from '$lib/ports/frame';
import { TRANSITION } from '$lib/domain/timing';
import type { Biscuit, ClipTable } from './biscuit';
import type { Cabin } from './cabin';
import { createWalk, paceOf } from './walk';
import type { Gait } from './walk';

export const CORE_CLIPS = [
  'idle.stand',
  'idle.sit',
  'walk',
  'turn.left',
  'turn.right',
  'jump',
  'sit',
  'lie',
  'sleep',
  'drink',
  'eat',
  'play',
  'pet'
] as const;
/** Seconds one pose takes to give way to the next. */
const FADE = 0.25;
/** Tucking her head in to sleep, and lifting it out, is a longer way to go. */
const TUCK = 0.6;
/** So is lifting it out of a bowl. */
const LIFT = 0.45;
/** Seconds for a leap to take over from her standing, and to hand back. */
const SPRING = 0.1;
/** A touch is answered at once. */
const TOUCH = 0.1;
/** Shares of her gait a second: the fastest her legs let go of a step she has stopped taking. */
const LET_GO = 3;

/** One clip in the blend: where it is in its time, and how much of her pose is its. */
interface Part {
  action: AnimationAction;
  seconds: number;
  loop: boolean;
  loopFrom: number;
  time: number;
  /** 1 plays it forward, -1 backward. */
  rate: number;
  /** The share it is easing toward, and the share it has. */
  want: number;
  share: Eased;
}

/**
 * Poses her from her clips. Each clip's time is kept here, not by the mixer,
 * so the walk and the turns stay in step and a leap follows the arc she is
 * on; the mixer only blends, and plays the additive `pet` over the rest. What
 * an activity asks for eases in over what was there, and while she is getting
 * somewhere the walker's gait says how much of that is standing, walking,
 * turning or leaping.
 */
export function createMotion({
  biscuit,
  clips,
  table,
  cabin,
  onArrived,
  onReached
}: {
  biscuit: Biscuit;
  clips: readonly AnimationClip[];
  table: ClipTable;
  cabin: Cabin;
  onArrived: () => void;
  /** Each place a walk passes, by name, as she gets to it (`walk.ts`). */
  onReached: (node: string) => void;
}) {
  const mixer = new AnimationMixer(biscuit.model);
  const actions = new Map<string, AnimationAction>();
  const parts = new Map<string, Part>();
  for (const name of CORE_CLIPS) {
    const clip = clips.find((candidate) => candidate.name === name);
    const entry = table.clips.find((candidate) => candidate.name === name);
    if (!clip) throw new Error(`biscuit.glb is missing clip ${name}`);
    if (!entry) throw new Error(`biscuit.clips.json is missing ${name}`);
    const action = mixer.clipAction(
      name === 'pet' ? AnimationUtils.makeClipAdditive(clip.clone()) : clip
    );
    actions.set(name, action);
    if (name === 'pet') {
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.blendMode = AdditiveAnimationBlendMode;
    } else
      parts.set(name, {
        action,
        seconds: clip.duration,
        loop: entry.loop,
        loopFrom: entry.loopFrom,
        time: 0,
        rate: 1,
        want: 0,
        share: { value: 0, velocity: 0 }
      });
  }
  const actionFor = (name: string): AnimationAction => {
    const action = actions.get(name);
    if (!action) throw new Error(`No action for ${name}`);
    return action;
  };
  const part = (name: string): Part => {
    const found = parts.get(name);
    if (!found) throw new Error(`No clip for ${name}`);
    return found;
  };
  /** The places she passed this frame, told once she is posed for it. */
  const passed: string[] = [];
  const walker = createWalk(biscuit.root, cabin, paceOf(table, biscuit.scale), (node) =>
    passed.push(node)
  );
  let state: SceneState | undefined;
  let key = '';
  let fade = FADE;
  let petting = false;
  let arrived = false;
  let target: string | undefined;
  let going = false;
  /** How much of her pose is the walker's: standing, walking, turning and leaping together. */
  const stride: Eased = { value: 0, velocity: 0 };
  const air: Eased = { value: 0, velocity: 0 };
  /** The walking and turning in her pose, which follow the walker's but never drop in a frame. */
  const shown = { walk: 0, left: 0, right: 0 };
  const pet = actionFor('pet');
  const finished = (event: { action: AnimationAction }): void => {
    // Handed back already, she is fading out of it: a second fade would start from the top.
    if (event.action === pet && petting) pet.fadeOut(FADE);
  };
  mixer.addEventListener('finished', finished);
  const toward = (eased: Eased, want: number, dt: number, seconds: number): void => {
    const next = settle(eased, want, dt, 5 / seconds);
    // Near enough is there: a clip with no share left costs nothing to blend.
    const there = Math.abs(next.value - want) < 1e-3;
    eased.value = there ? want : Math.min(1, Math.max(0, next.value));
    eased.velocity = there ? 0 : next.velocity;
  };
  /** A loop with a lead-in repeats only what follows it; a one-shot holds its last pose. */
  const wrap = (clip: Part): void => {
    if (clip.loop && clip.time >= clip.seconds)
      clip.time = clip.loopFrom + ((clip.time - clip.seconds) % (clip.seconds - clip.loopFrom));
    clip.time = Math.min(clip.seconds, Math.max(0, clip.time));
  };
  /** Each clip's share of her pose: what its activity holds, and what the gait gives it. */
  const blend = (): void => {
    const grounded = stride.value * (1 - air.value);
    const gaits: Record<string, number> = {
      jump: stride.value * air.value,
      walk: grounded * shown.walk,
      'turn.left': grounded * shown.left,
      'turn.right': grounded * shown.right,
      'idle.stand': grounded * Math.max(0, 1 - shown.walk - shown.left - shown.right)
    };
    let total = 0;
    for (const [name, clip] of parts) total += clip.share.value + (gaits[name] ?? 0);
    if (total <= 0) return;
    for (const [name, clip] of parts) {
      const weight = (clip.share.value + (gaits[name] ?? 0)) / total;
      if (weight > 0 && !clip.action.isScheduled()) clip.action.setEffectiveTimeScale(0).play();
      clip.action.time = clip.time;
      clip.action.setEffectiveWeight(weight);
    }
  };
  const reset = (): void => {
    mixer.stopAllAction();
    state = undefined;
    key = '';
    petting = false;
    arrived = false;
    target = undefined;
    going = false;
    stride.value = stride.velocity = air.value = air.velocity = 0;
    shown.walk = shown.left = shown.right = 0;
    for (const clip of parts.values()) {
      clip.want = clip.share.value = clip.share.velocity = clip.time = 0;
      clip.rate = 1;
    }
    walker.apply(undefined);
  };
  return {
    mixer,
    actions: actions as ReadonlyMap<string, AnimationAction>,
    /** What her body is doing: for her head, her ears and tail, and her shadow. */
    gait: walker.gait as Readonly<Gait>,
    /** Seconds into a clip, while it is most of her pose. */
    playing(name: string): number | undefined {
      const clip = parts.get(name);
      return clip && clip.want === 1 && clip.share.value > 0.5 ? clip.time : undefined;
    },
    reset,
    apply(next: SceneState) {
      const previous = state;
      state = next;
      const activity =
        next.activity === 'pet' ? (next.resume?.activity ?? 'idle.stand') : next.activity;
      const elapsed = next.activity === 'pet' ? (next.resume?.elapsed ?? 0) : next.elapsed;
      const reverse = activity === 'stand';
      const lying =
        next.standFrom === 'lying' ||
        (!next.standFrom && (previous?.activity === 'sleep' || previous?.activity === 'lie'));
      const name = reverse ? (lying && elapsed < TRANSITION.lie ? 'lie' : 'sit') : activity;
      const nextKey = `${name}:${reverse ? 'reverse' : 'forward'}`;
      if (nextKey !== key) {
        const first = key === '';
        const leaving = key.split(':')[0];
        fade =
          name === 'sleep' || leaving === 'sleep'
            ? TUCK
            : leaving === 'drink' || leaving === 'eat'
              ? LIFT
              : FADE;
        for (const clip of parts.values()) clip.want = 0;
        going = name === 'walk';
        if (!going) {
          const clip = part(name);
          clip.want = 1;
          clip.rate = reverse ? -1 : 1;
          if (reverse) {
            const offset = name === 'sit' && lying ? TRANSITION.lie : 0;
            clip.time = clip.seconds - Math.max(0, elapsed - offset);
          } else if (first) clip.time = elapsed;
          // A clip still in her pose carries on from where it is.
          else if (clip.action.getEffectiveWeight() === 0 || !clip.action.isScheduled())
            clip.time = 0;
          wrap(clip);
        }
        if (first) {
          // Nothing to ease from: she is simply there.
          stride.value = going ? 1 : 0;
          for (const clip of parts.values()) clip.share.value = clip.want;
        }
        key = nextKey;
      }
      if (next.activity === 'pet' && !petting)
        pet.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).fadeIn(TOUCH).play();
      // fadeOut always restarts from full weight: once the clip has finished and
      // its own fade is under way, a second call would snap the lean back up.
      else if (next.activity !== 'pet' && petting && pet.isRunning()) pet.fadeOut(FADE);
      petting = next.activity === 'pet';
      const nextTarget = activity === 'walk' ? next.target?.spot : undefined;
      if (nextTarget !== target) {
        arrived = false;
        target = nextTarget;
        walker.apply(target);
      }
    },
    update(dt: number) {
      toward(stride, going ? 1 : 0, dt, fade);
      // She covers ground only as far as she is in her gait, so a pose she is
      // still leaving is not dragged across the floor.
      const landed = state?.activity === 'walk' && !arrived && walker.update(dt * stride.value);
      if (landed) arrived = true;
      const gait = walker.gait;
      toward(air, gait.jump === undefined ? 0 : 1, dt, SPRING);
      for (const [name, clip] of parts) {
        toward(clip.share, clip.want, dt, fade);
        if (name === 'jump') clip.time = gait.jump ?? clip.time;
        else clip.time += clip.rate * dt;
        wrap(clip);
      }
      shown.walk = Math.max(gait.walk, shown.walk - LET_GO * dt);
      shown.left = Math.max(gait.turn, 0, shown.left - LET_GO * dt);
      shown.right = Math.max(-gait.turn, 0, shown.right - LET_GO * dt);
      // Walking and turning are one gait: the same paws are down at the same moments,
      // and from a stand it always sets off on the same paw.
      const walk = part('walk');
      if (shown.walk + shown.left + shown.right === 0) walk.time = 0;
      for (const name of ['turn.left', 'turn.right']) {
        const turn = part(name);
        turn.time = (walk.time / walk.seconds) * turn.seconds;
      }
      blend();
      mixer.update(dt);
      // What a callback applies is laid over this frame's pose, never the last one's,
      // and it may turn motion off, and with it everything here.
      for (const node of passed.splice(0)) onReached(node);
      if (landed) onArrived();
    },
    dispose() {
      reset();
      mixer.removeEventListener('finished', finished);
      mixer.uncacheRoot(biscuit.model);
    }
  };
}

/** One subscription; no wall-clock catch-up after a pause or a hidden tab. */
export function createFrameLoop(
  frames: FramePort,
  tick: (dt: number) => void,
  onError: (error: unknown) => void
) {
  let unsubscribe: (() => void) | undefined;
  const stop = (): void => {
    unsubscribe?.();
    unsubscribe = undefined;
  };
  return {
    stop,
    get running() {
      return unsubscribe !== undefined;
    },
    start() {
      if (unsubscribe) return;
      let previous: number | undefined;
      unsubscribe = frames.each((now) => {
        const dt =
          previous === undefined ? 0 : Math.min(0.05, Math.max(0, (now - previous) / 1000));
        previous = now;
        try {
          tick(dt);
        } catch (error) {
          stop();
          onError(error);
        }
      });
    }
  };
}
