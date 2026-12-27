"""A play bow at the rope: she pounces on it, shakes it, lets it fall and pats it away twice."""

import cmath
import math

from _keys import at, begin, endpoints, finish, key_bone, paw_target
from mathutils import Matrix, Quaternion, Vector

NAME = "play"
LOOP = True
FRAMES = 154
LOOP_FROM = 14
MARKS = {"grab": 56, "drop": 110, "pat": 128, "tap": 138}
AIR = {
    "front.L": ((3, 9), (50, 56), (122, 149)),
    "front.R": ((4, 10), (51, 57), (145, 150)),
}
TRUNK = ("pelvis", "spine", "chest", "neck", "head", "tail.1")
LEG = ("thigh", "shin", "hock", "paw")
# The sweater's correctives wake when a thigh or an upper foreleg turns a quarter
# of a radian from its parent, and they flare its sleeves. The thighs are held
# to about this many degrees; the sheet keeps her shoulders near over her elbows.
SWING = 12
# Each track is runs of frame:value or frame:value:slope knots, in event frames.
# Runs meet at a corner, which is where a paw meets or leaves the floor. Lengths
# are model units and angles degrees, all measured from how she stands.
SHEET = {
    # Her shoulders, ahead of and above where they stand, and her hips above
    # theirs: her back pitches to join the two, so the bow hinges at the hips.
    "ahead": "0:0 3:-0.05 10:-0.16 14:-0.14:0.005 20:-0.12 27:-0.15 36:-0.13 45:-0.15 49.5:-0.27"
    " 53:0.18 56:0.47:0.07 58.7:0.54 61:0.5 69:0.23 73:0.25 84:0.2 95:0.25 104:0.24 112:0.33"
    " 119:0.35 128:0.44 133:0.52 138:0.57 139.5:0.575 142:0.51:-0.05 145:0.27:-0.1"
    " 149.5:-0.09:-0.065 152:-0.165 154:-0.14:0.005",
    "up": "0:0 3:-0.015 10.5:-0.84 14:-0.78:0.012 17:-0.76 21:-0.8 25:-0.75 29:-0.79 34:-0.76"
    " 40:-0.78 45:-0.76 49.5:-0.82 53:-0.6 56:-0.7 58:-0.76 61:-0.72 69:-0.33 73:-0.36"
    " 79:-0.33 86:-0.38 94:-0.34 103.5:-0.36 111.5:-0.42 116:-0.44 121:-0.46 128:-0.6 130:-0.66"
    " 134:-0.66 138:-0.7 140.5:-0.745 145:-0.604:0.05 146.3:-0.571 149:-0.72:-0.11 151.2:-0.84"
    " 154:-0.78:0.012",
    "hips": "0:0 3:-0.08 10:0.08 14:0.06:-0.004 21:0.08 25:0.04 29:0.07 34:0.05 45:0.06 49.5:0.11"
    " 53:0 56:-0.12 59:-0.15 69:-0.14 85:-0.19 98:-0.155 107:-0.145 121:-0.16 129:-0.15"
    " 140:-0.13 145:-0.08 151:0.085 154:0.06:-0.004",
    # How far her back rounds, nose down, behind her ribs and then at her shoulders.
    "spine": "0:0 3:-1 11:-5 14:-4:0.15 21:-3.2 30:-4.8 38:-3.5 46:-4 50:-6 53:0 57:7 61:5 69:-1"
    " 104:0 112.5:2 128:4 140:5 144.5:6 151:-5 154:-4:0.15",
    "chest": "0:0 3:-2 12:-13 14:-12:0.2 20:-11 28:-12.6 37:-11.4 46:-12 50:-13 53:-2 57.5:9"
    " 62:6 70:-1 103:0 111.5:3 128:5 140:4 152:-13 154:-12:0.2",
    # Where her neck and her muzzle point, nose down from how she carries them standing.
    "neck": "0:0 2.5:-10 11:25 14:22:-0.5 19:20 26:23 34:20 45:22 50:15 53:30 56:46:2 58:49"
    " 60.5:46 69:8 73:12 101:12 110.5:18 116:24 121:23 128:19 131:22 139:20 143:17 147:13"
    " 151:25 154:22:-0.5",
    "head": "0:0 2:-6 6:-2 12:25 14:17:-1.5 18:13 26:16 33:11 44:14 50.5:6 56:47:3 58:51 60:49"
    " 66:-8 72:6 76:4 99.5:5 109:34 113:37 117:48 122:46 128:48 130.5:53 134:48 139.5:53"
    " 143.5:42 148:20 152:25 154:17:-1.5",
    # How high she carries her tail.
    "tail": "0:0 3:6 12:30 14:26 46:27 50:32 57:8 66:22 105:18 113:12 122:20 130:26 142:24"
    " 147:19 152:30 154:26",
    # Her whole back turning to her left about her shoulders, which swings her rump right.
    "wag": "0:0 15:0 18:4 22:-4.5 26:4.5 30:-4 34:3 38:-3 42:2 46:0 118:0 123:-2 142:-2 150.5:0",
    # Her shoulders to her left, and her ribs rolling left side down.
    "sway": "0:0 117:0 122:-0.1 128:-0.12 143:-0.11 145:-0.09:0.02 149.5:-0.01 152:0",
    "roll": "0:0 117:0 122:-3 126:-4 129:3 133:-1 139:2 142:0.5 145:2.5 149.5:-1.5 152.5:0",
    # Her head: left ear down, and turned to her left.
    "tilt": "0:0 28:0 33:13 39:11 43:13 47.5:0 110:0 115:-14 120:-11 125:0",
    "look": "0:0 16:0 22:3 28:-2 34:0 118:0 124:5 141:4 150:0",
    # The shake is the neck's turn to her left; the rest of her takes it from there.
    "shake": "70:0 72:-8 76:20 80:-30 84:32 88:-26 92:16 96:-7 100:3 104:0",
    # A front paw off the floor: ahead of and above its footprint, and how far
    # its toes point down. Both hop forward into the bow and again onto the
    # rope, the right a frame behind the left; the right pushes her home and
    # follows.
    "hop.ahead": "3:0 6:0.26 9:0.4 | 50:0.4 56:0.83",
    "hop.up": "3:0 5.5:0.17 9:0:-0.1 | 50:0 53:0.26 56:0:-0.14",
    "hop.toes": "3:0 5.5:28 9:0 | 50:0 52.5:30 56:0",
    "home.ahead": "145:0.83 150:0.4",
    "home.up": "145:0 147.5:0.2 150:0:-0.1",
    "home.toes": "145:0 147:25 150:0",
    # Her left paw at the rope: down behind it and a push; a smaller tap that
    # rests on it while she gathers herself; and home.
    "pat.ahead": "122:0.83 124.8:0.81 128:0.9:0.09 133:1.15 134.5:1.14 138:1.225:0.012 142:1.245"
    " 145.5:0.9 149:0.4",
    "pat.up": "122:0 125:0.4 128:0:-0.25 | 128:0 133:0 | 133:0 135.5:0.15 138:0:-0.12"
    " | 138:0 142:0 | 142:0 145.3:0.3 149:0:-0.1",
    "pat.in": "122:0 128:-0.1 142:-0.1 149:0",
    "pat.toes": "122:0 124:40 126.5:-12 128:0 | 128:0 133:0 | 133:0 135:14 137:-5 138:0"
    " | 138:0 142:0 | 142:0 144.5:30 147.5:8 149:0",
}
TRACKS = {
    name: [
        [[float(x) for x in knot.split(":")] for knot in run.split()] for run in runs.split("|")
    ]
    for name, runs in SHEET.items()
}


