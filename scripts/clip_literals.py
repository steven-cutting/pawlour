"""Read what a clip script declares, without running it.

The literals, their forms and their defaults are the table in
docs/how-to/author-a-clip.md. scripts/clip_table.mjs reads the same names for the
Node tools, by the same regular expressions and with the same refusals, and
tests/assetPipeline.test.ts holds the two readers to one answer by running this
file: it reads a JSON list of clip sources on standard input and prints what it
makes of each.
"""

import json
import re
import sys
from pathlib import Path

PAWS = ("front.L", "front.R", "hind.L", "hind.R")
# The planted-span samples scripts/contact_sheet.py takes, and so what is printed.
SAMPLES = 100

LINES = re.MULTILINE | re.ASCII
NUMBER = r"\d+(?:\.\d+)?"
PAIR = rf"\(\s*({NUMBER})\s*,\s*({NUMBER})\s*\)"
SPANS = rf"\(\s*{PAIR}\s*,(?:\s*{PAIR}\s*,)*(?:\s*{PAIR})?\s*\)"
MARK = rf'"([a-z]+(?:\.[a-z]+)*)"\s*:\s*({NUMBER})'
FLIGHT = rf'"((?:front|hind)\.[LR])"\s*:\s*({SPANS})'


def dictionary(entry):
    return rf"\{{\s*(?:{entry}\s*(?:,\s*{entry}\s*)*,?\s*)?\}}"


GRAMMAR = {
    "NAME": r'"[a-z]+(?:\.[a-z]+)?"',
    "LOOP": "True|False",
    "FRAMES": r"\d+",
    "STRIDE": NUMBER,
    "TURN": f"-?{NUMBER}",
    "LOOP_FROM": NUMBER,
    "MARKS": dictionary(MARK),
    "AIR": dictionary(FLIGHT),
}


def literal(source, name):
    """One literal's text with its comments removed, or None when it is not declared.

    A name that is declared, but not as the literal the table asks for, is an
    error: no expression is ever evaluated, and none is ignored.
    """
    declared = len(re.findall(rf"^{name}\b", source, LINES))
    if declared == 0:
        return None
    found = re.search(
        rf"^{name}[ \t]*=[ \t]*(\{{[^}}]*\}}|[^{{#\n]*?)[ \t]*(?:#.*)?$", source, LINES
    )
    text = re.sub(r"#.*$", "", found[1], flags=LINES) if found else None
    if declared > 1 or text is None or not re.fullmatch(GRAMMAR[name], text, re.ASCII):
        raise ValueError(f"{name} must be assigned once, as a literal")
    return text


def number(text):
    return float(text) if "." in text else int(text)


def read_clip(source):
    """The literals of one clip script, by their own names, defaults filled in."""
    # JavaScript ends a line at these and Python does not, so neither reads past one.
    if "\u2028" in source or "\u2029" in source:
        raise ValueError("clip script must not contain a Unicode line separator")
    text = {name: literal(source, name) for name in ("NAME", "LOOP", "FRAMES")}
    missing = [name for name, value in text.items() if not value]
    if missing:
        raise ValueError(f"clip script must declare {', '.join(missing)}")
    clip = {
        "NAME": text["NAME"][1:-1],
        "LOOP": text["LOOP"] == "True",
        "FRAMES": int(text["FRAMES"]),
        "STRIDE": number(literal(source, "STRIDE") or "0"),
        "TURN": number(literal(source, "TURN") or "0"),
        "LOOP_FROM": number(literal(source, "LOOP_FROM") or "0"),
        "MARKS": {
            entry[1]: number(entry[2])
            for entry in re.finditer(MARK, literal(source, "MARKS") or "", re.ASCII)
        },
        "AIR": {
            entry[1]: tuple(
                (number(span[1]), number(span[2]))
                for span in re.finditer(PAIR, entry[2], re.ASCII)
            )
            for entry in re.finditer(FLIGHT, literal(source, "AIR") or "", re.ASCII)
        },
    }
    name, frames = clip["NAME"], clip["FRAMES"]
    if frames < 2:
        raise ValueError(f"{name}: FRAMES must be an integer of at least 2")
    if clip["LOOP_FROM"] >= frames or (clip["LOOP_FROM"] != 0 and not clip["LOOP"]):
        raise ValueError(f"{name}: LOOP_FROM must be a frame of a looping clip")
    if any(frame > frames for frame in clip["MARKS"].values()):
        raise ValueError(f"{name}: MARKS must map lower-case names to frames 0..{frames}")
    for paw, flights in clip["AIR"].items():
        landed = 0
        for lift, land in flights:
            if not landed <= lift < land <= frames:
                raise ValueError(
                    f"{name}: AIR {paw} needs ordered intervals with 0 <= lift < land <= {frames}"
                )
            landed = land
    return clip


