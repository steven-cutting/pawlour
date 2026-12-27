"""An in-place, lateral-sequence four-beat walk: she vaults over each leg, face steady."""

import math

from _keys import begin, curves, endpoints, finish, ik_on, key_bone, paw_target
from mathutils import Quaternion, Vector

NAME = "walk"
LOOP = True
FRAMES = 20
# Model units of ground travel per cycle; the runtime multiplies by its scale.
STRIDE = 1.5
STANCE = 0.65
PHASES = (("hind", "L", 0.0), ("front", "L", 0.25), ("hind", "R", 0.5), ("front", "R", 0.75))
# What the checkers and the exporter read: each paw's flight in event frames,
# split where it crosses the loop's seam. build() holds it to PHASES and STANCE.
AIR = {
    "hind.L": ((13, 20),),
    "front.L": ((0, 5), (18, 20)),
    "hind.R": ((3, 10),),
    "front.R": ((8, 15),),
}
# Each girdle is highest when its own leg is under it: the middle of that stance.
HIND = 0.0 + STANCE / 2
FRONT = 0.25 + STANCE / 2
# The hips' sink below the standing pose and their rise over each hind leg; the
# withers stay nearly level, slung between the shoulder blades.
HIPS = (0.075, 0.035)
WITHERS = (0.065, 0.005)
# How far the shoulders sit ahead of the hips: the lever the pelvis pitches them on.
SPAN = 1.56
# The pelvis: lateral sway (units), roll and yaw (degrees). The chest: roll and yaw.
SWAY = 0.035
PELVIS = (2.0, 4.0)
CHEST = (2.5, 4.0)
# Each shoulder blade's slide on the ribs: fore and aft, then up and down (units).
BLADE = (0.06, 0.035)
# The neck's nod (degrees), how late the head and tail follow (cycles), the neck's
# and the head's share of the chest's roll and yaw handed back, and the tail's yaw.
NOD = 2.5
LAG = 0.04
BACK = (0.45, 0.4)
TAIL = 6.0
# The neck's share of the trunk's pitch handed back, then the head's share of
# what the trunk and the neck still pitch: together they hold the muzzle level.
LEVEL = (0.7, 0.9)
# Per limb: how far the leg folds to lift its wrist (units), the toes' droop
# (degrees), when in the swing both crest, and when the paw is halfway forward.
LIFT = {"front": 0.16, "hind": 0.16}
TOES = {"front": 38.0, "hind": 25.0}
APEX = {"front": 0.6, "hind": 0.4}
REACH = {"front": 0.43, "hind": 0.5}
# A foreleg folded while its paw still trails turns its upper leg, and the sleeve
# on it, far from where the sweater was cut. So the shoulder blade picks the leg
# up first: the blade's rise and the wrist's share of it (units), cresting this
# far through the swing; the elbow folds once the paw has come under the shoulder.
HIKE = (0.09, 0.07)
EARLY = 0.3


def flights():
    """AIR as PHASES and STANCE imply it."""
    air = {}
    for limb, side, phase in PHASES:
        lift = round(FRAMES * ((phase + STANCE) % 1), 6)
        land = round(lift + FRAMES * (1 - STANCE), 6)
        air[f"{limb}.{side}"] = (
            ((lift, land),) if land <= FRAMES else ((0, land - FRAMES), (lift, FRAMES))
        )
    return air


def wave(cycle, peak, per=1):
    """A unit cosine that crests at `peak`, `per` times a cycle."""
    return math.cos(2 * math.pi * per * (cycle - peak))


def swung(phase, cycle):
    """How far through its swing the paw that lands at `phase` is: 0 while planted."""
    return max(0, ((cycle - phase) % 1 - STANCE) / (1 - STANCE))


def hurried(swing, half):
    """`swing` with its start hurried, or held back, so that it is halfway at `half`."""
    return swing + (0.5 - half) / (half * (1 - half)) * swing * (1 - swing)


def carried(swing, apex):
    """The share of a lift reached at `swing`: a smooth bump cresting at `apex`."""
    # Squared, the sine leaves and meets its floor with no speed and a finite push.
    return math.sin(math.pi * hurried(swing, apex)) ** 2


def folded(limb, swing):
    """The share of its fold a leg has at `swing`; a foreleg's is late and brief."""
    share = carried(swing, APEX[limb])
    return share * share if limb == "front" else share


def flight_rotation(name, cycle):
    """Relax the toes down in flight; landing and the entire stance remain level."""
    limb, _, side = name.split(".")
    phase = next(offset for group, leg, offset in PHASES if (group, leg) == (limb, side))
    # The paw hangs from the wrist by as much as the leg is folded.
    return Quaternion((1, 0, 0), math.radians(TOES[limb] * folded(limb, swung(phase, cycle))))


def lean(rig, bone, frame, turns=None, shift=None):
    """Key degrees nose up, left side up and nose to her left, and a shift, in model axes."""
    axes = rig.data.bones[bone].matrix_local.to_3x3().inverted()
    if turns is not None:
        nose_up, left_up, to_left = turns
        turns = tuple(axes @ Vector((-nose_up, -left_up, to_left)))
    if shift is not None:
        shift = tuple(axes @ Vector(shift))
    key_bone(rig, bone, frame, rotation=turns, location=shift)


