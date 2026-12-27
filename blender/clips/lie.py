"""Sitting to lying: her front paws walk out, her chest lands, and her head comes down last."""

from _keys import begin, finish, footprints, key_all, key_bone, plant_all, preset

NAME = "lie"
LOOP = False
FRAMES = 36
# Her front paws walk out left, right, left, right, one in the air at a time;
# each hind paw shuffles back with the front paw across from it, and all four
# are down before the chest lands at 24.
AIR = {
    "front.L": ((1.5, 5.5), (11.5, 18)),
    "hind.R": ((2, 5.5),),
    "front.R": ((6, 11.5), (19, 22.5)),
    "hind.L": ((6.5, 10.5),),
}
# Breakdowns between sitting and lying, as pitch in degrees. The chest waits
# for the first step, because lowering onto a leg still under her folds it
# into its sleeve; then it lowers faster and faster, lands at 24, sinks past
# the pose and recovers. The back straightens behind the pelvis, the neck and
# head hold the head up through the landing and nod it down in one slowing
# move, and the tail turns three frames behind the pelvis, swings past it and
# settles.
BREAKDOWNS = (
    # frame, pelvis, spine, chest, neck, head, tail.1
    (6, 37.2, 7.1, -4.75, -25.3, 0.2, 0.5),
    (8, 36, 6.9, -4.6, -24, 0.4, 1.3),
    (10, 34.2, 6.6, -4.45, -22.1, 0.7, 2.4),
    (12.5, 31.4, 6.2, -4.25, -19.55, 1, 3.2),
    (15.5, 27.5, 5.65, -3.85, -16.3, 1.2, 4.2),
    (18, 23.5, 5, -3.4, -12.7, 1.6, 5.4),
    (20, 17.8, 3.6, -2.4, -8.2, 2.4, 7.8),
    (22, 10.6, 2.2, -1.5, -2.1, 3.2, 10.2),
    (24.5, 0.8, 1.2, -0.4, 6.8, 4, 9),
    (26.5, -0.3, 0.9, 0, 3.3, 2.8, 3.6),
    (28.5, 0.15, 0.3, 0, -0.9, 0.4, -1.5),
    (30.5, 0.05, 0, 0, -1.8, -1.2, -2.5),
    (33.5, 0, 0, 0, -0.6, -0.4, -0.7),
)
BONES = ("pelvis", "spine", "chest", "neck", "head", "tail.1")


def build(rig, start):
    begin(rig, NAME, "sitting", start, FRAMES)
    key_all(rig, start)
    plant_all(rig, start)
    first_points = footprints()
    preset(rig, "lying")
    key_all(rig, start + FRAMES)
    plant_all(rig, start + FRAMES)
    last_points = footprints()
    # These six bones are unposed when she lies, so each pitch is the whole of it.
    for frame, *pitches in BREAKDOWNS:
        for bone, pitch in zip(BONES, pitches, strict=True):
            key_bone(rig, bone, start + frame, rotation=(pitch, 0, 0))
    return finish(rig, start, footsteps=(first_points, last_points, AIR))
