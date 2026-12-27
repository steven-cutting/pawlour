"""The reach into a floor bowl that drink and eat share, and the way down into it."""

import math

from _keys import key_bone

# Pitch offsets from standing at the settled reach, the nose held just clear of what is in
# the bowl: she leans over planted paws, the forelegs fold under the dropped chest, and the
# head lies nearer in line with the neck than it stands.
REACH = {"pelvis": -3, "spine": 3, "chest": -10, "neck": -43, "head": 14}
# The pelvis goes forward and a little down over the hind paws.
LEAN = (0.32, -0.03)
# Hips aside, and the yaw that swings them about a nose that stays where it is.
SWAY = (0.085, 1.63)
# The tail keeps its carriage as her rump tips up.
TAIL = 4
# How many frames after the head each part sets off, and how far past the reach it swings.
FOLLOW = {"head": (0, -1.5), "neck": (2, -1), "chest": (3, -0.4), "spine": (5, 0.3)}


def pitch(rig, bone, frame, offset=0.0):
    """Key a part's pitch as an offset from the reach."""
    key_bone(rig, bone, frame, rotation=(REACH[bone] + offset, 0, 0))


def lean(rig, frame, amount=1.0, side=0.0):
    """Key the pelvis: how far into the lean she is, and which side her hips are on."""
    key_bone(
        rig,
        "pelvis",
        frame,
        rotation=(REACH["pelvis"] * amount, 0, SWAY[1] * side),
        location=(SWAY[0] * side, LEAN[0] * amount, LEAN[1] * amount),
    )


def swing(part):
    """The side her hips are on, that far through one slow swing across and back."""
    return math.cos(math.tau * part)


def settled(rig, frame, **above):
    """Key the pose the body starts and ends on: the reach, each part as far above it as told."""
    for bone in FOLLOW:
        pitch(rig, bone, frame, above.get(bone, 0))
    lean(rig, frame, side=1)
    key_bone(rig, "tail.1", frame, rotation=(TAIL, 0, 0))


def lead_in(rig, start, settle, **above):
    """Standing to the settled pose: the head first, the rest behind it, a small overshoot."""
    # The nose dips before the neck carries it down, then stretches out to the bowl.
    key_bone(rig, "head", start + 5, rotation=(-14, 0, 0))
    for bone, (delay, overshoot) in FOLLOW.items():
        if delay:
            key_bone(rig, bone, start + delay, rotation=(0, 0, 0))
        pitch(rig, bone, start + settle - 4 + delay / 4, above.get(bone, 0) + overshoot)
    lean(rig, start + 5, amount=0)
    # The forelegs stand all but straight, so the chest and all behind it set off very softly.
    key_bone(rig, "chest", start + 8, rotation=(-1.2, 0, 0))
    key_bone(rig, "spine", start + 9, rotation=(0.12, 0, 0))
    lean(rig, start + 9, amount=0.04)
    lean(rig, start + settle - 2.5, amount=1.04, side=0.8)
    settled(rig, start + settle, **above)
