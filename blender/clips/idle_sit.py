"""A seated idle: her chest settles once and recovers, her head dipping after it."""

from _keys import begin, endpoints, finish, key_bone

NAME = "idle.sit"
LOOP = True
FRAMES = 120
# How far into the settle she is: a small lift first, the sink, a slow recovery.
SETTLE = ((20, -0.2), (44, 1.0), (108, 0.0))
# Degrees of pitch at a settle of 1, and the frames each bone trails the spine.
BONES = (("spine", 1.0, 0), ("chest", -0.6, 3), ("neck", -1.1, 6), ("head", -0.8, 9))


def build(rig, start):
    begin(rig, NAME, "sitting", start, FRAMES)
    endpoints(rig, start, FRAMES, all_ik=True)
    for bone, pitch, lag in BONES:
        for frame, settle in SETTLE:
            key_bone(rig, bone, start + frame + lag, rotation=(pitch * settle, 0, 0))
    return finish(rig, start)