def slope(run, index):
    """A stated slope, else one that never overshoots a knot and rests at the ends of a run."""
    if len(run[index]) == 3:
        return run[index][2]
    if index in (0, len(run) - 1):
        return 0.0
    (f0, v0, *_), (f1, v1, *_), (f2, v2, *_) = run[index - 1 : index + 2]
    before, after = (v1 - v0) / (f1 - f0), (v2 - v1) / (f2 - f1)
    if before * after <= 0:
        return 0.0
    early, late = 2 * (f2 - f1) + (f1 - f0), (f2 - f1) + 2 * (f1 - f0)
    return (early + late) / (early / before + late / after)


def value(track, frame):
    """A track at a frame: a cubic through the two knots around it, held outside its runs."""
    runs = TRACKS[track]
    run = next((run for run in runs if frame <= run[-1][0]), runs[-1])
    frame = min(max(frame, run[0][0]), run[-1][0])
    index = max(i for i, knot in enumerate(run[:-1]) if knot[0] <= frame)
    (f0, v0, *_), (f1, v1, *_) = run[index : index + 2]
    span = f1 - f0
    t = (frame - f0) / span
    return (
        (2 * t**3 - 3 * t**2 + 1) * v0
        + (t**3 - 2 * t**2 + t) * span * slope(run, index)
        + (3 * t**2 - 2 * t**3) * v1
        + (t**3 - t**2) * span * slope(run, index + 1)
    )


