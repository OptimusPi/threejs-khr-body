import * as THREE from 'three';
import type { BarycentricBinding } from './types';

function triangleAt(geometry: THREE.BufferGeometry, triangleIndex: number, target: THREE.Triangle): THREE.Triangle {
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const offset = triangleIndex * 3;
  const ai = index ? index.getX(offset) : offset;
  const bi = index ? index.getX(offset + 1) : offset + 1;
  const ci = index ? index.getX(offset + 2) : offset + 2;
  target.a.fromBufferAttribute(position, ai);
  target.b.fromBufferAttribute(position, bi);
  target.c.fromBufferAttribute(position, ci);
  return target;
}

export function bindVerticesToScaffold(
  vertices: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  scaffold: THREE.BufferGeometry,
): BarycentricBinding[] {
  const triangleCount = (scaffold.index?.count ?? scaffold.getAttribute('position').count) / 3;
  const bindings: BarycentricBinding[] = [];
  const triangle = new THREE.Triangle();
  const point = new THREE.Vector3();
  const closest = new THREE.Vector3();
  const bary = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const delta = new THREE.Vector3();

  for (let vertexIndex = 0; vertexIndex < vertices.count; vertexIndex++) {
    point.fromBufferAttribute(vertices, vertexIndex);
    let bestDistance = Infinity;
    let bestTriangle = 0;
    const bestPoint = new THREE.Vector3();

    for (let triangleIndex = 0; triangleIndex < triangleCount; triangleIndex++) {
      triangleAt(scaffold, triangleIndex, triangle);
      triangle.closestPointToPoint(point, closest);
      const distance = closest.distanceToSquared(point);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestTriangle = triangleIndex;
        bestPoint.copy(closest);
      }
    }

    triangleAt(scaffold, bestTriangle, triangle);
    triangle.getBarycoord(bestPoint, bary);
    triangle.getNormal(normal);
    delta.subVectors(point, bestPoint);
    const sign = delta.dot(normal) < 0 ? -1 : 1;
    bindings.push({
      triangleIndex: bestTriangle,
      weights: [bary.x, bary.y, bary.z],
      offset: Math.sqrt(bestDistance) * sign,
    });
  }
  return bindings;
}

export function deformVertices(
  restVertices: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  bindings: readonly BarycentricBinding[],
  targetScaffold: THREE.BufferGeometry,
): Float32Array {
  const output = new Float32Array(restVertices.count * 3);
  const triangle = new THREE.Triangle();
  const normal = new THREE.Vector3();
  const point = new THREE.Vector3();

  for (let i = 0; i < restVertices.count; i++) {
    const binding = bindings[i];
    triangleAt(targetScaffold, binding.triangleIndex, triangle);
    triangle.getNormal(normal);
    point.set(0, 0, 0)
      .addScaledVector(triangle.a, binding.weights[0])
      .addScaledVector(triangle.b, binding.weights[1])
      .addScaledVector(triangle.c, binding.weights[2])
      .addScaledVector(normal, binding.offset);
    output[i * 3] = point.x;
    output[i * 3 + 1] = point.y;
    output[i * 3 + 2] = point.z;
  }
  return output;
}
