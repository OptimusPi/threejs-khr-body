import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { BuiltBodyRig, VrmHumanoidBoneName } from '../types/bodySchema';
import { DEFAULT_WEARABLE_TAG, ParsedWearableAsset } from './wearableImporter';
import { disposeObjectTree } from './materials';

export const JEWELRY_SIDES_MIN = 6;
export const JEWELRY_SIDES_MAX = 24;
export const JEWELRY_SIDES_DEFAULT = 12;

export type JewelryKind = 'barbell' | 'ring' | 'ear-stud';

const LABELS: Record<JewelryKind, string> = {
  barbell: 'Barbell',
  ring: 'Ring',
  'ear-stud': 'Stud',
};

export function clampJewelrySides(sides: number): number {
  return THREE.MathUtils.clamp(Math.round(sides), JEWELRY_SIDES_MIN, JEWELRY_SIDES_MAX);
}

function metalMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: '#d4b46a',
    metalness: 1,
    roughness: 0.28,
  });
}

/** Closed N-gon barbell along +Y, centered on the origin. `sides` is the gon count, 6 = SD, 24 = HD. */
export function buildBarbellGeometry(sides: number): THREE.BufferGeometry {
  const n = clampJewelrySides(sides);
  const bar = new THREE.CylinderGeometry(0.0016, 0.0016, 0.016, n, 1);
  const ball = new THREE.SphereGeometry(0.0042, n, Math.max(4, Math.round(n * 0.6)));
  const top = ball.clone();
  top.translate(0, 0.008 + 0.0014, 0);
  const bot = ball.clone();
  bot.translate(0, -(0.008 + 0.0014), 0);
  const merged = mergeGeometries([bar, top, bot]);
  ball.dispose();
  return merged;
}

/** Captive ring in the XY plane. The gon count is the torus radial segments. */
export function buildRingGeometry(sides: number): THREE.BufferGeometry {
  const n = clampJewelrySides(sides);
  return new THREE.TorusGeometry(0.008, 0.0015, Math.max(4, Math.round(n * 0.45)), n);
}

export function buildStudGeometry(sides: number): THREE.BufferGeometry {
  const n = clampJewelrySides(sides);
  const post = new THREE.CylinderGeometry(0.0011, 0.0011, 0.008, n, 1);
  const gem = new THREE.SphereGeometry(0.0032, n, Math.max(4, Math.round(n * 0.5)));
  gem.translate(0, 0.005, 0);
  const back = new THREE.SphereGeometry(0.002, Math.max(5, Math.round(n * 0.4)), 4);
  back.translate(0, -0.0045, 0);
  const merged = mergeGeometries([post, gem, back]);
  return merged;
}