def read_clips(directory):
    """Every clip script in a directory, keyed by the clip's name."""
    clips = {}
    for path in sorted(Path(directory).glob("*.py")):
        if path.stem.startswith("_"):
            continue
        clip = read_clip(path.read_text(encoding="utf-8"))
        if path.stem != clip["NAME"].replace(".", "_"):
            raise ValueError(f"{path.name} declares {clip['NAME']}; name the file after the clip")
        clips[clip["NAME"]] = clip
    return clips


def carried(clip):
    """Whether the runtime carries the clip on through its seam: a loop that travels or turns."""
    return clip["LOOP"] and (clip["STRIDE"] != 0 or clip["TURN"] != 0)


def planted_spans(clip, paw):
    """Event-frame spans in which a paw is planted: everything outside its AIR.

    The runtime carries a STRIDE or TURN loop on through its seam, re-entering at
    LOOP_FROM, so there a span that reaches the last frame runs on into the span
    it re-enters, past FRAMES. `frame_of` maps such a frame back.
    """
    frames, loop_from = clip["FRAMES"], clip["LOOP_FROM"]
    spans = []
    landed = 0
    for lift, land in clip["AIR"].get(paw, ()):
        if lift > landed:
            spans.append([landed, lift])
        landed = land
    if landed < frames:
        spans.append([landed, frames])
    if carried(clip) and len(spans) > 1 and spans[-1][1] == frames:
        for span in spans[:-1]:
            if span[0] <= loop_from < span[1]:
                spans[-1][1] = frames + span[1] - loop_from
                if span[0] == loop_from:
                    spans.remove(span)
                break
    return spans


def span_frames(first, last, count):
    """count + 1 frames evenly through a span: never outside it, the last exactly its end.

    The division alone can leave the last sample a rounding error past the end,
    which in a clip that plays once is past the clip.
    """
    return [min(first + (last - first) * sample / count, last) for sample in range(count + 1)]


def frame_of(clip, frame):
    """The event frame that plays at a frame of a planted span.

    Only a loop the runtime carries counts frames past its end, and re-enters at
    LOOP_FROM for them; any other clip has no frame after its last.
    """
    frames = clip["FRAMES"]
    if frame <= frames:
        return frame
    return clip["LOOP_FROM"] + frame - frames if carried(clip) else frames


def answer(source):
    """What this reader makes of one source, or the refusal it raises."""
    try:
        clip = read_clip(source)
    except ValueError as error:
        return {"error": str(error)}
    planted = {paw: planted_spans(clip, paw) for paw in PAWS}
    sampled = {
        paw: [span_frames(*span, SAMPLES) for span in spans] for paw, spans in planted.items()
    }
    played = {
        paw: [[frame_of(clip, frame) for frame in frames] for frames in spans]
        for paw, spans in sampled.items()
    }
    # Half a frame past the end, which only a loop the runtime carries can play.
    past = frame_of(clip, clip["FRAMES"] + 0.5)
    return {"clip": clip, "planted": planted, "sampled": sampled, "played": played, "past": past}


if __name__ == "__main__":
    json.dump([answer(source) for source in json.load(sys.stdin)], sys.stdout)
