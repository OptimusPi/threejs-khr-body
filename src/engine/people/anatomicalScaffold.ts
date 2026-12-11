import * as THREE from 'three';
import { computeBodyMetrics, type ComputedBodyMetrics } from '../anthropometrics';
import type { PersonParameters } from './types';

const TORSO_ANGLES = Array.from({ length: 8 }, (_, i) => (i / 8) * Math.PI * 2);
const LEFT_LEG_ANGLES = [0, 45, 90, 135, 180, 270].map((deg) => (deg * Math.PI) / 180);
const RIGHT_LEG_ANGLES = [0, 90, 180, 225, 270, 315].map((deg) => (deg * Math.PI) / 180);

interface TorsoRingSpec {
  y: number;
  z?: number;
  rx: number;
  rz: number;
  color: THREE.Color;
  yOffsets?: Partial<Record<number, number>>;
  xOverrides?: Partial<Record<number, number>>;
}

class ManifoldBodyBuilder {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];

  vertex(x: number, y: number, z: number, color: THREE.Color): number {
    const index = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.colors.push(color.r, color.g, color.b);
    return index;
  }

  /** Adds a CCW outward-facing quad (a -> b -> c -> d). */
  addQuad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, d, b, c, d);
  }

  addTorsoRing(spec: TorsoRingSpec): number[] {
    const ring: number[] = [];
    for (let i = 0; i < 8; i++) {
      const theta = TORSO_ANGLES[i];
      const x = spec.xOverrides?.[i] ?? Math.sin(theta) * spec.rx;
      const y = spec.y + (spec.yOffsets?.[i] ?? 0);
      const z = (spec.z ?? 0) + Math.cos(theta) * spec.rz;
      ring.push(this.vertex(x, y, z, spec.color));
    }
    return ring;
  }

  bridgeClosedRings(lower: readonly number[], upper: readonly number[]): void {
    const n = lower.length;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      this.addQuad(lower[i], lower[next], upper[next], upper[i]);
    }
  }

  capRing(ring: readonly number[], cx: number, cy: number, cz: number, color: THREE.Color, flip = false): void {
    const center = this.vertex(cx, cy, cz, color);
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      if (flip) this.indices.push(center, ring[next], ring[i]);
      else this.indices.push(center, ring[i], ring[next]);
    }
  }

  addBox(center: THREE.Vector3, size: THREE.Vector3, color: THREE.Color): void {
    const x = size.x * 0.5;
    const y = size.y * 0.5;
    const z = size.z * 0.5;
    const start = this.positions.length / 3;
    const corners: Array<[number, number, number]> = [
      [-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z],
      [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z],
    ];
    for (const [cx, cy, cz] of corners) {
      this.vertex(center.x + cx, center.y + cy, center.z + cz, color);
    }
    const faces = [
      0, 2, 1, 0, 3, 2,
      4, 5, 6, 4, 6, 7,
      0, 7, 3, 0, 4, 7,
      1, 2, 6, 1, 6, 5,
      0, 1, 5, 0, 5, 4,
      3, 7, 6, 3, 6, 2,
    ];
    for (const index of faces) this.indices.push(start + index);
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

export function createPersonMetrics(parameters: PersonParameters): ComputedBodyMetrics {
  const h = parameters.heightM;
  const metrics = computeBodyMetrics({
    heightM: h,
    scaleMultiplier: 1,
    totalMassKg: 70,
    shoulderScale: parameters.shoulderWidth,
    limbThickness: parameters.muscle,
    use2DofGimbals: false,
  });
  metrics.hipHalfWidth = h * 0.06 * parameters.hipWidth;
  metrics.upperArmLen *= parameters.armLength;
  metrics.lowerArmLen *= parameters.armLength;
  metrics.handLen *= Math.sqrt(parameters.armLength);
  metrics.thighLen *= parameters.legLength;
  metrics.shankLen *= parameters.legLength;
  metrics.pelvisY = metrics.footHeight + metrics.thighLen + metrics.shankLen;

  const headY = h * 0.88;
  const neckY = headY - h * 0.03886;
  const chestRatio = 0.18286 / (0.18286 + 0.12571);
  metrics.headY = headY;
  metrics.neckY = neckY;
  metrics.chestY = metrics.pelvisY + (neckY - metrics.pelvisY) * chestRatio;
  metrics.spineY = metrics.pelvisY + (metrics.chestY - metrics.pelvisY) * (0.06286 / 0.18286);
  return metrics;
}

/**
 * Builds a watertight, continuous closed-loop low-poly humanoid mesh with octagonal torso/head
 * cross-sections, hexagonal limb loops, bridged clavicle/deltoid shoulder sockets, groin/glute
 * pelvis saddle, continuous neck collar, and articulated mitten hands with thumb wedges.
 */
export function buildBodyGeometry(
  parameters: PersonParameters,
  _radialSegments: number,
  stylized: boolean,
): THREE.BufferGeometry {
  const m = createPersonMetrics(parameters);
  const h = parameters.heightM;
  const builder = new ManifoldBodyBuilder();
  const skin = new THREE.Color(stylized ? 0xd89b72 : 0xb98a70);
  const hair = new THREE.Color(0x292739);
  const eyeWhite = new THREE.Color(0xf7f3e8);
  const eyes = new THREE.Color(0x172038);
  const mouth = new THREE.Color(0x7f3f4d);
  const shirt = new THREE.Color(stylized ? 0x2f8f9d : 0x718096);
  const pants = new THREE.Color(stylized ? 0x343b64 : 0x4a5568);
  const shoes = new THREE.Color(stylized ? 0x27324a : 0x4a3d35);

  const shoulderY = m.chestY + (m.neckY - m.chestY) * 0.87;
  const muscle = parameters.muscle;
  const armR = 0.045 * h * muscle;
  const underarmY = shoulderY - armR * 0.95;
  const clavicleY = shoulderY + armR * 0.95;
  const groinY = m.pelvisY - 0.066 * h;

  // 1. Pelvis saddle + Torso (8-sided octagonal closed loops)
  const groinRing = builder.addTorsoRing({
    y: groinY + 0.008 * h,
    rx: m.hipHalfWidth * 1.66,
    rz: 0.066 * h * parameters.waistDepth,
    color: pants,
    yOffsets: { 0: -0.004 * h, 4: -0.004 * h },
  });
  const groinMid = builder.vertex(0, groinY - 0.006 * h, 0, pants);

  const pelvisMid = builder.addTorsoRing({
    y: m.pelvisY + 0.025 * h,
    rx: m.hipHalfWidth * 1.74,
    rz: 0.074 * h * parameters.waistDepth,
    color: pants,
  });
  const waistPants = builder.addTorsoRing({
    y: m.spineY - 0.004 * h,
    rx: m.hipHalfWidth * 1.48,
    rz: 0.065 * h * parameters.waistDepth,
    color: pants,
  });
  const waistShirt = builder.addTorsoRing({
    y: m.spineY,
    rx: m.hipHalfWidth * 1.50,
    rz: 0.066 * h * parameters.waistDepth,
    color: shirt,
  });
  const midChest = builder.addTorsoRing({
    y: m.chestY,
    rx: m.shoulderHalfWidth * 0.80,
    rz: 0.082 * h * parameters.chestDepth,
    color: shirt,
  });

  const socketX = m.shoulderHalfWidth * 0.88;
  const underChest = builder.addTorsoRing({
    y: underarmY,
    rx: m.shoulderHalfWidth * 0.92,
    rz: 0.072 * h * parameters.chestDepth,
    color: shirt,
    yOffsets: { 1: armR * 0.25, 3: armR * 0.25, 5: armR * 0.25, 7: armR * 0.25 },
    xOverrides: { 1: socketX * 0.94, 2: socketX, 3: socketX * 0.94, 5: -socketX * 0.94, 6: -socketX, 7: -socketX * 0.94 },
  });
  const clavChest = builder.addTorsoRing({
    y: clavicleY,
    rx: m.shoulderHalfWidth * 0.86,
    rz: 0.062 * h * parameters.chestDepth,
    color: shirt,
    yOffsets: { 0: 0.008 * h, 1: -armR * 0.25, 3: -armR * 0.25, 4: 0.012 * h, 5: -armR * 0.25, 7: -armR * 0.25 },
    xOverrides: { 1: socketX * 0.94, 2: socketX, 3: socketX * 0.94, 5: -socketX * 0.94, 6: -socketX, 7: -socketX * 0.94 },
  });

  builder.bridgeClosedRings(groinRing, pelvisMid);
  builder.bridgeClosedRings(pelvisMid, waistPants);
  builder.bridgeClosedRings(waistPants, waistShirt);
  builder.bridgeClosedRings(waistShirt, midChest);
  builder.bridgeClosedRings(midChest, underChest);

  // Front & back chest panels between underChest and clavChest, leaving 6-vert shoulder sockets on +/-X
  builder.addQuad(underChest[7], underChest[0], clavChest[0], clavChest[7]);
  builder.addQuad(underChest[0], underChest[1], clavChest[1], clavChest[0]);
  builder.addQuad(underChest[3], underChest[4], clavChest[4], clavChest[3]);
  builder.addQuad(underChest[4], underChest[5], clavChest[5], clavChest[4]);

  // 2. Continuous Neck Collar -> Head -> Crown (8-sided octagonal closed loops)
  const collarShirt = builder.addTorsoRing({
    y: m.neckY - 0.014 * h,
    rx: 0.048 * h,
    rz: 0.048 * h,
    color: shirt,
  });
  const neckSkinBase = builder.addTorsoRing({
    y: m.neckY - 0.010 * h,
    rx: 0.040 * h,
    rz: 0.042 * h,
    z: 0.002 * h,
    color: skin,
  });
  const neckTop = builder.addTorsoRing({
    y: m.neckY + 0.016 * h,
    rx: 0.036 * h,
    rz: 0.039 * h,
    z: 0.005 * h,
    color: skin,
  });
  const jawRing = builder.addTorsoRing({
    y: 0.865 * h,
    rx: 0.050 * h,
    rz: 0.056 * h,
    z: 0.006 * h,
    color: skin,
  });
  const cheekRing = builder.addTorsoRing({
    y: 0.902 * h,
    rx: 0.066 * h,
    rz: 0.070 * h,
    z: 0.003 * h,
    color: skin,
  });
  const browRing = builder.addTorsoRing({
    y: 0.944 * h,
    rx: 0.068 * h,
    rz: 0.071 * h,
    color: stylized ? hair : skin,
  });
  const upperHeadRing = builder.addTorsoRing({
    y: 0.980 * h,
    rx: 0.056 * h,
    rz: 0.058 * h,
    color: stylized ? hair : skin,
  });
  const crownRadiusM = 0.038 * h;
  const crownRing = builder.addTorsoRing({
    y: h,
    rx: crownRadiusM,
    rz: 0.040 * h,
    color: stylized ? hair : skin,
  });

  builder.bridgeClosedRings(clavChest, collarShirt);
  builder.bridgeClosedRings(collarShirt, neckSkinBase);
  builder.bridgeClosedRings(neckSkinBase, neckTop);
  builder.bridgeClosedRings(neckTop, jawRing);
  builder.bridgeClosedRings(jawRing, cheekRing);
  builder.bridgeClosedRings(cheekRing, browRing);
  builder.bridgeClosedRings(browRing, upperHeadRing);
  builder.bridgeClosedRings(upperHeadRing, crownRing);
  builder.capRing(crownRing, 0, h, 0, stylized ? hair : skin, false);

  // 3. Arms + Articulated Mitten Hands + Manifold Thumb Wedges
  const addArmRing = (x: number, y: number, ry: number, rz: number, color: THREE.Color, z = 0, isLeft = true) => {
    const ring: number[] = [];
    // Match shoulder socket loop winding:
    // Left (+X): [clav1 (+Z,+Y), under1 (+Z,-Y), under2 (0,-Y), under3 (-Z,-Y), clav3 (-Z,+Y), clav2 (0,+Y)]
    // Right (-X): [clav5 (-Z,+Y), under5 (-Z,-Y), under6 (0,-Y), under7 (+Z,-Y), clav7 (+Z,+Y), clav6 (0,+Y)]
    const angles = isLeft
      ? [60, 120, 180, 240, 300, 0] // starting at +Z,+Y moving toward -Y -> -Z -> +Y
      : [300, 240, 180, 120, 60, 0]; // starting at -Z,+Y moving toward -Y -> +Z -> +Y
    for (const deg of angles) {
      const rad = (deg * Math.PI) / 180;
      // cos(rad) = +Y when 0, -Y when 180; sin(rad) = +Z when 90, -Z when 270
      ring.push(builder.vertex(x, y + Math.cos(rad) * ry, z + Math.sin(rad) * rz, color));
    }
    return ring;
  };

  for (const isLeft of [true, false]) {
    const sign = isLeft ? 1 : -1;
    const shoulderSocket = isLeft
      ? [clavChest[1], underChest[1], underChest[2], underChest[3], clavChest[3], clavChest[2]]
      : [clavChest[5], underChest[5], underChest[6], underChest[7], clavChest[7], clavChest[6]];

    const shoulderX = sign * m.shoulderHalfWidth;
    const elbowX = shoulderX + sign * m.upperArmLen;
    const wristX = elbowX + sign * m.lowerArmLen;
    const handEndX = wristX + sign * m.handLen;

    const deltoid = addArmRing(shoulderX + sign * 0.018 * h, shoulderY, 0.044 * h * muscle, 0.042 * h * muscle, shirt, 0, isLeft);
    const sleeveEnd = addArmRing(shoulderX + sign * m.upperArmLen * 0.48, shoulderY, 0.039 * h * muscle, 0.037 * h * muscle, shirt, 0, isLeft);
    const bicepSkin = addArmRing(shoulderX + sign * m.upperArmLen * 0.50, shoulderY, 0.036 * h * muscle, 0.035 * h * muscle, skin, 0, isLeft);
    const elbow = addArmRing(elbowX, shoulderY, 0.032 * h * muscle, 0.031 * h * muscle, skin, 0, isLeft);
    const forearm = addArmRing((elbowX + wristX) * 0.5, shoulderY, 0.029 * h * muscle, 0.028 * h * muscle, skin, 0, isLeft);
    const wrist = addArmRing(wristX, shoulderY, 0.023 * h, 0.022 * h, skin, 0, isLeft);

    builder.bridgeClosedRings(shoulderSocket, deltoid);
    builder.bridgeClosedRings(deltoid, sleeveEnd);
    builder.bridgeClosedRings(sleeveEnd, bicepSkin);
    builder.bridgeClosedRings(bicepSkin, elbow);
    builder.bridgeClosedRings(elbow, forearm);
    builder.bridgeClosedRings(forearm, wrist);

    // Mitten hand + manifold thumb wedge branching off the +Z face
    const palmBase = addArmRing(wristX + sign * m.handLen * 0.14, shoulderY, 0.017 * h, 0.028 * h, skin, 0.002 * h, isLeft);
    const palmMid = addArmRing(wristX + sign * m.handLen * 0.48, shoulderY, 0.015 * h, 0.030 * h, skin, 0.003 * h, isLeft);
    const knuckles = addArmRing(wristX + sign * m.handLen * 0.74, shoulderY - 0.002 * h, 0.013 * h, 0.028 * h, skin, 0.002 * h, isLeft);
    const mittenTip = addArmRing(handEndX, shoulderY - 0.005 * h, 0.009 * h, 0.021 * h, skin, 0, isLeft);

    builder.bridgeClosedRings(wrist, palmBase);

    // Connect non-thumb sides between palmBase and palmMid, leaving +Z thumb opening
    // Left +Z top-front edges are 5->0 and 0->1; Right +Z top-front edges are 3->4 and 4->5
    const thumbLoop = isLeft
      ? [palmMid[5], palmBase[5], palmBase[0], palmBase[1], palmMid[1], palmMid[0]]
      : [palmMid[3], palmBase[3], palmBase[4], palmBase[5], palmMid[5], palmMid[4]];

    const skipEdges = isLeft ? new Set([5, 0]) : new Set([3, 4]);
    for (let i = 0; i < 6; i++) {
      if (skipEdges.has(i)) continue;
      const next = (i + 1) % 6;
      builder.addQuad(palmBase[i], palmBase[next], palmMid[next], palmMid[i]);
    }

    // Extrude manifold thumb wedge outward (+Z, slightly -Y and +X*sign)
    const thumbX0 = wristX + sign * m.handLen * 0.36;
    const thumbX1 = wristX + sign * m.handLen * 0.62;
    const thumbBaseZ = 0.036 * h;
    const thumbTipZ = 0.048 * h;
    const thumbY0 = shoulderY - 0.006 * h;
    const thumbY1 = shoulderY - 0.014 * h;

    const thumbMidRing = [
      builder.vertex(thumbX0 + sign * 0.008 * h, thumbY0 + 0.010 * h, thumbBaseZ, skin),
      builder.vertex(thumbX0 - sign * 0.004 * h, thumbY0 + 0.008 * h, thumbBaseZ, skin),
      builder.vertex(thumbX0 - sign * 0.004 * h, thumbY0 - 0.004 * h, thumbBaseZ + 0.004 * h, skin),
      builder.vertex(thumbX0 + sign * 0.002 * h, thumbY0 - 0.010 * h, thumbBaseZ, skin),
      builder.vertex(thumbX0 + sign * 0.012 * h, thumbY0 - 0.004 * h, thumbBaseZ - 0.004 * h, skin),
      builder.vertex(thumbX0 + sign * 0.012 * h, thumbY0 + 0.006 * h, thumbBaseZ - 0.002 * h, skin),
    ];
    const thumbTipRing = [
      builder.vertex(thumbX1 + sign * 0.004 * h, thumbY1 + 0.007 * h, thumbTipZ, skin),
      builder.vertex(thumbX1 - sign * 0.003 * h, thumbY1 + 0.005 * h, thumbTipZ, skin),
      builder.vertex(thumbX1 - sign * 0.003 * h, thumbY1 - 0.003 * h, thumbTipZ + 0.002 * h, skin),
      builder.vertex(thumbX1 + sign * 0.001 * h, thumbY1 - 0.007 * h, thumbTipZ, skin),
      builder.vertex(thumbX1 + sign * 0.007 * h, thumbY1 - 0.003 * h, thumbTipZ - 0.002 * h, skin),
      builder.vertex(thumbX1 + sign * 0.007 * h, thumbY1 + 0.004 * h, thumbTipZ - 0.001 * h, skin),
    ];
    // For Right (-X), reverse thumbMidRing/TipRing radial parity if needed so outward normals stay +Z
    const orderedThumbMid = isLeft ? thumbMidRing : [thumbMidRing[2], thumbMidRing[1], thumbMidRing[0], thumbMidRing[5], thumbMidRing[4], thumbMidRing[3]];
    const orderedThumbTip = isLeft ? thumbTipRing : [thumbTipRing[2], thumbTipRing[1], thumbTipRing[0], thumbTipRing[5], thumbTipRing[4], thumbTipRing[3]];

    builder.bridgeClosedRings(thumbLoop, orderedThumbMid);
    builder.bridgeClosedRings(orderedThumbMid, orderedThumbTip);
    builder.capRing(orderedThumbTip, thumbX1 + sign * 0.004 * h, thumbY1, thumbTipZ + 0.003 * h, skin, false);

    builder.bridgeClosedRings(palmMid, knuckles);
    builder.bridgeClosedRings(knuckles, mittenTip);
    builder.capRing(mittenTip, handEndX, shoulderY - 0.005 * h, 0, skin, false);
  }

  // 4. Legs + Pelvis/Groin Saddle + Continuous Feet/Shoes (6-sided hexagonal loops)
  const addLegRing = (
    cx: number,
    y: number,
    cz: number,
    rx: number,
    rz: number,
    color: THREE.Color,
    angles: readonly number[],
  ) => {
    const ring: number[] = [];
    for (const theta of angles) {
      ring.push(builder.vertex(cx + Math.sin(theta) * rx, y, cz + Math.cos(theta) * rz, color));
    }
    return ring;
  };

  for (const isLeft of [true, false]) {
    const sign = isLeft ? 1 : -1;
    const hipX = sign * m.hipHalfWidth;
    const kneeY = m.pelvisY - m.thighLen;
    const angles = isLeft ? LEFT_LEG_ANGLES : RIGHT_LEG_ANGLES;

    const hipSocketLoop = isLeft
      ? [groinRing[0], groinRing[1], groinRing[2], groinRing[3], groinRing[4], groinMid]
      : [groinRing[0], groinMid, groinRing[4], groinRing[5], groinRing[6], groinRing[7]];

    const upperThigh = addLegRing(hipX, m.pelvisY - m.thighLen * 0.25, 0, 0.060 * h * muscle, 0.058 * h * muscle, pants, angles);
    const midThigh = addLegRing(hipX, m.pelvisY - m.thighLen * 0.56, 0, 0.054 * h * muscle, 0.052 * h * muscle, pants, angles);
    const kneePants = addLegRing(hipX, kneeY + 0.005 * h, 0.003 * h, 0.044 * h * muscle, 0.043 * h * muscle, pants, angles);
    const kneeSkin = addLegRing(hipX, kneeY, 0.003 * h, 0.041 * h * muscle, 0.040 * h * muscle, skin, angles);
    const calfMid = addLegRing(hipX, (kneeY + m.footHeight) * 0.5, -0.003 * h, 0.038 * h * muscle, 0.037 * h * muscle, skin, angles);
    const ankle = addLegRing(hipX, m.footHeight * 1.15, 0, 0.029 * h, 0.030 * h, skin, angles);
    const shoeCollar = addLegRing(hipX, m.footHeight * 1.05, 0.004 * h, 0.034 * h, 0.036 * h, shoes, angles);

    // Shoe rings extended forward along +Z with flat sole at y = 0
    const instep = addLegRing(hipX, m.footHeight * 0.48, m.footLen * 0.26, 0.042 * h, m.footLen * 0.46, shoes, angles);
    const sole = addLegRing(hipX, 0, m.footLen * 0.30, 0.044 * h, m.footLen * 0.50, shoes, angles);

    // Bridge downward: lower ring is lower in Y, upper ring is higher in Y -> (lower -> upper) preserves outward normals!
    builder.bridgeClosedRings(upperThigh, hipSocketLoop);
    builder.bridgeClosedRings(midThigh, upperThigh);
    builder.bridgeClosedRings(kneePants, midThigh);
    builder.bridgeClosedRings(kneeSkin, kneePants);
    builder.bridgeClosedRings(calfMid, kneeSkin);
    builder.bridgeClosedRings(ankle, calfMid);
    builder.bridgeClosedRings(shoeCollar, ankle);
    builder.bridgeClosedRings(instep, shoeCollar);
    builder.bridgeClosedRings(sole, instep);
    builder.capRing(sole, hipX, 0, m.footLen * 0.30, shoes, true);
  }

  // 5. Stylized Facial Features
  if (stylized) {
    for (const sign of [-1, 1]) {
      const eyeX = sign * 0.025 * h;
      builder.addBox(new THREE.Vector3(eyeX, 0.916 * h, 0.071 * h), new THREE.Vector3(0.018 * h, 0.014 * h, 0.007 * h), eyeWhite);
      builder.addBox(new THREE.Vector3(eyeX, 0.916 * h, 0.075 * h), new THREE.Vector3(0.008 * h, 0.010 * h, 0.004 * h), eyes);
      builder.addBox(new THREE.Vector3(eyeX, 0.934 * h, 0.070 * h), new THREE.Vector3(0.018 * h, 0.0035 * h, 0.004 * h), hair);
    }
    builder.addBox(new THREE.Vector3(0, 0.898 * h, 0.073 * h), new THREE.Vector3(0.010 * h, 0.014 * h, 0.010 * h), skin);
    builder.addBox(new THREE.Vector3(0, 0.876 * h, 0.063 * h), new THREE.Vector3(0.024 * h, 0.004 * h, 0.005 * h), mouth);
  }

  const geometry = builder.geometry();
  if (stylized) {
    geometry.userData.features = {
      chinY: m.neckY,
      neckY: m.neckY,
      crownRadiusM,
      eyes: 2,
      nose: true,
      mouth: true,
    };
  }
  return geometry;
}

export function createAnatomicalScaffold(parameters: PersonParameters): THREE.BufferGeometry {
  return buildBodyGeometry(parameters, 8, false);
}
