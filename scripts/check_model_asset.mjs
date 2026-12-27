import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { AnimationMixer, DataTexture, Matrix4, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import sharp from 'sharp';
import { assetIO } from './asset_io.mjs';
import {
  carry,
  frameOf,
  makeClipTable,
  paws as pawNames,
  plantedSpans,
  readClips,
  spanFrames
} from './clip_table.mjs';

const input = process.argv[2] ?? 'src/lib/assets/biscuit.glb';
const io = await assetIO();
const document = await io.read(input);
const root = document.getRoot();
const rig = JSON.parse(await readFile('blender/model/rig.json', 'utf8'));
const expectedJoints = rig.bones.map((bone) => bone.name);
assert.equal(expectedJoints.length, 33);
assert.equal(root.listSkins().length, 1);
assert.deepEqual(
  root
    .listSkins()[0]
    .listJoints()
    .map((node) => node.getName()),
  expectedJoints
);

const sceneNodes = new Set();
for (const scene of root.listScenes()) scene.traverse((node) => sceneNodes.add(node));
const sweaterNames = ['Shoulder.L', 'Shoulder.R', 'Hip.L', 'Hip.R', 'Belly'];
let morphPrimitives = 0;
let primitives = 0;
for (const node of sceneNodes) {
  for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
    primitives += 1;
    assert(node.getSkin(), `${node.getName()}: lost skin`);
    assert(primitive.getAttribute('JOINTS_0'), `${node.getName()}: missing joints`);
    assert(primitive.getAttribute('WEIGHTS_0'), `${node.getName()}: missing weights`);
    if (primitive.listTargets().length) {
      morphPrimitives += 1;
      assert.equal(primitive.listTargets().length, 5);
      assert.deepEqual(node.getMesh().getExtras().targetNames, sweaterNames);
    }
  }
}
assert(morphPrimitives > 0, 'sweater morph targets disappeared');
const names = root.listAnimations().map((animation) => animation.getName());
assert(names.includes('idle.stand'));
assert.equal(new Set(names).size, names.length);
// The clips, and everything expected of each, are what the scripts declare.
const scripts = await readClips();
const expectedClips = [...scripts.keys()].sort();
if (names.length !== 1) assert.deepEqual([...names].sort(), expectedClips);
/** @param {string} name */
const declared = (name) => {
  const clip = scripts.get(name);
  assert(clip, `${name}: no clip script declares it`);
  return clip;
};
/**
 * A sampler's value at a time: the key on it, or between the two around it. A rotation
 * and its negative are the same turn, so between two keys of a rotation the nearer of
 * the two is taken, as a player takes it.
 * @param {import('@gltf-transform/core').AnimationSampler} sampler
 * @param {number} width
 * @param {number} seconds
 * @param {boolean} [turning]
 */