def nose_down(degrees):
    """A pitch in her side plane, where ahead is real and up is imaginary."""
    return cmath.rect(1, -math.radians(degrees))


def pitched(posed, rest):
    """How far nose down one direction in her side plane is from another."""
    return -math.degrees(cmath.phase(posed / rest))


def turned(axes, pitch=0.0, yaw=0.0, roll=0.0):
    """key_bone's rotation for a bone with these rest axes: nose down, to her left, left side down."""
    turn = (
        Matrix.Rotation(math.radians(yaw), 3, "Z")
        @ Matrix.Rotation(math.radians(pitch), 3, "X")
        @ Matrix.Rotation(math.radians(roll), 3, "Y")
    )
    local = axes.inverted() @ turn @ axes
    return tuple(math.degrees(angle) for angle in local.to_euler("XYZ"))


def reach(side, frame):
    """A front paw from its footprint: (to her left, ahead, above), and its toes' pitch."""
    late = frame > MARKS["drop"]
    if late and side == "L":
        offset = (value("pat.in", frame), value("pat.ahead", frame), value("pat.up", frame))
        return offset, value("pat.toes", frame)
    hop = "home" if late else "hop"
    if not late and side == "R":
        frame -= 1
    offset = (0, value(f"{hop}.ahead", frame), value(f"{hop}.up", frame))
    return offset, value(f"{hop}.toes", frame)


def toes(name, cycle):
    """Relax a lifted front paw's toes; a planted sole stays level."""
    limb, _, side = name.split(".")
    pitch = reach(side, cycle * FRAMES)[1] if limb == "front" else 0
    return Quaternion((1, 0, 0), math.radians(pitch))


def aim(rig, side, frame, goal):
    """Hold a foreleg's pole beside the middle of the leg, so its elbow folds straight back."""
    pole = rig.pose.bones[f"CTRL.front.bend.{side}"]
    pole.location = pole.bone.matrix_local.to_3x3().inverted() @ (goal - pole.bone.head_local)
    pole.keyframe_insert("location", frame=at(frame), group=pole.name)