def build(rig, start):
    if flights() != AIR:
        raise ValueError("walk: AIR disagrees with PHASES and STANCE")
    begin(rig, NAME, "standing", start, FRAMES)
    endpoints(rig, start, FRAMES, all_ik=True)
    # Poles level with each joint, so knees and elbows swing straight fore and aft.
    for frame in (start, start + FRAMES):
        for limb, side, _ in PHASES:
            ik_on(rig, limb, side, frame, pole=(1, 0, 0))
    # Include each paw's exact liftoff and landing, including across the seam.
    times = {sample / 4 * FRAMES / (FRAMES - 1) for sample in range((FRAMES - 1) * 4 + 1)}
    for _, _, phase in PHASES:
        times.update(FRAMES * ((phase + event) % 1) for event in (0, STANCE))
    excursion = STRIDE * STANCE
    for frame in sorted(times):
        cycle = (frame % FRAMES) / FRAMES
        late = cycle - LAG
        # The hips ride the root; pitching the pelvis gives the withers their own arc.
        bob = -HIPS[0] + HIPS[1] * wave(cycle, HIND, 2)
        withers = -WITHERS[0] + WITHERS[1] * wave(cycle, FRONT, 2)
        pitch = math.degrees((withers - bob) / SPAN)
        for limb, side, phase in PHASES:
            progress = (cycle - phase) % 1
            if progress <= STANCE:
                travel = -excursion / 2 + STRIDE * progress
                lift = 0.0
            else:
                swing = (progress - STANCE) / (1 - STANCE)
                along = hurried(swing, REACH[limb])
                eased = along**3 * (10 - 15 * along + 6 * along**2)
                # Match stance velocity and zero acceleration at either contact.
                travel = excursion / 2 + STRIDE * ((1 - STANCE) * swing - eased)
                lift = LIFT[limb] * folded(limb, swing)
                if limb == "front":
                    lift += HIKE[1] * carried(swing, EARLY)
            if limb == "front":
                # Center the front sweep under its shoulder.
                travel += 0.17
            # Paw controls inherit root translation; compensate so stance stays grounded.
            paw_target(rig, limb, side, start + frame, (0, travel, lift - bob))
        key_bone(rig, "root", start + frame, location=(0, bob, 0))
        # Each girdle leans over, and lifts, the side that carries it, and swings
        # that side's joint forward to meet its paw; the spine takes up the difference.
        sway = wave(cycle, HIND)
        hips = PELVIS[1] * wave(cycle, HIND + 0.25)
        ribs = CHEST[0] * wave(cycle, FRONT)
        tilt = (pitch, PELVIS[0] * sway, hips)
        lean(rig, "pelvis", start + frame, tilt, shift=(SWAY * sway, 0, 0))
        lean(rig, "spine", start + frame, (0, ribs - PELVIS[0] * sway, -hips))
        lean(rig, "chest", start + frame, (0, 0, CHEST[1] * wave(cycle, FRONT + 0.25)))
        # The shoulder blades slide on the ribs: forward to reach, back to push,
        # and the trunk hangs lowest from the blade that is not carrying it. A
        # blade lifts its own leg off the floor.
        for side, mid in (("L", FRONT), ("R", FRONT + 0.5)):
            hike = HIKE[0] * carried(swung(mid - STANCE / 2, cycle), EARLY)
            slide = (0, -BLADE[0] * wave(cycle, mid - 0.25), BLADE[1] * wave(cycle, mid) + hike)
            lean(rig, f"front.upper.{side}", start + frame, shift=slide)
        # Her head gives most of that back, a beat late, and nods under each front
        # footfall with the muzzle held level.
        nod = -NOD * wave(late, FRONT + 0.25, 2) - LEVEL[0] * pitch
        roll = -CHEST[0] * wave(late, FRONT)
        yaw = -CHEST[1] * wave(late, FRONT + 0.25)
        lean(rig, "neck", start + frame, (nod, BACK[0] * roll, BACK[0] * yaw))
        level = -LEVEL[1] * (pitch + nod)
        lean(rig, "head", start + frame, (level, BACK[1] * roll, BACK[1] * yaw))
        # Carried high, the tail trails the hips.
        axes = rig.data.bones["tail.1"].matrix_local.to_3x3().inverted()
        wag = axes @ Vector((0, 0, -TAIL * wave(late, HIND + 0.25)))
        key_bone(rig, "tail.1", start + frame, rotation=(10 + wag.x, wag.y, wag.z))
    # at() maps the normalized cycle onto the actual 19-frame interval. Linear
    # target travel cancels STRIDE / duration runtime motion throughout stance;
    # identical linear root/target timing also cancels the inherited bob. Every
    # channel is keyed four times a frame, and an eased end key would stall her
    # at the seam, so all of them run straight from key to key.
    paths = {curve.data_path for curve in curves(rig.animation_data.action)}
    return finish(rig, start, linear_paths=paths, paw_rotation=flight_rotation)
