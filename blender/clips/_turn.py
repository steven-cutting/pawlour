"""Stepping round on the spot to either hand, on the walk's four footfalls."""

import math

from _keys import at, begin, endpoints, finish, footprints, key_bone, paw_target
from mathutils import Euler, Matrix, Quaternion, Vector

# The walk's own footfalls: the runtime blends the three clips in step.
from walk import PHASES, STANCE

LIFT = {"front": 0.16, "hind": 0.14}
# Model units a pair's ankles keep between them where the closing paw lands,
# half a stride into its partner's stance: a cuff's width and a little.
CLEAR = 0.42
BODY = ("pelvis", "spine", "chest", "neck", "head", "tail.1")
# Model units forward to the shoulders from the hips and from the spine's root,
# and forward along the neck.
TRUNK = 1.56
REACH = 1.17
NECK = 0.39


def flights(frames):
    """AIR as PHASES and STANCE imply it."""
    air = {}
    for limb, side, phase in PHASES:
        lift = round(frames * ((phase + STANCE) % 1), 6)
        land = round(lift + frames * (1 - STANCE), 6)
        air[f"{limb}.{side}"] = (
            ((lift, land),) if land <= frames else ((0, land - frames), (lift, frames))
        )
    return air


def step(turn, progress):
    """Degrees a paw stands round the root from the middle of its arc, and its swing 0..1."""
    if progress <= STANCE:
        # The runtime turns her over a planted paw, so here it rides backwards.
        return turn * (STANCE / 2 - progress), 0.0
    swing = (progress - STANCE) / (1 - STANCE)
    eased = swing**3 * (10 - 15 * swing + 6 * swing**2)
    # Match the stance's angular velocity, with zero acceleration, at either contact.
    return turn * (eased - STANCE / 2 - (1 - STANCE) * swing), swing


def wave(cycle, crest, beats=1):
    """A unit wave with `beats` crests a cycle, one of them at `crest`."""
    return math.cos(2 * math.pi * beats * (cycle - crest))


def aim(rig, paw, frame, joint, heading):
    """Point a leg's bend `heading` degrees round from fore and aft."""
    bend = rig.pose.bones[f"CTRL.{paw[0]}.bend.{paw[1]}"]
    # ik_on's pole sits beside the middle of the leg, where a left leg stepping
    # out twists more than the right one. Level with the joint, the two mirror.
    goal = joint + Matrix.Rotation(math.radians(heading), 3, "Z") @ Vector((1, 0, 0))
    bend.location = bend.bone.matrix_local.to_3x3().inverted() @ (goal - bend.bone.head_local)
    bend.keyframe_insert("location", frame=at(frame), group=bend.name)


