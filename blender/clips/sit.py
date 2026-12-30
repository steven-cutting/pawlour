"""Standing to sitting: her rump lifts, she gathers her paws, and her rump lands and settles."""

from _keys import begin, finish, footprints, key_all, key_bone, plant_all, preset

NAME = "sit"
LOOP = False
FRAMES = 30
# Two diagonal pairs gather under her while she lowers; all four are down
# well before the rump lands at 23.
AIR = {
    "front.L": ((3, 9),),
    "hind.R": ((5, 11),),
    "front.R": ((11, 16),),
    "hind.L": ((12, 18),),
}
# Breakdowns between standing and sitting: the root's height, then pitch in
# degrees. The rump lifts and the head rises as she rocks back; the head stays
# up while the rump falls faster and faster, lands at 23, sinks past the pose
# and recovers. The spine and chest round two frames behind the pelvis, the
# neck lets the head nod last, and the tail turns three frames behind the
# pelvis, swings past it and settles.
BREAKDOWNS = (
    # frame, root, pelvis, spine, chest, neck, tail.1
    (3, 0, -2.45, 0, 0, 5.2, 2),
    (5, -0.008, -1.82, 0, 0, 4.6, 1),
    (8, -0.055, 1, 0, 0, 2, -2),
    (12, -0.17, 5.7, 0.5, -0.5, -1.4, -4),
    (16, -0.347, 13.1, 1.5, -1, -7.2, -6.5),
    (20, -0.608, 24.3, 3, -2, -15.3, -10),
    (22, -0.785, 31.7, 4, -2.7, -21.6, -12),
    (23, -0.88, 35.5, 4.5, -3, -25, -12.5),
    (25, -0.94, 38.8, 6, -4, -28.8, -9),
    (27, -0.895, 38.4, 8, -5.2, -26.8, -1.5),
    (28.5, -0.876, 38, 7.5, -5, -26.5, 1.5),
)
BONES = ("pelvis", "spine", "chest", "neck", "tail.1")


def build(rig, start):
    begin(rig, NAME, "standing", start, FRAMES)
    key_all(rig, start)
    plant_all(rig, start)
    first_points = footprints()
    # She rocks back and lifts her rump before she folds. Her front legs stand
    # straight, so they swing about their paws: the shoulders follow that arc a
    # little down and the elbows hardly bend. The pelvis carries the shift, as
    # the root may only rise and fall, and gives it back before the rump lands,
    # so the rump does not slide on the floor.
    key_bone(rig, "pelvis", start + 3, location=(0, -0.0421, 0.0621))
    key_bone(rig, "pelvis", start + 10, location=(0, -0.055, 0))
    key_bone(rig, "pelvis", start + 22, location=(0, 0, 0))
    for frame, height, *pitches in BREAKDOWNS:
        key_bone(rig, "root", start + frame, location=(0, height, 0))
        for bone, pitch in zip(BONES, pitches, strict=True):
            key_bone(rig, bone, start + frame, rotation=(pitch, 0, 0))
    preset(rig, "sitting")
    key_all(rig, start + FRAMES)
    plant_all(rig, start + FRAMES)
    return finish(rig, start, footsteps=(first_points, footprints(), AIR))
