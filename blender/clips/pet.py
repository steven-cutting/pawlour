"""An additive press up into the hand; every untouched deform channel is constant."""

from _keys import begin, endpoints, finish, key_bone

NAME = "pet"
LOOP = False
FRAMES = 60
# How far into the touch she is at each frame: past 1 on the way in, then leaning.
PRESS = ((7, 1.15), (12, 0.92), (34, 1.1), (56, 0.0))
# Degrees at a press of 1, in each bone's own axes, and how many frames it trails the neck.
# Her tail curls over to her left and is already as high as pitching its root can carry
# it, so the root turns about its own length: that stands the curl up, and does so over
# her sitting and lying poses as well.
BONES = (
    ("neck", (8.8, 0, 0), 0),
    ("head", (6.8, -3.5, 4.4), 1),
    ("tail.1", (0, -26, 0), 2),
)


def build(rig, start):
    begin(rig, NAME, "standing", start, FRAMES)
    endpoints(rig, start, FRAMES)
    # Nothing that carries a leg moves, so the press never reaches a planted paw
    # of the standing or sitting clip this is layered over.
    for bone, peak, lag in BONES:
        for frame, press in PRESS:
            rotation = tuple(angle * press for angle in peak)
            key_bone(rig, bone, start + frame + lag, rotation=rotation)
    # Her ears go back first and come forward last.
    for side, lag in (("L", 0), ("R", 1)):
        for frame, angle in ((4, 20), (10, 17), (42, 18)):
            key_bone(rig, f"ear.1.{side}", start + frame + lag, rotation=(angle, 0, 0))
    return finish(rig, start)
