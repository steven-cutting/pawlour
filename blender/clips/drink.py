"""Leaning into the water bowl and lapping in two bursts, with a swallow after each."""

from _bowl import lead_in, lean, pitch, settled
from _keys import begin, endpoints, finish

NAME = "drink"
LOOP = True
FRAMES = 116
LOOP_FROM = 20
# Body frames of each lap's lowest point and how deep it goes, a burst to a line.
LAPS = (
    ((8, 1.0), (17, 0.97), (27, 1.05)),
    ((48, 1.0), (57, 1.05), (65.5, 0.97), (75, 1.05)),
)
# The head lifts off the water after a burst and tips up once to swallow: lift, tip, settled.
SWALLOWS = ((33, 37.5, 42), (81, 86, 96))


def build(rig, start):
    begin(rig, NAME, "standing", start, FRAMES)
    endpoints(rig, start, FRAMES, all_ik=True)
    lead_in(rig, start, LOOP_FROM)
    body = start + LOOP_FROM
    lean(rig, (body + start + FRAMES) / 2, side=-1)
    settled(rig, start + FRAMES)
    for burst, (lift, tip, settle) in zip(LAPS, SWALLOWS, strict=True):
        for index, (low, depth) in enumerate(burst):
            # The neck dips and the head trails it by a frame; between laps she half rises.
            pitch(rig, "neck", body + low, -2.85 * depth)
            pitch(rig, "head", body + low + 1, -5.3 * depth)
            if index + 1 < len(burst):
                high = (low + burst[index + 1][0]) / 2
                pitch(rig, "neck", body + high, -0.8)
                pitch(rig, "head", body + high + 1, -1.3)
        # She presses a little lower while she laps and eases up to swallow.
        pitch(rig, "chest", body + burst[0][0], -0.7)
        pitch(rig, "chest", body + burst[-1][0], -0.7)
        pitch(rig, "chest", body + lift + 2)
        for frame in (lift, settle):
            pitch(rig, "neck", body + frame)
            pitch(rig, "head", body + frame)
        pitch(rig, "head", body + tip, 3)
    return finish(rig, start)
