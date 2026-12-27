"""Leaning into the food bowl: a bite, a burst of chewing, a glance up, another bite."""

from _bowl import lead_in, lean, pitch, settled, swing
from _keys import begin, endpoints, finish

NAME = "eat"
LOOP = True
FRAMES = 128
LOOP_FROM = 20
# She chews with her head a little higher than the reach leaves it.
CHEWING = {"neck": 1, "head": 1.5, "chest": 0}
# Body frames at which the nose reaches the kibble; she comes up from each to chew.
BITES = (10, 70.5)
# Each burst of chewing: the body frame of every nod down and how many degrees it is.
CHEWS = (
    ((22.5, 2.5), (27.5, 3.0), (32, 2.2), (37, 2.8)),
    ((84, 2.8), (88.5, 2.3), (93.5, 2.8), (98.5, 2.2), (103.5, 1.8)),
)
# The glance up between the bursts: the head sets off, is up, starts back.
GLANCE = (46, 52, 61)


def build(rig, start):
    begin(rig, NAME, "standing", start, FRAMES)
    endpoints(rig, start, FRAMES, all_ik=True)
    lead_in(rig, start, LOOP_FROM, **CHEWING)
    body = start + LOOP_FROM
    length = FRAMES - LOOP_FROM
    settled(rig, start + FRAMES, **CHEWING)

    def key(bone, frame, offset=0.0):
        pitch(rig, bone, body + frame, CHEWING[bone] + offset)

    def push(frame, amount=1.0):
        lean(rig, body + frame, amount, swing(frame / length))

    push(length / 2)
    # A bite: her weight rocks forward and the chest sinks as the neck takes the nose straight
    # down, the head scoops into the kibble; then all of her comes back up to chewing height.
    for index, bite in enumerate(BITES):
        if index == 0:
            key("neck", 1)
            key("head", 2)
            key("chest", 3)
        push(bite - 8)
        push(bite + 1, 1.2)
        push(bite + 12)
        key("neck", bite, -4.7)
        key("neck", bite + 2.5, -4.7)
        key("neck", bite + 9)
        key("head", bite + 1)
        key("head", bite + 3, -1)
        key("head", bite + 10, 0.8)
        key("chest", bite + 2, -1.7)
        key("chest", bite + 11)

    # Chewing nods the head; the neck gives a little under each, a frame behind.
    for burst in CHEWS:
        for down, degrees in burst:
            key("head", down, -degrees)
            key("head", down + 2.5)
            key("neck", down + 1, -0.2 * degrees)
            key("neck", down + 3.5)

    # The glance: a dip to gather, then the head leads the neck up, drifts while it is up,
    # and leads it back down into the next bite.
    lift, up, back = GLANCE
    key("head", lift - 1.5, -1.5)
    key("head", up, 9.5)
    key("head", (up + back) / 2, 8)
    key("head", back, 8.5)
    key("neck", lift + 1.5)
    key("neck", up + 1.5, 12.5)
    key("neck", back + 1, 12)
    key("chest", lift + 3)
    key("chest", up + 3, 1.2)
    key("chest", back + 1, 1)
    return finish(rig, start)
