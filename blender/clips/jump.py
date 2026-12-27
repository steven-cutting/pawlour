"""A leap in place: she gathers, springs off her hind legs, tucks through the air and catches herself."""

import cmath
import math

from _keys import PAWS, at, begin, curves, endpoints, finish, key_bone, paw_target
from mathutils import Quaternion, Vector

NAME = "jump"
LOOP = False
FRAMES = 36
MARKS = {"takeoff": 10, "landing": 22}
AIR = {
    "front.L": ((8, 22),),
    "front.R": ((8, 22),),
    "hind.L": ((10, 24),),
    "hind.R": ((10, 24),),
}
# Her trunk's key poses: frame, then how far the middle of her back is ahead of
# and above where it stands, in model units, then degrees of pelvis (nose up),
# thigh (swung back), spine (rounding, nose down) and chest (nose up). She
# pitches about that middle, as a body in the air does, so its straight line
# through the flight is a true ballistic arc once the runtime adds its own.
# None leaves a track to ease past; (value, slope) states its speed; a frame
# given twice is a corner, where the runtime starts or stops carrying her and
# what the clip holds changes speed at once. At 22 her forepaws take the fall:
# her chest slows and her turn reverses, while her hips keep the speed the arc
# brought them (from about the bed's height; a longer fall brings more) until her
# hind paws land at 24 and fold under her.
poses = (
    (0, 0, 0, 0, 0, 0, 0),
    (6, -0.25, (-0.205, -0.036), 14, -8, 7, -1),
    (7, -0.206, -0.257, 11.4, -9, 6, 1),
    (7.5, -0.158, -0.232, 9.5, -6.5, 4.5, 2.5),
    (8, -0.095, -0.161, 8.5, -4, 3, 4),
    (8.5, -0.013, -0.052, 11.1, 3, 0, 5),
    (9, 0.086, 0.097, 16.2, 12, -3, 6),
    (10, (0.267, 0.2), (0.449, 0.36), (21.8, -1), 50, -8, 8),
    (10, (0.267, -0.037), (0.449, -0.02), None, None, None, None),
    (13, None, None, 15.7, 47, -2, 5),
    (16, None, None, 7.3, 19, 4, 2),
    (19, None, None, -7.4, 4, 1, 0),
    (22, (-0.174, -0.037), (0.208, -0.02), (-22, -3.5), -5, -4, -2),
    (22, (-0.174, 0.14), (0.208, -0.22), (-22, 6.5), None, None, None),
    (23, -0.104, 0.009, -11.4, -2, -1, -6),
    (24, -0.068, -0.132, 3.3, 1, 2, -15),
    (25, -0.045, -0.183, 14, -8, 4, -24),
    (26, -0.027, -0.195, 18.6, -13, 4.5, -26),
    (27, -0.015, -0.174, 18, -13, 4, -23),
    (28, -0.007, -0.133, 13.4, -10, 3.5, -16),
    (29, -0.004, -0.069, 7.9, -6, 3, -9),
    (30, -0.002, -0.012, 3.8, -2, 2.5, -4),
    (31, -0.001, 0.014, 0.9, 0, 1.4, -1.4),
    (32, 0, 0, 0, 0, 0, 0),
    (36, 0, 0, 0, 0, 0, 0),
)
trunk = ("ahead", "above", "pelvis", "thigh", "spine", "chest")
# Every other track is knots of (frame, value) or (frame, value, slope).
tracks = {
    # Where her head points, nose up from how she holds it standing.
    "gaze": ((0, 0), (3, -8), (7, 8), (10, 8), (16, 0), (22, -6), (26, -12), (30.5, 3), (36, 0)),
    # Degrees the tail's root drops; the springs carry the rest of it.
    "tail": ((0, 0), (6, 8), (10, -15), (16, 10), (22, 20), (26, 10), (30, -8), (36, 0)),
    # A leg in the air, in degrees from how it stands: its upper bone swung
    # forward from the body, and its lower bone folded forward on the upper.
    # `aloft` adds the ends, where the paw leaves its footprint and meets it.
    "front.upper": ((8.5, -14), (9, -15), (10, -22), (12.5, -24), (17.4, -22), (20.5, -4)),
    "front.lower": ((8.5, 22), (9, 42), (10, 80), (12.5, 116), (17.4, 118), (20.5, 40)),
    "hind.shin": ((11, 24), (13, -25), (16, -54), (19, -36), (21, -19), (22, -1), (23, -4)),
    "hind.hock": ((11, 3), (13, 40), (16, 48), (19, 49), (21, 39), (22, 33), (23, 30)),
    # How far a paw in the air points its toes down: no further than its height
    # in place allows, since the checks play the clip without the runtime's arc.
    "front.toes": ((8, 0), (10, 30), (12, 65), (16, 70), (18, 50), (20, 10), (21, 0), (22, 0)),
    "hind.toes": ((10, 0), (11, 16), (12.5, 70), (16, 70), (20, 30), (24, 0)),
}
for frame, *cells in poses:
    for name, cell in zip(trunk, cells, strict=True):
        if cell is not None:
            knot = (frame, *cell) if isinstance(cell, tuple) else (frame, cell)
            tracks[name] = (*tracks.get(name, ()), knot)