function valueAt(sampler, width, seconds, turning = false) {
  const times = sampler.getInput().getArray();
  const values = sampler.getOutput().getArray();
  if (times.length < 2) return Array.from(values.slice(0, width));
  const next = Math.max(
    1,
    times.findIndex((time) => time >= seconds)
  );
  const span = times[next] - times[next - 1];
  let weight = span > 0 ? (seconds - times[next - 1]) / span : 0;
  if (sampler.getInterpolation() === 'STEP') weight = Math.floor(weight);
  let dot = 0;
  for (let index = 0; index < width; index += 1)
    dot += values[(next - 1) * width + index] * values[next * width + index];
  const sign = turning && dot < 0 ? -1 : 1;
  return Array.from(
    { length: width },
    (_, index) =>
      values[(next - 1) * width + index] * (1 - weight) +
      sign * values[next * width + index] * weight
  );
}
const additiveBones = new Set(['neck', 'head', 'tail.1', 'ear.1.L', 'ear.1.R']);
for (const animation of root.listAnimations()) {
  const clip = declared(animation.getName());
  assert(animation.listChannels().length > 0);
  // A loop re-enters at LOOP_FROM, so that is the frame its last must equal.
  const entry =
    (clip.LOOP_FROM / clip.FRAMES) *
    Math.max(...animation.listSamplers().map((sampler) => sampler.getInput().getMax([])[0]));
  assert(
    animation.listChannels().some(
      (channel) =>
        channel.getTargetPath() === 'weights' &&
        channel
          .getTargetNode()
          ?.getMesh()
          ?.listPrimitives()
          .some((primitive) => primitive.listTargets().length === 5)
    ),
    `${animation.getName()}: sweater weights channel disappeared`
  );
  for (const channel of animation.listChannels()) {
    assert(
      sceneNodes.has(channel.getTargetNode()),
      `${animation.getName()}: detached animation target`
    );
    const output = channel.getSampler().getOutput();
    const width = channel.getTargetPath() === 'weights' ? 5 : output.getElementSize();
    const values = output.getArray();
    const first = Array.from(values.slice(0, width));
    const last = Array.from(values.slice(-width));
    if (channel.getTargetNode().getName() === 'root' && channel.getTargetPath() === 'translation') {
      assert(
        Array.from(values).every(
          (value, index) => index % width === 1 || Math.abs(value - first[index % width]) < 0.0001
        ),
        `${animation.getName()}: root moves outside its vertical axis`
      );
    }
    if (clip.LOOP) {
      const turning = channel.getTargetPath() === 'rotation';
      const entered = valueAt(channel.getSampler(), width, entry, turning);
      assert(
        [1, ...(turning ? [-1] : [])].some((sign) =>
          entered.every((value, index) => Math.abs(value - sign * last[index]) < 0.0001)
        ),
        `${animation.getName()}: ${channel.getTargetNode().getName()} ${channel.getTargetPath()} loop seam`
      );
    }
    if (
      animation.getName() === 'pet' &&
      channel.getTargetPath() !== 'weights' &&
      !additiveBones.has(channel.getTargetNode().getName())
    ) {
      assert(
        Array.from(values).every((value, index) => Math.abs(value - first[index % width]) < 0.0001),
        `pet: non-additive bone ${channel.getTargetNode().getName()} moves`
      );
    }
  }
}
if (names.includes('walk')) {
  assert(declared('walk').STRIDE > 0, 'walk needs a positive authored stride');
}
const table = makeClipTable(document, scripts);
for (const clip of table.clips) {
  // FRAMES samples at 30 fps.
  assert(
    Math.abs(clip.seconds - (declared(clip.name).FRAMES - 1) / 30) <= 1 / 30 + 0.000001,
    `${clip.name}: duration ${clip.seconds} differs by more than one frame`
  );
}
assert(Math.abs(table.height - 3.113) < 0.01, `bind height ${table.height} differs from 3.113`);
const served = resolve(input) === resolve('src/lib/assets/biscuit.glb');
if (served) {
  assert.deepEqual(
    JSON.parse(await readFile('src/lib/assets/biscuit.clips.json', 'utf8')),
    table,
    'served clip table differs from the model or the clip scripts'
  );
  assert((await stat(input)).size <= 6291456, 'model byte budget exceeded');
  assert(primitives * 2 <= 60, `model needs ${primitives * 2} draw calls including outlines`);
  const extensions = root.listExtensionsUsed().map((extension) => extension.extensionName);
  assert(extensions.includes('EXT_meshopt_compression'));
  assert(extensions.includes('EXT_texture_webp'));
  for (const material of root.listMaterials()) {
    assert.equal(material.getNormalTexture(), null);
    const occlusion = material.getOcclusionTexture();
    if (occlusion) assert(occlusion.getSize().every((dimension) => dimension <= 512));
  }
  for (const texture of root.listTextures()) {
    assert(texture.getSize().every((dimension) => dimension <= 1024));
  }
}

