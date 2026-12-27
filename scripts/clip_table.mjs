import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBounds } from '@gltf-transform/core';
import { MathUtils, Matrix4, Vector3 } from 'three';
import { assetIO } from './asset_io.mjs';

/**
 * What one clip script declares, by the literals' own names; frames are event
 * frames. The names, forms and defaults are the table in
 * docs/how-to/author-a-clip.md. scripts/clip_literals.py reads the same ones for
 * the Python tools, by the same regular expressions and with the same refusals,
 * and tests/assetPipeline.test.ts holds the two readers to one answer.
 * @typedef {object} Clip
 * @property {string} NAME
 * @property {boolean} LOOP
 * @property {number} FRAMES
 * @property {number} STRIDE
 * @property {number} TURN
 * @property {number} LOOP_FROM
 * @property {Record<string, number>} MARKS
 * @property {Record<string, [number, number][]>} AIR
 */

export const paws = ['front.L', 'front.R', 'hind.L', 'hind.R'];

const number = String.raw`\d+(?:\.\d+)?`;
// Python's `\s` under re.ASCII: JavaScript's own takes in every Unicode space.
const s = String.raw`[ \t\n\r\f\v]*`;
const pair = String.raw`\(${s}(${number})${s},${s}(${number})${s}\)`;
const spans = String.raw`\(${s}${pair}${s},(?:${s}${pair}${s},)*(?:${s}${pair})?${s}\)`;
const mark = String.raw`"([a-z]+(?:\.[a-z]+)*)"${s}:${s}(${number})`;
const flight = String.raw`"((?:front|hind)\.[LR])"${s}:${s}(${spans})`;
/** @param {string} entry */
const dict = (entry) => String.raw`\{${s}(?:${entry}${s}(?:,${s}${entry}${s})*,?${s})?\}`;
const grammar = {
  NAME: String.raw`"[a-z]+(?:\.[a-z]+)?"`,
  LOOP: 'True|False',
  FRAMES: String.raw`\d+`,
  STRIDE: number,
  TURN: `-?${number}`,
  LOOP_FROM: number,
  MARKS: dict(mark),
  AIR: dict(flight)
};

/**
 * One literal's text with its comments removed, or nothing when the script does
 * not declare it. A name that is declared, but not as the literal the table
 * asks for, is an error: no expression is ever evaluated, and none is ignored.
 * @param {string} source
 * @param {keyof typeof grammar} name
 */
