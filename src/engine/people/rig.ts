import * as THREE from 'three';
import type { ComputedBodyMetrics } from '../anthropometrics';
import { buildCanonicalVrmSkeleton } from '../vrmSkeleton';
import type { BodySocketId, VrmHumanoidBoneName } from '../../types/bodySchema';

interface BoneSegment {
  index: number;
  side: -1 | 0 | 1;
  a: THREE.Vector3;
  b: THREE.Vector3;
}

function distanceToSegmentSquared(point: THREE.Vector3, segment: BoneSegment): number {
  const ab = new THREE.Vector3().subVectors(segment.b, segment.a);
  const lengthSquared = ab.lengthSq();
  const t = lengthSquared < 1e-10
    ? 0
    : THREE.MathUtils.clamp(new THREE.Vector3().subVectors(point, segment.a).dot(ab) / lengthSquared, 0, 1);
  const closest = segment.a.clone().addScaledVector(ab, t);
  return closest.distanceToSquared(point);
}

export function createRiggedProxy(
  root: THREE.Group,
  geometry: THREE.BufferGeometry,
  metrics: ComputedBodyMetrics,
): { mesh: THREE.SkinnedMesh; skeleton: THREE.Skeleton } {
  const { bones, orderedBones, boneIndexMap } = buildCanonicalVrmSkeleton(root, metrics, 1, 0);
  root.updateMatrixWorld(true);

  const segments: BoneSegment[] = [];
  const addSegment = (
    from: VrmHumanoidBoneName,
    to: VrmHumanoidBoneName | undefined,
    side: -1 | 0 | 1,
    end?: THREE.Vector3,
  ) => {
    const fromBone = bones[from];
    const toBone = to ? bones[to] : undefined;
    if (!fromBone || (!toBone && !end)) return;
    segments.push({
      index: boneIndexMap.get(fromBone)!,
      side,
      a: fromBone.getWorldPosition(new THREE.Vector3()),
      b: toBone ? toBone.getWorldPosition(new THREE.Vector3()) : end!,
    });
  };

  addSegment('hips', 'spine', 0);
  addSegment('spine', 'chest', 0);
  addSegment('chest', 'upperChest', 0);
  addSegment('upperChest', 'neck', 0);
  addSegment('neck', 'head', 0);
  addSegment('head', undefined, 0, new THREE.Vector3(0, metrics.heightM, 0));

  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    addSegment(`${side}Shoulder`, `${side}UpperArm`, sign);
    addSegment(`${side}UpperArm`, `${side}LowerArm`, sign);
    addSegment(`${side}LowerArm`, `${side}Hand`, sign);
    const hand = bones[`${side}Hand`]!;
    const handEnd = hand.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(sign * metrics.handLen, 0, 0));
    addSegment(`${side}Hand`, undefined, sign, handEnd);
    addSegment(`${side}ThumbMetacarpal`, `${side}ThumbDistal`, sign);
    addSegment(`${side}UpperLeg`, `${side}LowerLeg`, sign);
    addSegment(`${side}LowerLeg`, `${side}Foot`, sign);
    addSegment(`${side}Foot`, `${side}Toes`, sign);
  }

  const positions = geometry.getAttribute('position');
  const skinIndices = new Uint16Array(positions.count * 4);
  const skinWeights = new Float32Array(positions.count * 4);
  const point = new THREE.Vector3();
  const sideGuard = metrics.heightM * 0.008;

  for (let vertex = 0; vertex < positions.count; vertex++) {
    point.fromBufferAttribute(positions, vertex);
    let first = segments[0];
    let second = segments[0];
    let firstDistance = Infinity;
    let secondDistance = Infinity;

    for (const segment of segments) {
      if (segment.side === 1 && point.x < -sideGuard) continue;
      if (segment.side === -1 && point.x > sideGuard) continue;
      const distance = distanceToSegmentSquared(point, segment);
      if (distance < firstDistance) {
        secondDistance = firstDistance;
        second = first;
        firstDistance = distance;
        first = segment;
      } else if (distance < secondDistance) {
        secondDistance = distance;
        second = segment;
      }
    }

    const firstWeight = 1 / (firstDistance + 0.00001);
    const secondWeight = second === first ? 0 : 1 / (secondDistance + 0.0015);
    const sum = firstWeight + secondWeight;
    skinIndices[vertex * 4] = first.index;
    skinIndices[vertex * 4 + 1] = second.index;
    skinWeights[vertex * 4] = firstWeight / sum;
    skinWeights[vertex * 4 + 1] = secondWeight / sum;
  }

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const material = new THREE.MeshStandardMaterial({
    name: 'Kolmo_VertexColor_PBR',
    vertexColors: true,
    flatShading: true,
    roughness: 0.72,
    metalness: 0.02,
  });
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'KolmoProxy';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  root.add(mesh);

  const attachSocket = (
    id: BodySocketId,
    host: THREE.Object3D | undefined,
    localOffset: [number, number, number],
  ): void => {
    const socket = new THREE.Object3D();
    socket.name = id;
    socket.position.set(localOffset[0], localOffset[1], localOffset[2]);
    socket.scale.set(1, 1, 1);
    socket.userData.socketId = id;
    (host ?? root).add(socket);
  };

  const h = metrics.heightM;
  attachSocket('Socket_Hand_R', bones.rightHand, [-0.025 * h, -0.01 * h, 0.015 * h]);
  attachSocket('Socket_Hand_L', bones.leftHand, [0.025 * h, -0.01 * h, 0.015 * h]);
  attachSocket('Socket_Head', bones.head, [0, 0.045 * h, 0.045 * h]);
  attachSocket('Socket_Back', bones.upperChest ?? bones.chest ?? bones.spine, [0, 0.012 * h, -0.08 * h]);
  attachSocket('Socket_Grip_R', bones.rightHand, [-metrics.handLen * 0.45, -0.012 * h, 0.012 * h]);
  attachSocket('Socket_Grip_L', bones.leftHand, [metrics.handLen * 0.45, -0.012 * h, 0.012 * h]);
  attachSocket('Socket_Holster_Hip', bones.hips, [-(metrics.hipHalfWidth * 1.25), 0.015 * h, 0.02 * h]);
  attachSocket('Socket_Back_Sling', bones.upperChest ?? bones.chest ?? bones.spine, [0, 0.02 * h, -0.095 * h]);

  const skeleton = new THREE.Skeleton(orderedBones);
  root.updateMatrixWorld(true);
  mesh.bind(skeleton, root.matrixWorld);
  return { mesh, skeleton };
}