function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let count = 0;
  for (const g of flat) count += g.getAttribute('position').count;
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let cursor = 0;
  const p = new THREE.Vector3();
  const nn = new THREE.Vector3();
  for (const g of flat) {
    const gp = g.getAttribute('position');
    const gn = g.getAttribute('normal');
    const gu = g.getAttribute('uv');
    for (let i = 0; i < gp.count; i++) {
      p.fromBufferAttribute(gp, i);
      pos.set([p.x, p.y, p.z], cursor * 3);
      if (gn) nn.fromBufferAttribute(gn, i);
      else nn.set(0, 1, 0);
      nrm.set([nn.x, nn.y, nn.z], cursor * 3);
      if (gu) uv.set([gu.getX(i), gu.getY(i)], cursor * 2);
      cursor++;
    }
    g.dispose();
  }
  for (const g of parts) {
    if (!flat.includes(g)) g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function placePiece(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  at: THREE.Vector3,
  normal: THREE.Vector3
): void {
  const n = normal.clone();
  if (n.lengthSq() < 1e-8) n.set(0, 0, 1);
  n.normalize();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  mesh.position.copy(at);
  mesh.castShadow = true;
  parent.add(mesh);
}

const _toRoot = new THREE.Matrix4();
const _nMat = new THREE.Matrix3();
const _rootNormal = new THREE.Matrix3();
const _bonePoint = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();

/**
 * The scene `<Bvh>` raycasts bind-pose triangles. A posed body is somewhere else on screen.
 * SkinnedMesh.raycast reads the posed vertices.
 */
export function raycastBodySurface(
  rig: BuiltBodyRig,
  camera: THREE.Camera,
  dom: HTMLElement,
  event: { clientX: number; clientY: number }
): THREE.Intersection | null {
  const rect = dom.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  _ndc.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  _raycaster.setFromCamera(_ndc, camera);
  const hits: THREE.Intersection[] = [];
  THREE.SkinnedMesh.prototype.raycast.call(rig.skinnedMesh, _raycaster, hits);
  if (hits.length === 0) return null;
  hits.sort((a, b) => a.distance - b.distance);
  return hits[0];
}

/** World hit → rig-root space. Face normal is the skinned mesh's local face normal. */
export function hitToRigRoot(
  rig: BuiltBodyRig,
  pointWorld: THREE.Vector3,
  faceNormalLocal: THREE.Vector3
): { point: THREE.Vector3; normal: THREE.Vector3 } {
  rig.root.updateMatrixWorld(true);
  _toRoot.copy(rig.root.matrixWorld).invert();
  const point = pointWorld.clone().applyMatrix4(_toRoot);
  _nMat.getNormalMatrix(rig.skinnedMesh.matrixWorld);
  _rootNormal.getNormalMatrix(_toRoot);
  const normal = faceNormalLocal.clone().applyMatrix3(_nMat).applyMatrix3(_rootNormal);
  if (normal.lengthSq() < 1e-8) normal.set(0, 0, 1);
  else normal.normalize();
  return { point, normal };
}

function nearestHumanoidBone(rig: BuiltBodyRig, pointRoot: THREE.Vector3): VrmHumanoidBoneName {
  rig.root.updateMatrixWorld(true);
  _toRoot.copy(rig.root.matrixWorld).invert();
  let best: VrmHumanoidBoneName = 'chest';
  let bestD = Infinity;
  for (const name of Object.keys(rig.bones) as VrmHumanoidBoneName[]) {
    const bone = rig.bones[name];
    if (!bone) continue;
    _bonePoint.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(_toRoot);
    const d = _bonePoint.distanceToSquared(pointRoot);
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best;
}

/** One piece in rig-root space. `weight-transfer` copies nearby body skin weights. */
export function createPiercingAt(
  rig: BuiltBodyRig,
  kind: JewelryKind,
  sides: number,
  pointRoot: THREE.Vector3,
  normalRoot: THREE.Vector3
): ParsedWearableAsset {
  const n = clampJewelrySides(sides);
  const root = new THREE.Group();
  root.name = LABELS[kind];
  const geo =
    kind === 'barbell' ? buildBarbellGeometry(n) : kind === 'ring' ? buildRingGeometry(n) : buildStudGeometry(n);
  placePiece(root, geo, metalMaterial(), pointRoot, normalRoot);
  root.userData.jewelry = { kind, sides: n };

  const id = `wearable_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    name: `${LABELS[kind]} ${n}-gon`,
    fileName: `piercing-${id}.procedural`,
    scene: root,
    tag: {
      ...DEFAULT_WEARABLE_TAG,
      bindingMode: 'weight-transfer',
      targetBone: nearestHumanoidBone(rig, pointRoot),
      offset: [0, 0, 0],
      clearanceMm: 1,
      khrPhysics: { kind: 'none', massKg: 0.01 },
    },
    dispose: () => disposeObjectTree(root),
  };
}

/** World-space triangles of every procedural jewelry mesh. Null when nothing is pierced. */
export function buildJewelryCollider(
  assets: readonly { scene: THREE.Object3D }[]
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const p = new THREE.Vector3();
  for (const asset of assets) {
    if (!asset.scene.userData.jewelry) continue;
    asset.scene.updateMatrixWorld(true);
    asset.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      const attr = src.getAttribute('position');
      for (let i = 0; i < attr.count; i++) {
        p.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld);
        positions.push(p.x, p.y, p.z);
      }
      if (src !== mesh.geometry) src.dispose();
    });
  }
  if (positions.length < 9) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

const _p = new THREE.Vector3();
const _hit = new THREE.Vector3();
const _n = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();

/**
 * One BVH query per cloth vertex against the jewelry triangles.
 * If the vertex is inside the metal or closer than `clearanceM` along the hit face normal, it is moved out.
 * Vertices farther than the query radius are left alone.
 */
export function pushGarmentOffJewelryBvh(
  garmentGeo: THREE.BufferGeometry,
  jewelryGeo: THREE.BufferGeometry,
  clearanceM = 0.0015
): number {
  const pos = garmentGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
  const metal = jewelryGeo.getAttribute('position');
  if (!pos || !metal || metal.count < 3) return 0;

  const bvh = new MeshBVH(jewelryGeo);
  const hitTarget = { point: _hit, distance: 0, faceIndex: 0 };
  let pushed = 0;
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i);
    const hit = bvh.closestPointToPoint(_p, hitTarget, 0, 0.03);
    if (!hit) continue;
    const f = hit.faceIndex * 3;
    _a.fromBufferAttribute(metal, f);
    _b.fromBufferAttribute(metal, f + 1);
    _c.fromBufferAttribute(metal, f + 2);
    _n.crossVectors(_e1.subVectors(_b, _a), _e2.subVectors(_c, _a));
    if (_n.lengthSq() < 1e-12) continue;
    _n.normalize();
    const signed = _e1.subVectors(_p, _hit).dot(_n);
    if (signed >= clearanceM) continue;
    _p.copy(_hit).addScaledVector(_n, clearanceM);
    pos.setXYZ(i, _p.x, _p.y, _p.z);
    pushed++;
  }
  if (pushed > 0) {
    pos.needsUpdate = true;
    garmentGeo.computeVertexNormals();
  }
  return pushed;
}