def build(rig, start, name, frames, turn):
    """Key one stride that the runtime turns `turn` degrees."""
    begin(rig, name, "standing", start, frames)
    endpoints(rig, start, frames, all_ik=True)
    hand = math.copysign(1, turn)
    # Where each leg hangs from, as the bend poles see it: they ride on the root.
    joints = {}
    for limb, side, _ in PHASES:
        first = "upper" if limb == "front" else "thigh"
        joints[limb, side] = rig.pose.bones[f"{limb}.{first}.{side}"].head.copy()
        joints[limb, side].z -= rig.pose.bones["root"].location[1]
    rests = {
        (limb, side): rig.data.bones[f"{limb}.paw.{side}"].head_local.copy()
        for limb, side, _ in PHASES
    }
    planted = footprints()
    # Each arc is centred on its footprint, or as far outside it as keeps a stride
    # this long from setting the closing paw down on its partner. Outwards is
    # clockwise from above for her left hind and right front paws.
    splay = {}
    for paw, point in planted.items():
        stood = math.degrees(math.atan(abs(point.x / point.y)))
        gap = 2 * math.degrees(math.asin(CLEAR / 2 / point.to_2d().length))
        out = max(0, gap / 2 + abs(turn) / 4 - stood)
        splay[paw] = -math.copysign(out, point.x * point.y)
    # A front pad toes out with its arc. Round the root that would toe a hind pad
    # in, so those sweep evenly about straight ahead.
    toe = {paw: angle if paw[0] == "front" else 0.0 for paw, angle in splay.items()}
    # Each body bone's model axes in its own, so a pose can be stated in model terms.
    local = {bone: rig.pose.bones[bone].matrix.to_3x3().inverted() for bone in BODY}

    def pose(bone, frame, pitch=0.0, roll=0.0, yaw=0.0):
        """Key a bone nose-down, rolled onto her left side and turned left, in degrees."""
        world = Euler((math.radians(pitch), math.radians(roll), math.radians(yaw))).to_matrix()
        delta = (local[bone] @ world @ local[bone].inverted()).to_euler("XYZ")
        key_bone(rig, bone, frame, rotation=tuple(math.degrees(angle) for angle in delta))

    def rotation(paw, cycle):
        """A planted pad turns with the floor; a lifted one unwinds, its toes hanging."""
        limb, _, side = paw.split(".")
        phase = next(offset for group, leg, offset in PHASES if (group, leg) == (limb, side))
        angle, swing = step(turn, (cycle - phase) % 1)
        droop = 14 * math.sin(math.pi * swing) ** 2
        return Quaternion((0, 0, 1), math.radians(toe[limb, side] + angle)) @ Quaternion(
            (1, 0, 0), math.radians(droop)
        )

    # Include each paw's exact liftoff and landing, including across the seam.
    times = {sample / 4 * frames / (frames - 1) for sample in range((frames - 1) * 4 + 1)}
    for _, _, phase in PHASES:
        times.update(frames * ((phase + event) % 1) for event in (0, STANCE))
    for frame in sorted(times):
        cycle = (frame % frames) / frames
        # Each end vaults over its own legs: highest as a paw passes under it. The
        # hips also ride up as the hind paws close and sink as they straddle, by
        # more the longer the stride.
        hips = 0.03 * wave(cycle, 0.325, 2) + 0.00025 * turn * wave(cycle, 0.075)
        shoulders = 0.02 * wave(cycle, 0.075, 2)
        bob = -0.05 + hips
        nod = math.degrees((hips - shoulders) / TRUNK)
        # Each end leans over its supporting paw and lifts that side.
        rear = wave(cycle, 0.325)
        fore = wave(cycle, 0.575)
        sway = math.degrees((0.045 * fore - 0.07 * rear) / REACH)
        # Her head follows the shoulders late and by less; the neck takes up the rest.
        give = math.degrees((shoulders - 0.012 * wave(cycle, 0.135, 2)) / NECK)
        for limb, side, phase in PHASES:
            angle, swing = step(turn, (cycle - phase) % 1)
            round_root = Matrix.Rotation(math.radians(splay[limb, side] + angle), 3, "Z")
            point = round_root @ planted[limb, side]
            # Peeled off and set down without a snap, the apex a little before the middle.
            rise = math.sin(math.pi * swing**0.8) ** 2
            # Paw controls inherit root translation; compensate so stance stays grounded.
            point.z += LIFT[limb] * rise - bob
            paw_target(rig, limb, side, start + frame, point - rests[limb, side])
            # A foreleg turns out from the shoulder with its pad, the elbow in at her
            # chest: held fore and aft, the upper leg swings out and the sweater gapes.
            heading = toe[limb, side] + angle if limb == "front" else 0
            aim(rig, (limb, side), start + frame, joints[limb, side], heading)
        key_bone(rig, "root", start + frame, location=(0, bob, 0))
        # She curls into the turn: hips and shoulders stay over their paws, nose and tail lead.
        pose("pelvis", start + frame, pitch=nod, roll=-2.5 * rear, yaw=-3 * hand)
        lean = local["pelvis"] @ Vector((0.07 * rear, 0, 0))
        key_bone(rig, "pelvis", start + frame, location=tuple(lean))
        pose("spine", start + frame, roll=2.5 * rear - 1.5 * fore, yaw=3 * hand + sway)
        pose("chest", start + frame, yaw=3 * hand)
        # Her head rides level and steady over the working shoulders.
        pose("neck", start + frame, pitch=give - nod, roll=fore, yaw=6 * hand - 1.2 * sway)
        pose("head", start + frame, pitch=-give, roll=2 * hand, yaw=6 * hand)
        # Her tail is carried as high as on a walk and to the outside of the turn; the
        # runtime's springs trail it.
        pose("tail.1", start + frame, pitch=-10, yaw=10 * hand)
    # at() maps the normalized cycle onto the sampled interval. Linear target
    # travel between these samples keeps a planted paw on its circle, and
    # identical linear root/target timing cancels the inherited bob. The body and
    # the bends are keyed as densely, and linear too, so no curve eases into the seam.
    paths = {'pose.bones["root"].location', 'pose.bones["pelvis"].location'}
    paths |= {
        f'pose.bones["CTRL.{limb}.{control}.{side}"].location'
        for limb, side, _ in PHASES
        for control in ("paw", "bend")
    }
    paths |= {f'pose.bones["{bone}"].rotation_quaternion' for bone in BODY}
    return finish(rig, start, linear_paths=paths, paw_rotation=rotation)