function literal(source, name) {
  const declared = source.match(new RegExp(`^${name}\\b`, 'gm'))?.length ?? 0;
  if (declared === 0) return undefined;
  const text = new RegExp(`^${name}[ \\t]*=[ \\t]*(\\{[^}]*\\}|[^{#\\n]*?)[ \\t]*(?:#.*)?$`, 'm')
    .exec(source)?.[1]
    ?.replace(/#.*$/gm, '');
  if (declared > 1 || text === undefined || !new RegExp(`^(?:${grammar[name]})$`).test(text)) {
    throw new Error(`${name} must be assigned once, as a literal`);
  }
  return text;
}

/**
 * Read a clip script's literals from its text, without executing Python.
 * @param {string} source
 * @returns {Clip}
 */
export function readClip(source) {
  // JavaScript ends a line at these and Python does not, so neither reads past one.
  if (/[\u2028\u2029]/.test(source)) {
    throw new Error('clip script must not contain a Unicode line separator');
  }
  const text = {
    NAME: literal(source, 'NAME'),
    LOOP: literal(source, 'LOOP'),
    FRAMES: literal(source, 'FRAMES')
  };
  const missing = Object.entries(text).flatMap(([name, value]) => (value ? [] : [name]));
  if (missing.length > 0) throw new Error(`clip script must declare ${missing.join(', ')}`);
  /** @type {Clip} */
  const clip = {
    NAME: text.NAME?.slice(1, -1) ?? '',
    LOOP: text.LOOP === 'True',
    FRAMES: Number(text.FRAMES),
    STRIDE: Number(literal(source, 'STRIDE') ?? 0),
    TURN: Number(literal(source, 'TURN') ?? 0),
    LOOP_FROM: Number(literal(source, 'LOOP_FROM') ?? 0),
    MARKS: Object.fromEntries(
      Array.from((literal(source, 'MARKS') ?? '').matchAll(new RegExp(mark, 'g')), (entry) => [
        entry[1],
        Number(entry[2])
      ])
    ),
    AIR: Object.fromEntries(
      Array.from((literal(source, 'AIR') ?? '').matchAll(new RegExp(flight, 'g')), (entry) => [
        entry[1],
        Array.from((entry[2] ?? '').matchAll(new RegExp(pair, 'g')), (span) => [
          Number(span[1]),
          Number(span[2])
        ])
      ])
    )
  };
  const { NAME: name, FRAMES: frames } = clip;
  /** @param {string} message @returns {never} */
  const refuse = (message) => {
    throw new Error(`${name}: ${message}`);
  };
  if (frames < 2) refuse('FRAMES must be an integer of at least 2');
  if (clip.LOOP_FROM >= frames || (clip.LOOP_FROM !== 0 && !clip.LOOP)) {
    refuse('LOOP_FROM must be a frame of a looping clip');
  }
  if (Object.values(clip.MARKS).some((frame) => frame > frames)) {
    refuse(`MARKS must map lower-case names to frames 0..${frames}`);
  }
  for (const [paw, flights] of Object.entries(clip.AIR)) {
    let landed = 0;
    for (const [lift, land] of flights) {
      if (!(landed <= lift && lift < land && land <= frames)) {
        refuse(`AIR ${paw} needs ordered intervals with 0 <= lift < land <= ${frames}`);
      }
      landed = land;
    }
  }
  return clip;
}

/**
 * Every clip script in a directory, keyed by the clip's name.
 * @param {string} directory
 * @returns {Promise<Map<string, Clip>>}
 */
export async function readClips(directory = 'blender/clips') {
  const clips = new Map();
  for (const file of (await readdir(directory)).sort()) {
    if (!file.endsWith('.py') || file.startsWith('_')) continue;
    const clip = readClip(await readFile(join(directory, file), 'utf8'));
    if (file !== `${clip.NAME.replaceAll('.', '_')}.py`) {
      throw new Error(`${file} declares ${clip.NAME}; name the file after the clip`);
    }
    clips.set(clip.NAME, clip);
  }
  return clips;
}

/**
 * Whether the runtime carries the clip on through its seam: a loop that travels
 * or turns.
 * @param {Clip} clip
 */
const carried = (clip) => clip.LOOP && (clip.STRIDE !== 0 || clip.TURN !== 0);

/**
 * Event-frame spans in which a paw is planted: everything outside its AIR. The
 * runtime carries a STRIDE or TURN loop on through its seam, re-entering at
 * LOOP_FROM, so there a span that reaches the last frame runs on into the span
 * it re-enters, past FRAMES; `frameOf` maps such a frame back.
 * @param {Clip} clip
 * @param {string} paw
 */
export function plantedSpans(clip, paw) {
  /** @type {[number, number][]} */
  const planted = [];
  let landed = 0;
  for (const [lift, land] of clip.AIR[paw] ?? []) {
    if (lift > landed) planted.push([landed, lift]);
    landed = land;
  }
  if (landed < clip.FRAMES) planted.push([landed, clip.FRAMES]);
  const last = planted.at(-1);
  if (carried(clip) && last && planted.length > 1 && last[1] === clip.FRAMES) {
    const entry = planted.findIndex(
      ([first, end], index) =>
        index < planted.length - 1 && first <= clip.LOOP_FROM && clip.LOOP_FROM < end
    );
    const entered = planted[entry];
    if (entered) {
      last[1] = clip.FRAMES + entered[1] - clip.LOOP_FROM;
      if (entered[0] === clip.LOOP_FROM) planted.splice(entry, 1);
    }
  }
  return planted;
}

/**
 * `count + 1` frames evenly through a span: never outside it, the last exactly
 * its end. The division alone can leave the last sample a rounding error past
 * the end, which in a clip that plays once is past the clip.
 * @param {number} first
 * @param {number} last
 * @param {number} count
 */
export function spanFrames(first, last, count) {
  return Array.from({ length: count + 1 }, (_, sample) =>
    Math.min(first + ((last - first) * sample) / count, last)
  );
}

/**
 * The event frame that plays at a frame of a planted span. Only a loop the
 * runtime carries counts frames past its end, and re-enters at LOOP_FROM for
 * them; any other clip has no frame after its last.
 * @param {Clip} clip
 * @param {number} frame
 */
export function frameOf(clip, frame) {
  if (frame <= clip.FRAMES) return frame;
  return carried(clip) ? clip.LOOP_FROM + frame - clip.FRAMES : clip.FRAMES;
}

const up = new Vector3(0, 1, 0);

/**
 * Move a point of the clip, in glTF axes, to where the runtime has carried it by
 * a fraction of the clip: yawed TURN about the root's origin, anticlockwise seen
 * from above, and STRIDE forward, which is +Z. A planted sole stays put under it.
 * A clip that declares both is yawed first and then moved, so its travel is
 * along the heading it started the cycle on.
 * @param {Vector3} point
 * @param {Clip} clip
 * @param {number} fraction
 */
export function carry(point, clip, fraction) {
  point.applyAxisAngle(up, MathUtils.degToRad(clip.TURN) * fraction);
  point.z += clip.STRIDE * fraction;
  return point;
}

/**
 * Bind bounds include node transforms introduced by position quantization, and
 * exclude the non-skinned scene furniture/cameras rather than sampling an action.
 * @param {import('@gltf-transform/core').Document} document
 * @param {Map<string, Clip>} scripts what each clip's script declares
 */
export function makeClipTable(document, scripts = new Map()) {
  const root = document.getRoot();
  const meshes = root.listNodes().filter((node) => node.getSkin() && node.getMesh());
  if (meshes.length === 0) throw new Error('clip table needs skinned bind geometry');
  const bounds = meshes.map((node) => {
    const skin = node.getSkin();
    const mesh = node.getMesh();
    assert(skin && mesh);
    const inverseBind = skin.getInverseBindMatrices();
    if (!inverseBind) {
      const { min, max } = getBounds(node);
      return { minimum: min[1], maximum: max[1] };
    }
    // Quantization stores the dequantization transform in each inverse-bind
    // matrix for skins, not in the mesh node. The stationary root's world bind
    // matrix cancels its original inverse bind, recovering that transform.
    const joint = skin.listJoints()[0];
    if (!joint || joint.getName() !== 'root') {
      throw new Error('expected root first in the canonical skin');
    }
    const transform = new Matrix4()
      .fromArray(joint.getWorldMatrix())
      .multiply(new Matrix4().fromArray(inverseBind.getElement(0, [])));
    let minimum = Infinity;
    let maximum = -Infinity;
    const position = new Vector3();
    for (const primitive of mesh.listPrimitives()) {
      const accessor = primitive.getAttribute('POSITION');
      assert(accessor, 'skinned primitive needs positions');
      for (let index = 0; index < accessor.getCount(); index += 1) {
        position.fromArray(accessor.getElement(index, [])).applyMatrix4(transform);
        minimum = Math.min(minimum, position.y);
        maximum = Math.max(maximum, position.y);
      }
    }
    return { minimum, maximum };
  });
  const height =
    Math.max(...bounds.map(({ maximum }) => maximum)) -
    Math.min(...bounds.map(({ minimum }) => minimum));
  if (!Number.isFinite(height) || height <= 0) throw new Error('invalid bind height');
  const clips = root.listAnimations().map((animation) => {
    const name = animation.getName();
    if (!name) throw new Error('animation must have a name');
    const seconds = Math.max(
      ...animation.listSamplers().map((sampler) => {
        const input = sampler.getInput();
        if (!input || input.getCount() === 0) throw new Error(`${name}: empty animation sampler`);
        return input.getScalar(input.getCount() - 1);
      })
    );
    if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`${name}: invalid duration`);
    const clip = scripts.get(name);
    if (!clip) throw new Error(`${name}: no clip script declares it`);
    /** @param {number} frame */
    const at = (frame) => (frame / clip.FRAMES) * seconds;
    return {
      name,
      seconds,
      loop: clip.LOOP,
      stride: clip.STRIDE,
      turn: clip.TURN,
      loopFrom: at(clip.LOOP_FROM),
      marks: Object.fromEntries(
        Object.entries(clip.MARKS).map(([mark, frame]) => [mark, at(frame)])
      )
    };
  });
  clips.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return { clips, height };
}

async function main() {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || process.argv.length !== 4) {
    throw new Error('usage: clip_table.mjs input.glb output.json');
  }
  const io = await assetIO();
  const document = await io.read(input);
  const table = makeClipTable(document, await readClips());
  await writeFile(output, `${JSON.stringify(table, null, 2)}\n`);
  console.log(`clip-table: ${table.clips.length} clips; bind height ${table.height}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
