import { Document, type Node } from '@gltf-transform/core';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Matrix4, Vector3 } from 'three';
import { assetIO } from '../scripts/asset_io.mjs';
import {
  carry,
  frameOf,
  makeClipTable,
  paws,
  plantedSpans,
  readClip,
  readClips,
  spanFrames
} from '../scripts/clip_table.mjs';
import { joinSkinned } from '../scripts/join_assets.mjs';
import { compressCabin, dedupCabin } from '../scripts/optimize_cabin.mjs';

function fixture() {
  const document = new Document();
  const buffer = document.createBuffer();
  const scene = document.createScene();
  const joint = document.createNode('root');
  const skin = document.createSkin().addJoint(joint);
  scene.addChild(joint);
  const material = document.createMaterial('coat');
  function part(name: string) {
    const position = document
      .createAccessor()
      .setType('VEC3')
      .setBuffer(buffer)
      .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 3, 0]));
    const joints = document
      .createAccessor()
      .setType('VEC4')
      .setBuffer(buffer)
      .setArray(new Uint16Array(12));
    const weights = document
      .createAccessor()
      .setType('VEC4')
      .setBuffer(buffer)
      .setArray(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]));
    const primitive = document
      .createPrimitive()
      .setMaterial(material)
      .setAttribute('POSITION', position)
      .setAttribute('JOINTS_0', joints)
      .setAttribute('WEIGHTS_0', weights);
    const mesh = document.createMesh(name).addPrimitive(primitive);
    const node = document.createNode(name).setMesh(mesh).setSkin(skin);
    scene.addChild(node);
    return { node, mesh, primitive };
  }
  function animate(name: string, seconds: number) {
    const input = document
      .createAccessor()
      .setBuffer(buffer)
      .setArray(new Float32Array([0, seconds]));
    const output = document
      .createAccessor()
      .setType('VEC3')
      .setBuffer(buffer)
      .setArray(new Float32Array([0, 0, 0, 0, 1, 0]));
    const sampler = document.createAnimationSampler().setInput(input).setOutput(output);
    const channel = document
      .createAnimationChannel()
      .setSampler(sampler)
      .setTargetNode(joint)
      .setTargetPath('translation');
    document.createAnimation(name).addSampler(sampler).addChannel(channel);
  }
  return { document, buffer, skin, part, animate };
}