// Exercise the real three.js GLTFLoader and AnimationMixer in Node. Texture IO is
// injected with a loader plugin backed by sharp; no browser globals are stubbed.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register((parser) => ({
  name: 'EXT_texture_webp',
  async loadTexture(index) {
    const definition = parser.json.textures[index];
    const source = definition.extensions?.EXT_texture_webp?.source ?? definition.source;
    const image = parser.json.images[source];
    assert.equal(typeof image.bufferView, 'number', 'expected an embedded image');
    const bytes = await parser.getDependency('bufferView', image.bufferView);
    const { data, info } = await sharp(Buffer.from(bytes))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const texture = new DataTexture(new Uint8Array(data), info.width, info.height);
    texture.flipY = false;
    texture.needsUpdate = true;
    return texture;
  }
}));
const bytes = await readFile(input);
const gltf = await loader.parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  ''
);
assert.deepEqual(gltf.animations.map((animation) => animation.name).sort(), names.sort());
let skinned = 0;
let threeMorphs = 0;
/** @type {import('three').Skeleton | undefined} */
let pawSkeleton;
gltf.scene.traverse((node) => {
  if (!node.isSkinnedMesh) return;
  pawSkeleton ??= node.skeleton;
  skinned += 1;
  assert.equal(node.skeleton.bones.length, 33);
  assert(node.geometry.getAttribute('skinIndex'));
  assert(node.geometry.getAttribute('skinWeight'));
  if (node.morphTargetInfluences?.length) {
    threeMorphs += 1;
    assert.equal(node.morphTargetInfluences.length, 5);
    assert.deepEqual(Object.keys(node.morphTargetDictionary), sweaterNames);
  }
});
assert(skinned > 0 && threeMorphs > 0);
const mixer = new AnimationMixer(gltf.scene);
const bones = [];
const morphMeshes = [];
gltf.scene.traverse((node) => {
  if (node.isBone) bones.push(node);
  if (node.morphTargetInfluences?.length) morphMeshes.push(node);
});
const snapshotBones = () =>
  bones.flatMap((bone) => [...bone.position.toArray(), ...bone.quaternion.toArray()]);
