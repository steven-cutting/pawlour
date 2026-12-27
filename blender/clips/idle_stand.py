"""Standing: one slow shift of her weight onto her left hip, a long rest there, and back."""

import math

from _keys import begin, endpoints, finish, ik_on, key_bone, paw_target

NAME = "idle.stand"
LOOP = True
FRAMES = 120
# Eased moves (from frame, to frame, travel to her left), summed: the shift, a creep that
# overlaps both it and the way back so the rest between them is never a plateau, and the
# way back. After it she stands square for a beat before the loop turns over.
HIPS = ((0, 20, 0.085), (10, 96, 0.013), (88, 108, -0.098))
# Her shoulders go after her hips: later, and not as far.
SHOULDERS = ((4, 24, 0.045), (12, 100, 0.025), (92, 112, -0.07))
# Degrees her pelvis rolls for each unit her hips travel.
ROLL = 28
# Her hips' own drop for each unit they travel: it leaves her left hip where it was.
SINK = 0.125
# Her shoulders' drop for each squared unit they travel, and half of it for each squared
# unit they trail her hips: the slack her straight forelegs need to reach paws that are
# no longer under them.
SLACK = 0.7
# Degrees her chest tilts for each degree her trunk yaws.
TILT = 0.088
# Model units from her hips to her shoulders.
SPAN = 1.58


def eased(moves, frame):
    """Where the summed moves have brought her by a frame."""
    total = 0
    for first, last, travel in moves:
        phase = min(1, max(0, (frame - first) / (last - first)))
        total += travel * phase**3 * (10 - 15 * phase + 6 * phase**2)
    return total


def build(rig, start, *, ik_probe=False):
    begin(rig, NAME, "standing", start, FRAMES)
    endpoints(rig, start, FRAMES, all_ik=not ik_probe)
    if ik_probe:
        # P02's export proof is explicitly enabled, never part of the served clip.
        for frame in (start, start + FRAMES):
            ik_on(rig, "front", "L", frame)
            paw_target(rig, "front", "L", frame, (0, 0, 0))
        paw_target(rig, "front", "L", start + 12, (0, 0, 0.05))
        paw_target(rig, "front", "L", start + 24, (0, 0, 0))
        return finish(rig, start)
    # IK holds all four paws. Her pelvis carries her whole trunk, so it yaws to leave her
    # shoulders behind and pitches to hold them up while her hips sink.
    for frame in range(1, FRAMES):
        hips = eased(HIPS, frame)
        shoulders = eased(SHOULDERS, frame)
        roll = ROLL * hips
        sink = SINK * hips
        slack = SLACK * (shoulders**2 + (hips - shoulders) ** 2 / 2)
        pitch = math.degrees((sink - slack) / SPAN)
        yaw = math.degrees((shoulders - hips) / SPAN)
        key_bone(
            rig, "pelvis", start + frame, rotation=(pitch, roll, yaw), location=(-hips, 0, -sink)
        )
        # Her chest rolls back level, bar the tilt that keeps both forelegs in reach of
        # paws her yawed shoulders have left ahead on one side and behind on the other.
        key_bone(rig, "chest", start + frame, rotation=(0, -roll - TILT * yaw, 0))
    return finish(rig, start)