# Frames her right paws trail her left at the middle of their time in the air.
lag = {"front": 1.0, "hind": 1.2}
# The top of each leg's chain, and the three joints a paw's place decides: root, fold and paw.
tops = {"front": "upper", "hind": "thigh"}
legs = {"front": ("upper", "lower", "paw"), "hind": ("shin", "hock", "paw")}


def slope(knots, index):
    """A stated slope, else one that eases through a turn and rests at an end or a corner."""
    if len(knots[index]) == 3:
        return knots[index][2]
    if index in (0, len(knots) - 1):
        return 0.0
    (f0, v0, *_), (f1, v1, *_), (f2, v2, *_) = knots[index - 1 : index + 2]
    if f1 in (f0, f2):
        return 0.0
    before, after = (v1 - v0) / (f1 - f0), (v2 - v1) / (f2 - f1)
    if before * after <= 0:
        return 0.0
    return (before * (f2 - f1) + after * (f1 - f0)) / (f2 - f0)


def value(knots, frame):
    """A track at a frame: a cubic through the two knots around it."""
    index = max(
        i for i, knot in enumerate(knots[:-1]) if knot[0] <= frame and knot[0] < knots[i + 1][0]
    )
    (f0, v0, *_), (f1, v1, *_) = knots[index : index + 2]
    span = f1 - f0
    t = (frame - f0) / span
    return (
        (2 * t**3 - 3 * t**2 + 1) * v0
        + (t**3 - 2 * t**2 + t) * span * slope(knots, index)
        + (3 * t**2 - 2 * t**3) * v1
        + (t**3 - t**2) * span * slope(knots, index + 1)
    )


def turn(degrees):
    """A pitch in her side plane, where ahead is real and up is imaginary: nose up."""
    return cmath.rect(1, math.radians(degrees))


def settled(frame):
    """How much of the tracks her body takes: all of them, but for easing out of and into the stand.

    A standing foreleg is all but straight, so its elbow moves as the square root
    of the chest's drop. Easing the drop itself to rest squares that away. She
    is standing by 32: the runtime blends the last frames into what she does
    next, so only her head and tail still move through them.
    """
    t = max(0, min(frame / 4, (32 - frame) / 1.5, 1))
    return t * t * (3 - 2 * t)


def body(joints, frame):
    """Her trunk at a frame: its tracks, where the pelvis sits, and each leg's top, root and pitch."""
    now = {name: settled(frame) * value(tracks[name], frame) for name in trunk}
    lean, back = turn(now["pelvis"]), turn(now["pelvis"] - now["spine"])
    fore, swung = back * turn(now["chest"]), lean * turn(-now["thigh"])
    pelvis, spine, chest = joints["pelvis"], joints["spine"], joints["chest"]
    middle = (spine + chest) / 2
    centre = complex(now["ahead"], now["above"])
    seat = middle + centre - (chest - middle) * back - (spine - pelvis) * lean
    shoulder = (
        seat
        + (spine - pelvis) * lean
        + (chest - spine) * back
        + (joints["front.upper"] - chest) * fore
    )
    hip = seat + (joints["hind.thigh"] - pelvis) * lean
    stifle = hip + (joints["hind.shin"] - joints["hind.thigh"]) * swung
    return now, seat, {"front": (shoulder, shoulder, fore), "hind": (hip, stifle, swung)}


def standing(joints, limb):
    """A leg as it stands: root to fold, fold to paw, and its footprint."""
    root, fold, paw = (joints[f"{limb}.{name}"] for name in legs[limb])
    return fold - root, paw - fold, paw


def planted(joints, limb, frame):
    """The two folds, in degrees, that hold a leg's paw on its footprint: the fold sits behind."""
    _, root, pitch = body(joints, frame)[2][limb]
    first, second, paw = standing(joints, limb)
    line = paw - root
    span = min(abs(line), abs(first) + abs(second) - 0.001)
    inside = math.acos((abs(first) ** 2 + span**2 - abs(second) ** 2) / (2 * abs(first) * span))
    upper = abs(first) * line / abs(line) * cmath.rect(1, -inside) / (first * pitch)
    lower = (line / (pitch * upper) - first) / second
    return math.degrees(cmath.phase(upper)), math.degrees(cmath.phase(lower))