for (const clip of gltf.animations) {
  // A clip that holds one pose, as sleep does, cannot move her from it: it has to pose
  // her out of the rest pose. The exporter lets only a clip keyed that way be exported so.
  const held = clip.tracks.every((track) => track.times.length <= 2);
  const rest = snapshotBones();
  const action = mixer.clipAction(clip).play();
  mixer.setTime(0);
  const initial = snapshotBones();
  let moved = held && initial.some((value, index) => Math.abs(value - rest[index]) > 0.0001);
  let maximumCorrective = 0;
  for (const progress of [0, 0.25, 0.5, 0.75]) {
    mixer.setTime(clip.duration * progress);
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((node) => assert(node.matrixWorld.elements.every(Number.isFinite)));
    moved ||= snapshotBones().some((value, index) => Math.abs(value - initial[index]) > 0.0001);
    maximumCorrective = Math.max(
      maximumCorrective,
      ...morphMeshes.flatMap((node) => node.morphTargetInfluences)
    );
  }
  assert(moved, `${clip.name}: mixer did not move any bones`);
  if (['idle.sit', 'lie', 'sit', 'sleep'].includes(clip.name)) {
    assert(maximumCorrective > 0.001, `${clip.name}: mixer did not apply sweater correctives`);
  }
  action.stop();
}
assert(pawSkeleton, 'missing skeleton for foot-contact verification');
const paws = pawNames.map((paw) => {
  const name = paw.replace('.', '.paw.');
  const index = expectedJoints.indexOf(name);
  const source = rig.bones[index];
  const inverseBind = new Matrix4().fromArray(source.inverseBind);
  return {
    paw,
    name,
    bone: pawSkeleton.bones[index],
    // Native Blender rest-space sole markers, converted into paw-local space.
    // The exported bone matrix supplies the Blender-to-glTF axis conversion.
    markers: [
      [0, 0.05],
      [0, -0.25],
      [0.13, -0.1],
      [-0.13, -0.1]
    ].map(([x, y]) =>
      new Vector3(source.head[0] + x, source.head[1] + y, 0).applyMatrix4(inverseBind)
    )
  };
});
// Outside its AIR a paw is planted: on the floor, level, and still in the world
// the runtime makes by carrying her STRIDE forward and TURN round as the clip plays.
let maximumSoleDrift = 0;
const contactFindings = [];
for (const clip of gltf.animations) {
  const script = declared(clip.name);
  const action = mixer.clipAction(clip).play();
  for (const paw of paws) {
    for (const [first, last] of plantedSpans(script, paw.paw)) {
      const low = paw.markers.map(() => new Vector3(Infinity, Infinity, Infinity));
      const high = paw.markers.map(() => new Vector3(-Infinity, -Infinity, -Infinity));
      let groundError = 0;
      let minimumNormalY = 1;
      const samples = Math.max(60, Math.ceil(clip.duration * 60));
      for (const frame of spanFrames(first, last, samples)) {
        // A clip's endpoint must not wrap to its first pose. Stay just inside
        // the last instant while retaining the mixer's normal loop mode.
        const progress = Math.min(frameOf(script, frame) / script.FRAMES, 1 - 1e-9);
        mixer.setTime(progress * clip.duration);
        gltf.scene.updateMatrixWorld(true);
        const points = paw.markers.map((marker, index) => {
          const point = carry(
            marker.clone().applyMatrix4(paw.bone.matrixWorld),
            script,
            frame / script.FRAMES
          );
          groundError = Math.max(groundError, Math.abs(point.y));
          low[index].min(point);
          high[index].max(point);
          return point;
        });
        const normal = points[2]
          .clone()
          .sub(points[3])
          .cross(points[0].clone().sub(points[1]))
          .normalize();
        minimumNormalY = Math.min(minimumNormalY, normal.y);
      }
      const drift = Math.max(...high.flatMap((point, index) => point.sub(low[index]).toArray()));
      // Under 0.6 mm at game scale, allowing baked sampling and compression
      // while rejecting the previous 0.07–0.13-unit sole motion.
      if (drift >= 0.003 || groundError >= 0.003 || minimumNormalY < Math.cos(Math.PI / 180)) {
        contactFindings.push(
          `${clip.name}: ${paw.name} sole drift ${drift}, ground error ${groundError}, tilt ${(Math.acos(minimumNormalY) * 180) / Math.PI} degrees`
        );
      }
      maximumSoleDrift = Math.max(maximumSoleDrift, drift);
    }
    // Include airborne intervals: a lifted paw may move, but its return must
    // not interpolate through the floor between the planted spans above.
    let minimumSoleY = Infinity;
    const samples = Math.max(100, Math.ceil(clip.duration * 60));
    for (let sample = 0; sample <= samples; sample += 1) {
      mixer.setTime(Math.min(sample / samples, 1 - 1e-9) * clip.duration);
      gltf.scene.updateMatrixWorld(true);
      minimumSoleY = Math.min(
        minimumSoleY,
        ...paw.markers.map((marker) => marker.clone().applyMatrix4(paw.bone.matrixWorld).y)
      );
    }
    if (minimumSoleY < -0.003) {
      contactFindings.push(
        `${clip.name}: ${paw.name} sole penetrates the floor at ${minimumSoleY}`
      );
    }
  }
  action.stop();
}
console.log(`check-model-asset: maximum planted-sole drift ${maximumSoleDrift} model units`);
assert.deepEqual(contactFindings, [], 'exported planted-paw contact changed');
mixer.uncacheRoot(gltf.scene);
gltf.scene.traverse((node) => {
  node.geometry?.dispose();
  for (const material of node.material ? [node.material].flat() : []) {
    for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
    material.dispose();
  }
});
console.log(
  `check-model-asset: ${skinned} skinned primitives, 33 ordered joints, five morphs, ${names.length} clips; three.js load and playback passed`
);