describe('asset pipeline contracts', () => {
  it('preserves cabin mesh origins, materials and world geometry through compression', async () => {
    const document = new Document();
    const buffer = document.createBuffer();
    const scene = document.createScene();
    const parent = document
      .createNode('item.window')
      .setTranslation([2.5, 1.3, -0.4])
      .setRotation([0, Math.SQRT1_2, 0, Math.SQRT1_2]);
    scene.addChild(parent);
    for (const surface of ['glass', 'plank', 'log']) {
      const material = document.createMaterial(`cabin.${surface}`);
      if (surface === 'glass') material.setAlphaMode('BLEND').setBaseColorFactor([1, 1, 1, 0.35]);
      const position = document
        .createAccessor()
        .setType('VEC3')
        .setBuffer(buffer)
        .setArray(new Float32Array([0, 0, 0, 0, 2, 0, 0, 0, 3]));
      const color = document
        .createAccessor()
        .setType('VEC3')
        .setBuffer(buffer)
        .setArray(new Float32Array([1, 0.5, 0.25, 1, 0.5, 0.25, 1, 0.5, 0.25]));
      const primitive = document
        .createPrimitive()
        .setMaterial(material)
        .setAttribute('POSITION', position)
        .setAttribute('COLOR_0', color);
      const mesh = document.createMesh(`${surface}.mesh`).addPrimitive(primitive);
      const node = document
        .createNode(surface === 'glass' ? 'glass.window' : `window.${surface}`)
        .setTranslation([0, 0, -0.01])
        .setExtras({ depth: 1.5 })
        .setMesh(mesh);
      parent.addChild(node);
    }
    function worldPositions(node: Node) {
      const matrix = new Matrix4().fromArray(node.getWorldMatrix());
      return (node.getMesh()?.listPrimitives() ?? [])
        .flatMap((primitive) => {
          const accessor = primitive.getAttribute('POSITION');
          if (!accessor) throw new Error('Fixture is missing positions');
          return Array.from({ length: accessor.getCount() }, (_, index) =>
            new Vector3()
              .fromArray(accessor.getElement(index, []))
              .applyMatrix4(matrix)
              .toArray()
              .map((value) => value.toFixed(6))
              .join(',')
          );
        })
        .sort();
    }
    const origins = new Map(
      document
        .getRoot()
        .listNodes()
        .map((node) => [node.getName(), node.getWorldMatrix()])
    );
    const geometry = new Map(
      document
        .getRoot()
        .listNodes()
        .map((node) => [node.getName(), worldPositions(node)])
    );
    await dedupCabin(document);
    await compressCabin(document);
    const io = await assetIO();
    const result = await io.readBinary(await io.writeBinary(document));
    expect(
      result
        .getRoot()
        .listMaterials()
        .map((material) => material.getName())
        .sort()
    ).toEqual(['cabin.glass', 'cabin.log', 'cabin.plank']);
    expect(result.getRoot().listNodes()).toHaveLength(origins.size);
    for (const node of result.getRoot().listNodes()) {
      const origin = origins.get(node.getName());
      expect(origin).toBeDefined();
      node.getWorldMatrix().forEach((value, index) => {
        expect(value).toBeCloseTo(origin?.[index] ?? NaN, 10);
      });
      expect(worldPositions(node)).toEqual(geometry.get(node.getName()));
    }
    const glass = result
      .getRoot()
      .listNodes()
      .find((node) => node.getName() === 'glass.window');
    expect(glass?.getParentNode()?.getName()).toBe('item.window');
    expect(glass?.getExtras()).toEqual({ depth: 1.5 });
    expect(glass?.getMesh()?.listPrimitives()[0]?.getMaterial()?.getName()).toBe('cabin.glass');
    expect(
      result
        .getRoot()
        .listExtensionsRequired()
        .map((extension) => extension.extensionName)
    ).toContain('EXT_meshopt_compression');
  });

  it('refuses invalid targets and missing raw inputs before running tools', () => {
    const directory = mkdtempSync(join(tmpdir(), 'pawlour-assets-'));
    const script = resolve('scripts/build_assets.sh');
    try {
      for (const args of [[], ['unknown'], ['biscuit', 'cabin'], ['cabin']]) {
        const result = spawnSync('sh', [script, ...args], { cwd: directory, encoding: 'utf8' });
        expect(result.status).toBe(2);
        expect(result.stderr).toMatch(/usage:|unknown asset:|missing blender\/out\/cabin-raw.glb/);
      }
    } finally {
      rmSync(directory, { recursive: true });
    }
  });

  const header = 'NAME = "trot"\nLOOP = True\nFRAMES = 40\n';

  it('reads a clip script as literals without executing Python or matching comments', () => {
    expect(readClip(`# STRIDE = 9\n${header}STRIDE = 0.45 # model units\n`)).toEqual({
      NAME: 'trot',
      LOOP: true,
      FRAMES: 40,
      STRIDE: 0.45,
      TURN: 0,
      LOOP_FROM: 0,
      MARKS: {},
      AIR: {}
    });
    expect(readClip(`${header}OTHER_STRIDE = 8\n    STRIDE = 3\n`).STRIDE).toBe(0);
    expect(() => readClip(`${header}STRIDE = danger()\n`)).toThrow('STRIDE must be assigned once');
    expect(() => readClip(`${header}STRIDE = 2 * 3\n`)).toThrow('STRIDE must be assigned once');
    expect(() => readClip(`${header}STRIDE = 1\nSTRIDE = 2\n`)).toThrow(
      'STRIDE must be assigned once'
    );
    expect(() => readClip(`${header}STRIDE: float = 1.0\n`)).toThrow('STRIDE must be assigned');
    expect(() => readClip('NAME = "trot"\nFRAMES = 40\n')).toThrow('must declare LOOP');
    expect(() => readClip('NAME = "Bad Name"\nLOOP = True\nFRAMES = 40\n')).toThrow(
      'NAME must be assigned once, as a literal'
    );
    expect(() => readClip('NAME = "trot"\nLOOP = True\nFRAMES = 40.5\n')).toThrow('FRAMES must');
  });

  it('reads a turn in either direction, alone or in a clip that also travels', () => {
    expect(readClip(`${header}TURN = 90\n`).TURN).toBe(90);
    expect(readClip(`${header}TURN = -22.5  # to her right\n`).TURN).toBe(-22.5);
    expect(() => readClip(`${header}TURN = math.pi\n`)).toThrow('TURN must be assigned once');
    expect(readClip(`${header}TURN = 90\nSTRIDE = 1.0\n`)).toMatchObject({ STRIDE: 1, TURN: 90 });
  });

  it('reads where a loop re-enters, and refuses one outside a looping clip', () => {
    expect(readClip(`${header}LOOP_FROM = 12.5\n`).LOOP_FROM).toBe(12.5);
    expect(() => readClip(`${header}LOOP_FROM = 40\n`)).toThrow('trot: LOOP_FROM must be');
    expect(() => readClip(`${header}LOOP_FROM = FRAMES - 10\n`)).toThrow('LOOP_FROM must be');
    expect(() => readClip('NAME = "hop"\nLOOP = False\nFRAMES = 40\nLOOP_FROM = 5\n')).toThrow(
      'hop: LOOP_FROM must be a frame of a looping clip'
    );
  });

  it('reads named marks from a dict on one line or several', () => {
    expect(readClip(`${header}MARKS = {"takeoff": 10, "landing": 22.5}\n`).MARKS).toEqual({
      takeoff: 10,
      landing: 22.5
    });
    const lines = `${header}MARKS = {\n    "takeoff": 10,  # the push\n    "landing": 22,\n}\n`;
    expect(readClip(lines).MARKS).toEqual({ takeoff: 10, landing: 22 });
    expect(readClip(`${header}MARKS = {}\n`).MARKS).toEqual({});
    expect(() => readClip(`${header}MARKS = {"takeoff": FRAMES / 2}\n`)).toThrow('MARKS must be');
    expect(() => readClip(`${header}MARKS = dict(takeoff=10)\n`)).toThrow('MARKS must be');
    expect(() => readClip(`${header}MARKS = {"landing": 41}\n`)).toThrow('trot: MARKS must map');
  });

  it('reads each paw’s flights from a dict on one line or several', () => {
    const line = '{"front.L": ((8, 22),), "hind.R": ((10, 24), (30, 33.5))}';
    const air = {
      'front.L': [[8, 22]],
      'hind.R': [
        [10, 24],
        [30, 33.5]
      ]
    };
    expect(readClip(`${header}AIR = ${line}\n`).AIR).toEqual(air);
    const lines = `${header}AIR = {\n    "front.L": ((8, 22),),  # the reach\n    "hind.R": (\n        (10, 24),\n        (30, 33.5),\n    ),\n}\n`;
    expect(readClip(lines).AIR).toEqual(air);
    for (const refused of [
      '{"front.L": ((8, 22))}', // a pair, not a tuple of pairs
      '{"front.L": ((8, lift()),)}',
      '{"middle.L": ((8, 22),)}',
      '{("front", "L"): ((8, 22),)}',
      'flights()'
    ]) {
      expect(() => readClip(`${header}AIR = ${refused}\n`)).toThrow('AIR must be assigned once');
    }
    for (const refused of ['((22, 8),)', '((8, 41),)', '((8, 22), (20, 30))']) {
      expect(() => readClip(`${header}AIR = {"front.L": ${refused}}\n`)).toThrow(
        'trot: AIR front.L needs ordered intervals with 0 <= lift < land <= 40'
      );
    }
  });

  it('reads every clip script on disk, each named after its file', async () => {
    const scripts = await readClips();
    expect(scripts.size).toBeGreaterThanOrEqual(10);
    expect(scripts.get('walk')?.STRIDE).toBeGreaterThan(0);
    expect(Object.keys(scripts.get('walk')?.AIR ?? {}).sort()).toEqual([
      'front.L',
      'front.R',
      'hind.L',
      'hind.R'
    ]);
    expect(scripts.get('idle.sit')).toMatchObject({ LOOP: true, STRIDE: 0, AIR: {} });
    expect(scripts.get('pet')?.LOOP).toBe(false);
    expect(scripts.has('_keys')).toBe(false);
  });

  it('finds where each paw is planted, through the seam of a loop the runtime carries', () => {
    const walk = readClip(
      `${header}STRIDE = 1.0\nAIR = {"front.L": ((0, 10), (36, 40)), "hind.R": ((6, 20),)}\n`
    );
    expect(plantedSpans(walk, 'front.L')).toEqual([[10, 36]]);
    expect(plantedSpans(walk, 'hind.R')).toEqual([[20, 46]]);
    expect(plantedSpans(walk, 'hind.L')).toEqual([[0, 40]]);
    expect(frameOf(walk, 40)).toBe(40);
    expect(frameOf(walk, 46)).toBe(6);
    // A loop with an intro re-enters at LOOP_FROM, not at its first frame.
    const turn = readClip(`${header}TURN = 45\nLOOP_FROM = 10\nAIR = {"hind.R": ((16, 30),)}\n`);
    expect(plantedSpans(turn, 'hind.R')).toEqual([
      [0, 16],
      [30, 46]
    ]);
    expect(frameOf(turn, 46)).toBe(16);
    // Nothing carries a clip that stays put, or one that plays once.
    const stay = readClip(`${header}AIR = {"hind.R": ((6, 20),)}\n`);
    expect(plantedSpans(stay, 'hind.R')).toEqual([
      [0, 6],
      [20, 40]
    ]);
  });

  it('samples a planted span without leaving it, so a clip that plays once ends on its last frame', () => {
    // Dividing these spans evenly leaves the last sample one rounding error past 30.
    expect(12.22 + ((30 - 12.22) * 60) / 60).toBeGreaterThan(30);
    expect(8.12 + ((30 - 8.12) * 100) / 100).toBeGreaterThan(30);
    for (const [landing, count] of [
      [12.22, 60],
      [8.12, 100]
    ] as const) {
      const hop = readClip(
        `NAME = "hop"\nLOOP = False\nFRAMES = 30\nAIR = {"front.L": ((4.5, ${String(landing)}),)}\n`
      );
      expect(plantedSpans(hop, 'front.L')).toEqual([
        [0, 4.5],
        [landing, 30]
      ]);
      const frames = spanFrames(landing, 30, count);
      expect(frames).toHaveLength(count + 1);
      expect(frames[0]).toBe(landing);
      expect(frames.at(-1)).toBe(30);
      expect(Math.max(...frames.map((frame) => frameOf(hop, frame)))).toBe(30);
    }
    // Only a loop the runtime carries has a frame after its last; nothing else wraps.
    const hop = readClip('NAME = "hop"\nLOOP = False\nFRAMES = 30\nSTRIDE = 1.0\n');
    expect(frameOf(hop, 30.000000000000007)).toBe(30);
    expect(frameOf(readClip(header), 40.000000000000007)).toBe(40);
    expect(frameOf(readClip(`${header}STRIDE = 1.0\nLOOP_FROM = 10\n`), 46)).toBe(16);
  });

  it('reads every clip script exactly as the Python reader does', () => {
    const answer = (source: string) => {
      try {
        const clip = readClip(source);
        const planted = Object.fromEntries(paws.map((paw) => [paw, plantedSpans(clip, paw)]));
        const sampled = Object.fromEntries(
          Object.entries(planted).map(([paw, spans]) => [
            paw,
            spans.map(([first, last]) => spanFrames(first, last, 100))
          ])
        );
        const played = Object.fromEntries(
          Object.entries(sampled).map(([paw, spans]) => [
            paw,
            spans.map((frames) => frames.map((frame) => frameOf(clip, frame)))
          ])
        );
        // Half a frame past the end, which only a loop the runtime carries can play.
        const past = frameOf(clip, clip.FRAMES + 0.5);
        return { clip, planted, sampled, played, past };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    };
    const scripts = readdirSync('blender/clips')
      .filter((file) => file.endsWith('.py') && !file.startsWith('_'))
      .map((file) => readFileSync(join('blender/clips', file), 'utf8'));
    const once = 'NAME = "hop"\nLOOP = False\nFRAMES = 30\n';
    const accepted = [
      header,
      `# STRIDE = 9\n${header}STRIDE = 0.45 # model units\n`,
      `${header}OTHER_STRIDE = 8\n    STRIDE = 3\n`,
      `${header}TURN = -22.5  # to her right\n`,
      `${header}TURN = 90\nSTRIDE = 1.0\n`,
      `${header}LOOP_FROM = 12.5\n`,
      `${header}MARKS = {}\nAIR = {}\n`,
      `${header}MARKS = {\n    "takeoff": 10,  # the push\n    "paw.down": 22.5,\n}\n`,
      `${header}STRIDE = 1.0\nAIR = {"front.L": ((0, 10), (36, 40)), "hind.R": ((6, 20),)}\n`,
      `${header}TURN = 45\nLOOP_FROM = 10\nAIR = {\n    "hind.R": (\n        (16, 30),\n    ),\n}\n`,
      `${header}AIR = {"hind.R": ((6, 20),)}\n`,
      `${once}AIR = {"front.L": ((4.5, 12.22),), "front.R": ((4.5, 8.12),)}\n`,
      // A name is declared only where it starts a line, so this declares nothing.
      `${header}X, STRIDE = 1, 2\n`
    ];
    const refused = [
      'NAME = "trot"\nFRAMES = 40\n',
      'NAME = "Bad Name"\nLOOP = True\nFRAMES = 40\n',
      'NAME = "trot"\nLOOP = True\nFRAMES = 40.5\n',
      'NAME = "trot"\nLOOP = True\nFRAMES = 1\n',
      `${header}STRIDE = danger()\n`,
      `${header}STRIDE = 1\nSTRIDE = 2\n`,
      `${header}STRIDE: float = 1.0\n`,
      // Python itself would evaluate each of these; the table's forms are narrower.
      `${header}STRIDE = .5\n`,
      `${header}STRIDE = 1e0\n`,
      `${header}STRIDE = +1\n`,
      `${header}STRIDE = 1_0\n`,
      `${header}STRIDE, TURN = 1, 0\n`,
      `${header}STRIDE = TURN = 0\n`,
      `${header}TURN = (30)\n`,
      `${header}TURN = +30\n`,
      `${header}TURN = - 30\n`,
      `"""Notes.\n\nTURN is not used here.\n"""\n${header}`,
      `${header}LOOP_FROM = 40\n`,
      `${once}LOOP_FROM = 5\n`,
      `${header}MARKS = {'takeoff': 10}\n`,
      `${header}MARKS = {"takeoff": FRAMES / 2}\n`,
      `${header}MARKS = {"landing": 41}\n`,
      `${header}MARKS = {\n    "takeoff": 10,  # the } push\n}\n`,
      `${header}AIR = {"front.L": ()}\n`,
      `${header}AIR = {"front.L": ((8, 22))}\n`,
      `${header}AIR = {"middle.L": ((8, 22),)}\n`,
      `${header}AIR = {"front.L": ((8, 22), (20, 30))}\n`,
      `${header}AIR = {"front.L": ((8, 41),)}\n`,
      // Spaces and line ends only one of the two languages would take as such.
      `${header}MARKS = {"takeoff":\u00a010}\n`,
      `${header}# a note\u2028STRIDE = 2\n`
    ];
    const sources = [...scripts, ...accepted, ...refused];
    const python = spawnSync('uv', ['run', '--frozen', 'python', 'scripts/clip_literals.py'], {
      input: JSON.stringify(sources),
      encoding: 'utf8'
    });
    expect(python.status, python.stderr).toBe(0);
    const answers = sources.map(answer);
    expect(JSON.parse(python.stdout)).toEqual(answers);
    // The comparison means something only if each list is what it says it is.
    expect(scripts.length).toBeGreaterThanOrEqual(10);
    expect([...scripts, ...accepted].map(answer).filter((made) => 'error' in made)).toEqual([]);
    expect(refused.map(answer).filter((made) => !('error' in made))).toEqual([]);
  }, 30_000);

  it('carries a sole forward along +Z and anticlockwise from above for a positive turn', () => {
    const stride = readClip(`${header}STRIDE = 2.0\n`);
    expect(carry(new Vector3(0.3, 0, 1), stride, 0.25).toArray()).toEqual([0.3, 0, 1.5]);
    // The runtime yaws her +TURN, so a sole planted in the world is one the clip
    // swings the other way; and her nose, on +Z, swings to her left, which is +X.
    const turn = readClip(`${header}TURN = 90\n`);
    const planted = new Vector3(0.3, 0, 1);
    for (const fraction of [0, 0.25, 0.5, 1]) {
      const inClip = planted
        .clone()
        .applyAxisAngle(new Vector3(0, 1, 0), (-Math.PI / 2) * fraction);
      expect(carry(inClip, turn, fraction).distanceTo(planted)).toBeLessThan(1e-12);
    }
    expect(carry(new Vector3(0, 0, 1), turn, 1).distanceTo(new Vector3(1, 0, 0))).toBeLessThan(
      1e-12
    );
    const right = readClip(`${header}TURN = -90\n`);
    expect(carry(new Vector3(0, 0, 1), right, 1).distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(
      1e-12
    );
    // A clip that does both is yawed about the root's origin, then moved forward.
    const both = readClip(`${header}TURN = 90\nSTRIDE = 2.0\n`);
    const carried = carry(new Vector3(0, 0, 1), both, 0.5);
    expect(carried.distanceTo(new Vector3(Math.SQRT1_2, 0, Math.SQRT1_2 + 1))).toBeLessThan(1e-12);
  });

  it('measures transformed bind geometry and records each clip as its script declares it', () => {
    const { document, part, animate } = fixture();
    part('coat').node.setScale([2, 2, 2]);
    animate('walk', 1);
    animate('pet', 2);
    animate('idle.stand', 4);
    const scripts = new Map(
      [
        'NAME = "walk"\nLOOP = True\nFRAMES = 30\nSTRIDE = 0.45\n',
        'NAME = "pet"\nLOOP = False\nFRAMES = 60\nMARKS = {"lean": 15, "settle": 60}\n',
        'NAME = "idle.stand"\nLOOP = True\nFRAMES = 120\nTURN = -30\nLOOP_FROM = 30\n'
      ].map((source) => [readClip(source).NAME, readClip(source)])
    );
    expect(makeClipTable(document, scripts)).toEqual({
      height: 6,
      clips: [
        {
          name: 'idle.stand',
          seconds: 4,
          loop: true,
          stride: 0,
          turn: -30,
          loopFrom: 1,
          marks: {}
        },
        {
          name: 'pet',
          seconds: 2,
          loop: false,
          stride: 0,
          turn: 0,
          loopFrom: 0,
          marks: { lean: 0.5, settle: 2 }
        },
        { name: 'walk', seconds: 1, loop: true, stride: 0.45, turn: 0, loopFrom: 0, marks: {} }
      ]
    });
    animate('nosuch', 1);
    expect(() => makeClipTable(document, scripts)).toThrow('nosuch: no clip script declares it');
  });

  it('joins same-skin geometry while preserving weights and separate sweater targets', async () => {
    const { document, part } = fixture();
    const first = part('first');
    part('second');
    const sweater = part('sweater');
    const target = document
      .createPrimitiveTarget()
      .setAttribute('POSITION', sweater.primitive.getAttribute('POSITION'));
    sweater.primitive.addTarget(target);
    sweater.mesh.setExtras({ targetNames: ['Belly'] });
    const height = makeClipTable(document).height;
    expect(await joinSkinned(document)).toBe(1);
    expect(document.getRoot().listMeshes()).toHaveLength(2);
    const joined = first.mesh.listPrimitives()[0];
    expect(joined?.getAttribute('POSITION')?.getCount()).toBe(6);
    expect(Array.from(joined?.getAttribute('WEIGHTS_0')?.getArray() ?? [])).toEqual([
      1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0
    ]);
    expect(sweater.primitive.listTargets()).toHaveLength(1);
    expect(sweater.mesh.getExtras()).toEqual({ targetNames: ['Belly'] });
    expect(makeClipTable(document).height).toBe(height);
  });

  it('recovers bind height when quantization lives in inverse-bind matrices', () => {
    const { document, part, skin, buffer } = fixture();
    part('coat');
    skin.setInverseBindMatrices(
      document
        .createAccessor()
        .setType('MAT4')
        .setBuffer(buffer)
        .setArray(new Float32Array([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 1, 1, 1, 1]))
    );
    expect(makeClipTable(document).height).toBe(6);
  });

  it('keeps a different bind transform and an animated mesh separate', async () => {
    const { document, part, buffer } = fixture();
    part('first');
    part('offset').node.setTranslation([0, 0, 1]);
    const animated = part('animated');
    const input = document
      .createAccessor()
      .setBuffer(buffer)
      .setArray(new Float32Array([0, 1]));
    const output = document
      .createAccessor()
      .setType('VEC3')
      .setBuffer(buffer)
      .setArray(new Float32Array(6));
    const sampler = document.createAnimationSampler().setInput(input).setOutput(output);
    const channel = document
      .createAnimationChannel()
      .setSampler(sampler)
      .setTargetNode(animated.node)
      .setTargetPath('translation');
    document.createAnimation('test').addSampler(sampler).addChannel(channel);
    expect(await joinSkinned(document)).toBe(0);
    expect(document.getRoot().listMeshes()).toHaveLength(3);
  });
});