def aloft(joints, paw):
    """A paw's two fold tracks through the air.

    Each end is the fold that holds the paw on its footprint there, moving as it
    would to hold it a moment into the air, so the paw leaves the floor and meets
    it at rest on it, whatever her body is doing.
    """
    limb = paw.split(".")[0]
    ends = []
    for frame, near in zip(AIR[paw][0], (0.01, -0.01), strict=True):
        here, there = planted(joints, limb, frame), planted(joints, limb, frame + near)
        ends.append([(frame, a, (b - a) / near) for a, b in zip(here, there, strict=True)])
    return [
        (ends[0][fold], *tracks[f"{limb}.{legs[limb][fold]}"], ends[1][fold]) for fold in (0, 1)
    ]


def moment(limb, side, frame):
    """A paw's own time in the air, its right trailing its left, or None while it is planted."""
    lift, land = AIR[f"{limb}.{side}"][0]
    if not lift < frame < land:
        return None
    phase = (frame - lift) / (land - lift)
    return frame - lag[limb] * math.sin(math.pi * phase) ** 2 * (side == "R")


def toes(name, cycle):
    """Fold the paws in the air; a planted sole stays level."""
    limb, _, side = name.split(".")
    time = moment(limb, side, cycle * FRAMES)
    pitch = 0 if time is None else value(tracks[f"{limb}.toes"], time)
    return Quaternion((1, 0, 0), math.radians(pitch))


def aim(rig, limb, side, frame, middle):
    """Carry a leg's pole beside the middle of the leg, as `ik_on` sets it, so the fold stays in line."""
    pole = rig.pose.bones[f"CTRL.{limb}.bend.{side}"]
    top, paw = (rig.data.bones[f"{limb}.{name}.{side}"].head_local for name in (tops[limb], "paw"))
    goal = Vector(((top.x + paw.x) / 2 + 1, -middle.real, middle.imag))
    pole.location = pole.bone.matrix_local.to_3x3().inverted() @ (goal - pole.bone.head_local)
    pole.keyframe_insert("location", frame=at(frame), group=pole.name)


def build(rig, start):
    begin(rig, NAME, "standing", start, FRAMES)
    endpoints(rig, start, FRAMES, all_ik=True)
    rest = rig.data.bones
    # Her joints at rest in her side plane, a left bone standing for its pair.
    joints = {
        bone.name.removesuffix(".L"): complex(-bone.head_local.y, bone.head_local.z)
        for bone in rest
    }
    flights = {f"{limb}.{side}": aloft(joints, f"{limb}.{side}") for limb, side in PAWS}
    axes = rest["pelvis"].matrix_local.to_3x3().inverted()
    # Sixteenths of the strip's frames, close enough to hold a planted paw
    # through her fastest push, and the exact frame of every contact.
    times = {sample / 16 * FRAMES / (FRAMES - 1) for sample in range((FRAMES - 1) * 16 + 1)}
    times.update(frame for spans in AIR.values() for span in spans for frame in span)
    for frame in sorted(times):
        now, seat, limbs = body(joints, frame)
        shift = axes @ Vector(
            (0, joints["pelvis"].real - seat.real, seat.imag - joints["pelvis"].imag)
        )
        key_bone(rig, "pelvis", start + frame, rotation=(now["pelvis"], 0, 0), location=shift)
        look = value(tracks["gaze"], frame) - now["pelvis"] + now["spine"] - now["chest"]
        turns = {
            "spine": now["spine"],
            "chest": now["chest"],
            "tail.1": value(tracks["tail"], frame),
            "neck": 0.6 * look,
            "head": 0.4 * look,
        }
        for bone, angle in turns.items():
            key_bone(rig, bone, start + frame, rotation=(angle, 0, 0))
        for limb, side in PAWS:
            top, root, pitch = limbs[limb]
            first, second, footprint = standing(joints, limb)
            time = moment(limb, side, frame)
            if time is None:
                paw, (upper, lower) = footprint, planted(joints, limb, frame)
            else:
                upper, lower = (value(knots, time) for knots in flights[f"{limb}.{side}"])
                paw = root + (first + second * turn(lower)) * pitch * turn(upper)
            offset = paw - footprint
            paw_target(rig, limb, side, start + frame, (0, -offset.real, offset.imag))
            aim(rig, limb, side, start + frame, (top + paw) / 2)
            # The rig's solver would swing the thigh to reach, so pose the hind
            # leg for it; the solver then has only the last hair to close.
            if limb == "hind":
                for bone, angle in (("thigh", now["thigh"]), ("shin", -upper), ("hock", -lower)):
                    key_bone(rig, f"hind.{bone}.{side}", start + frame, rotation=(angle, 0, 0))
    paths = {curve.data_path for curve in curves(rig.animation_data.action)}
    return finish(rig, start, linear_paths=paths, paw_rotation=toes)
