"""A turn on the spot to her right: she curls into it and steps round."""

import _turn

NAME = "turn.right"
LOOP = True
FRAMES = 20
# Degrees the runtime yaws her per cycle; negative is to her right.
TURN = -50
# The walk's footfalls exactly, so the runtime can blend the two in phase.
AIR = {
    "hind.L": ((13, 20),),
    "front.L": ((0, 5), (18, 20)),
    "hind.R": ((3, 10),),
    "front.R": ((8, 15),),
}


def build(rig, start):
    if _turn.flights(FRAMES) != AIR:
        raise ValueError(f"{NAME}: AIR disagrees with the walk's footfalls")
    return _turn.build(rig, start, NAME, FRAMES, TURN)