def build(rig, start):
    begin(rig, NAME, "standing", start, FRAMES)
    endpoints(rig, start, FRAMES, all_ik=True)
    bones = rig.data.bones
    hind = [f"hind.{bone}.{side}" for bone in LEG[:3] for side in "LR"]
    axes = {bone: bones[bone].matrix_local.to_3x3() for bone in (*TRUNK, *hind)}
    pelvis, spine, chest, shoulder, hip, knee, tarsus, ankle = (
        complex(-bones[name].head_local.y, bones[name].head_local.z)
        for name in ("pelvis", "spine", "chest", "front.upper.L", *(f"hind.{b}.L" for b in LEG))
    )
    shin, cannon = abs(tarsus - knee), abs(ankle - tarsus)
    # Quarter frames of the strip, and the exact frame of every contact and mark.
    total = (FRAMES - 1) * 4
    times = {FRAMES * sample / total for sample in range(total + 1)} | {LOOP_FROM, *MARKS.values()}
    times.update(frame for spans in AIR.values() for span in spans for frame in span)
    for frame in sorted(times):
        now = {track: value(track, frame) for track in SHEET if "." not in track}
        shake, early, late = (value("shake", frame + lead) for lead in (0, 1, -1))
        # Her back from hip to shoulder, pitched until the two are as far apart
        # in height as the sheet asks, and hung from the shoulders.
        bend = now["spine"] + now["chest"]
        back = (
            (spine - hip)
            + (chest - spine) * nose_down(now["spine"])
            + (shoulder - chest) * nose_down(bend)
        )
        rise = shoulder.imag + now["up"] - hip.imag - now["hips"]
        pitch = math.degrees(cmath.phase(back) - math.asin(rise / abs(back)))
        lean = nose_down(pitch)
        haunch = shoulder + complex(now["ahead"], now["up"]) - back * lean
        seat = haunch + (pelvis - hip) * lean
        # Her ribs lead the shake by a frame and her hips answer it the other way.
        yaws = [now["wag"] - 0.09 * early, now["wag"] + 0.05 * early, now["wag"] + 0.19 * early]
        spans = (
            (spine - pelvis) * lean,
            (chest - spine) * lean * nose_down(now["spine"]),
            (shoulder - chest) * lean * nose_down(bend),
        )
        # Her shoulders give a little to the other side, and her ribs roll with them.
        aside = (
            now["sway"]
            - 0.0025 * early
            - sum(
                span.real * math.sin(math.radians(yaw))
                for span, yaw in zip(spans, yaws, strict=True)
            )
        )
        shift = axes["pelvis"].inverted() @ Vector(
            (aside, pelvis.real - seat.real, seat.imag - pelvis.imag)
        )
        key_bone(rig, "pelvis", start + frame, turned(axes["pelvis"], pitch, yaws[0]), shift)
        turns = {
            "spine": (now["spine"], yaws[1] - yaws[0], 0),
            "chest": (now["chest"], yaws[2] - yaws[1], now["roll"] + 0.1 * early),
            "neck": (now["neck"] - pitch - bend, shake - now["wag"], -0.08 * shake),
            # Her head follows her neck a frame late, and rolls against the turn.
            "head": (
                now["head"] - now["neck"],
                0.5 * late + now["look"],
                now["tilt"] - 0.25 * late,
            ),
            "tail.1": (now["tail"], 0, 0),
        }
        # The rig's solver would swing a thigh as far as it liked. Pose the hind
        # legs for it instead: each thigh stays near where the pelvis carries it,
        # leaning after the paw as her hips travel, and the shin and hock fold
        # to the footprint, so the solver has only the last hair to close.
        trail = pitched(haunch - ankle, hip - ankle)
        swing = SWING * math.tanh((pitch - trail) / SWING)
        stifle = haunch + (knee - hip) * nose_down(pitch - swing)
        span = abs(ankle - stifle)
        if span > shin + cannon - 0.002:
            raise ValueError(f"{NAME}: a hind paw cannot stay on its footprint at frame {frame:g}")
        inside = math.degrees(math.acos((shin**2 + span**2 - cannon**2) / (2 * shin * span)))
        heel = stifle + shin * (ankle - stifle) / span * nose_down(inside)
        folds = (
            pitch - swing,
            pitched(heel - stifle, tarsus - knee),
            pitched(ankle - heel, ankle - tarsus),
        )
        for side in "LR":
            for bone, fold, parent in zip(LEG[:3], folds, (pitch, *folds[:2]), strict=True):
                turns[f"hind.{bone}.{side}"] = (fold - parent, 0, 0)
        for bone, turn in turns.items():
            key_bone(rig, bone, start + frame, turned(axes[bone], *turn))
        joint = Vector(
            (
                now["sway"] - 0.0025 * early,
                -shoulder.real - now["ahead"],
                shoulder.imag + now["up"],
            )
        )
        for side in "LR":
            (left, ahead, above), _ = reach(side, frame)
            paw_target(rig, "front", side, start + frame, (left, -ahead, above))
            paw = bones[f"front.paw.{side}"].head_local + Vector((left, -ahead, above))
            aim(rig, side, start + frame, (joint + paw) / 2 + Vector((1 + paw.x / 2, 0, 0)))
    paths = {
        f'pose.bones["{bone}"].{channel}'
        for bone in (
            *TRUNK,
            *hind,
            *(f"CTRL.front.{part}.{side}" for part in ("paw", "bend") for side in "LR"),
        )
        for channel in ("location", "rotation_quaternion")
    }
    return finish(rig, start, linear_paths=paths, paw_rotation=toes)
