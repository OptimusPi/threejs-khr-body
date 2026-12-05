import * as THREE from 'three';
import { computeBodyMetrics, type ComputedBodyMetrics } from '../anthropometrics';
import type { PersonParameters } from './types';

interface RingY {
  y: number;
  x?: number;
  z?: number;
  rx: number;
  rz: number;
  color?: THREE.Color;
}

interface RingX {
  x: number;
  y: number;
  z?: number;
  ry: number;
  rz: number;
  color?: THREE.Color;
}

class BodyGeometryBuilder {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];

  private vertex(x: number, y: number, z: number, color: THREE.Color): number {
    const index = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.colors.push(color.r, color.g, color.b);
    return index;
  }

  addYPart(rings: RingY[], segments: number, color: THREE.Color): void {
    const start = this.positions.length / 3;
    for (const ring of rings) {
      const ringColor = ring.color ?? color;
      for (let segment = 0; segment < segments; segment++) {
        const angle = segment / segments * Math.PI * 2;
        this.vertex(
          (ring.x ?? 0) + Math.cos(angle) * ring.rx,
          ring.y,
          (ring.z ?? 0) + Math.sin(angle) * ring.rz,
          ringColor,
        );
      }
    }
    for (let ring = 0; ring < rings.length - 1; ring++) {
      for (let segment = 0; segment < segments; segment++) {
        const next = (segment + 1) % segments;
        const a = start + ring * segments + segment;
        const b = start + ring * segments + next;
        const d = start + (ring + 1) * segments + segment;
        const c = start + (ring + 1) * segments + next;
        this.indices.push(a, b, d, b, c, d);
      }
    }
    const first = rings[0];
    const last = rings[rings.length - 1];
    const bottom = this.vertex(first.x ?? 0, first.y, first.z ?? 0, first.color ?? color);
    const top = this.vertex(last.x ?? 0, last.y, last.z ?? 0, last.color ?? color);
    const topStart = start + (rings.length - 1) * segments;
    for (let segment = 0; segment < segments; segment++) {
      const next = (segment + 1) % segments;
      this.indices.push(bottom, start + segment, start + next);
      this.indices.push(top, topStart + next, topStart + segment);
    }
  }

  addXPart(rings: RingX[], segments: number, color: THREE.Color): void {
    const start = this.positions.length / 3;
    for (const ring of rings) {
      const ringColor = ring.color ?? color;
      for (let segment = 0; segment < segments; segment++) {
        const angle = segment / segments * Math.PI * 2;
        this.vertex(
          ring.x,
          ring.y + Math.cos(angle) * ring.ry,
          (ring.z ?? 0) + Math.sin(angle) * ring.rz,
          ringColor,
        );
      }
    }
    for (let ring = 0; ring < rings.length - 1; ring++) {
      for (let segment = 0; segment < segments; segment++) {
        const next = (segment + 1) % segments;
        const a = start + ring * segments + segment;
        const b = start + ring * segments + next;
        const d = start + (ring + 1) * segments + segment;
        const c = start + (ring + 1) * segments + next;
        this.indices.push(a, b, d, b, c, d);
      }
    }
    const first = rings[0];
    const last = rings[rings.length - 1];
    const left = this.vertex(first.x, first.y, first.z ?? 0, first.color ?? color);
    const right = this.vertex(last.x, last.y, last.z ?? 0, last.color ?? color);
    const rightStart = start + (rings.length - 1) * segments;
    for (let segment = 0; segment < segments; segment++) {
      const next = (segment + 1) % segments;
      this.indices.push(left, start + next, start + segment);
      this.indices.push(right, rightStart + segment, rightStart + next);
    }
  }

  addBox(
    center: THREE.Vector3,
    size: THREE.Vector3,
    color: THREE.Color,
  ): void {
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

export function buildBodyGeometry(
  parameters: PersonParameters,
  radialSegments: number,
  stylized: boolean,
): THREE.BufferGeometry {
  const m = createPersonMetrics(parameters);
  const h = parameters.heightM;
  const builder = new BodyGeometryBuilder();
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

  builder.addYPart([
    { y: m.pelvisY - 0.065 * h, rx: m.hipHalfWidth * 1.12, rz: 0.068 * h * parameters.waistDepth },
    { y: m.pelvisY + 0.035 * h, rx: m.hipHalfWidth * 1.22, rz: 0.074 * h * parameters.waistDepth },
    { y: m.spineY, rx: m.hipHalfWidth * 1.02, rz: 0.064 * h * parameters.waistDepth },
  ], radialSegments, pants);

  builder.addYPart([
    { y: m.spineY - 0.01 * h, rx: m.hipHalfWidth * 1.02, rz: 0.064 * h * parameters.waistDepth },
    { y: m.chestY, rx: m.shoulderHalfWidth * 0.78, rz: 0.082 * h * parameters.chestDepth },
    { y: shoulderY, rx: m.shoulderHalfWidth * 0.92, rz: 0.074 * h * parameters.chestDepth },
    { y: m.neckY, rx: 0.042 * h, rz: 0.044 * h },
  ], radialSegments, shirt);

  const chinY = m.neckY;
  const crownRadiusM = 0.042 * h;
  builder.addYPart([
    { y: chinY, rx: 0.030 * h, rz: 0.038 * h, z: 0.006 * h },
    { y: 0.865 * h, rx: 0.050 * h, rz: 0.056 * h, z: 0.004 * h },
    { y: 0.900 * h, rx: 0.066 * h, rz: 0.070 * h },
    { y: 0.945 * h, rx: 0.068 * h, rz: 0.071 * h, color: stylized ? hair : skin },
    { y: 0.982 * h, rx: 0.058 * h, rz: 0.060 * h, color: stylized ? hair : skin },
    { y: h, rx: crownRadiusM, rz: 0.044 * h, color: stylized ? hair : skin },
  ], radialSegments, skin);

  for (const sign of [-1, 1]) {
    const shoulderX = sign * m.shoulderHalfWidth;
    const elbowX = shoulderX + sign * m.upperArmLen;
    const wristX = elbowX + sign * m.lowerArmLen;
    const handEndX = wristX + sign * m.handLen;
    builder.addXPart([
      { x: shoulderX, y: shoulderY, ry: 0.046 * h * muscle, rz: 0.044 * h * muscle },
      { x: (shoulderX + elbowX) * 0.5, y: shoulderY, ry: 0.041 * h * muscle, rz: 0.039 * h * muscle },
      { x: elbowX, y: shoulderY, ry: 0.033 * h * muscle, rz: 0.032 * h * muscle },
    ], radialSegments, shirt);
    builder.addXPart([
      { x: elbowX, y: shoulderY, ry: 0.033 * h * muscle, rz: 0.032 * h * muscle },
      { x: (elbowX + wristX) * 0.5, y: shoulderY, ry: 0.030 * h * muscle, rz: 0.029 * h * muscle },
      { x: wristX, y: shoulderY, ry: 0.024 * h, rz: 0.024 * h },
    ], radialSegments, skin);
    builder.addXPart([
      { x: wristX, y: shoulderY, ry: 0.025 * h, rz: 0.018 * h },
      { x: wristX + sign * m.handLen * 0.58, y: shoulderY, ry: 0.029 * h, rz: 0.015 * h },
      { x: handEndX, y: shoulderY, ry: 0.021 * h, rz: 0.011 * h },
    ], radialSegments, skin);
    if (stylized) {
      const thumbX = wristX + sign * m.handLen * 0.34;
      builder.addYPart([
        { y: shoulderY - 0.026 * h, x: thumbX, z: 0.014 * h, rx: 0.009 * h, rz: 0.009 * h },
        { y: shoulderY + 0.004 * h, x: thumbX, z: 0.022 * h, rx: 0.011 * h, rz: 0.011 * h },
      ], radialSegments, skin);
    }

    const hipX = sign * m.hipHalfWidth;
    const kneeY = m.pelvisY - m.thighLen;
    builder.addYPart([
      { y: m.pelvisY, x: hipX, rx: 0.064 * h * muscle, rz: 0.061 * h * muscle },
      { y: (m.pelvisY + kneeY) * 0.5, x: hipX, rx: 0.056 * h * muscle, rz: 0.053 * h * muscle },
      { y: kneeY, x: hipX, rx: 0.044 * h * muscle, rz: 0.043 * h * muscle },
    ], radialSegments, pants);
    builder.addYPart([
      { y: kneeY, x: hipX, rx: 0.043 * h * muscle, rz: 0.042 * h * muscle },
      { y: (kneeY + m.footHeight) * 0.5, x: hipX, rx: 0.038 * h * muscle, rz: 0.036 * h * muscle },
      { y: m.footHeight, x: hipX, rx: 0.029 * h, rz: 0.030 * h },
    ], radialSegments, skin);
    if (stylized) {
      builder.addBox(
        new THREE.Vector3(hipX, m.footHeight * 0.5, m.footLen * 0.22),
        new THREE.Vector3(0.082 * h, m.footHeight, m.footLen * 0.96),
        shoes,
      );
      builder.addBox(
        new THREE.Vector3(hipX, m.footHeight * 0.38, m.footLen * 0.60),
        new THREE.Vector3(0.078 * h, m.footHeight * 0.64, m.footLen * 0.28),
        shoes,
      );
    } else {
      builder.addYPart([
        { y: 0, x: hipX, z: m.footLen * 0.18, rx: 0.043 * h, rz: m.footLen * 0.55 },
        { y: m.footHeight * 1.12, x: hipX, z: m.footLen * 0.13, rx: 0.039 * h, rz: m.footLen * 0.48 },
      ], radialSegments, shoes);
    }
  }

  if (stylized) {
    for (const sign of [-1, 1]) {
      const eyeX = sign * 0.025 * h;
      builder.addYPart([
        { y: 0.907 * h, x: eyeX, z: 0.071 * h, rx: 0.002 * h, rz: 0.002 * h },
        { y: 0.916 * h, x: eyeX, z: 0.072 * h, rx: 0.011 * h, rz: 0.005 * h },
        { y: 0.925 * h, x: eyeX, z: 0.071 * h, rx: 0.002 * h, rz: 0.002 * h },
      ], 8, eyeWhite);
      builder.addYPart([
        { y: 0.910 * h, x: eyeX, z: 0.076 * h, rx: 0.001 * h, rz: 0.001 * h },
        { y: 0.916 * h, x: eyeX, z: 0.077 * h, rx: 0.0045 * h, rz: 0.0025 * h },
        { y: 0.922 * h, x: eyeX, z: 0.076 * h, rx: 0.001 * h, rz: 0.001 * h },
      ], 8, eyes);
      builder.addBox(
        new THREE.Vector3(eyeX, 0.934 * h, 0.070 * h),
        new THREE.Vector3(0.016 * h, 0.003 * h, 0.003 * h),
        hair,
      );
    }
    builder.addYPart([
      { y: 0.889 * h, z: 0.071 * h, rx: 0.002 * h, rz: 0.002 * h },
      { y: 0.898 * h, z: 0.075 * h, rx: 0.006 * h, rz: 0.008 * h },
      { y: 0.906 * h, z: 0.071 * h, rx: 0.002 * h, rz: 0.002 * h },
    ], 8, skin);
    builder.addBox(
      new THREE.Vector3(0, 0.876 * h, 0.062 * h),
      new THREE.Vector3(0.025 * h, 0.0035 * h, 0.004 * h),
      mouth,
    );
  }

  const geometry = builder.geometry();
  if (stylized) {
    geometry.userData.features = {
      chinY,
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
  return buildBodyGeometry(parameters, 16, false);
}
