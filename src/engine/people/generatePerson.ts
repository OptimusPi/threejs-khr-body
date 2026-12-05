import * as THREE from 'three';
import { createAnatomicalScaffold, createPersonMetrics } from './anatomicalScaffold';
import { bindVerticesToScaffold, deformVertices } from './barycentricBind';
import { createDreamcastProxy } from './proxyTopology';
import { createRiggedProxy } from './rig';
import {
  DEFAULT_PERSON_PARAMETERS,
  resolvePersonParameters,
  type GeneratedPerson,
  type PersonParameters,
} from './types';

export function generatePerson(input: Partial<PersonParameters> = {}): GeneratedPerson {
  const parameters = resolvePersonParameters(input);
  const restParameters = resolvePersonParameters(DEFAULT_PERSON_PARAMETERS);
  const restScaffoldGeometry = createAnatomicalScaffold(restParameters);
  const restProxyGeometry = createDreamcastProxy(restParameters);

  try {
    const restPositions = restProxyGeometry.getAttribute('position');
    const binding = bindVerticesToScaffold(restPositions, restScaffoldGeometry);
    const targetScaffoldGeometry = createAnatomicalScaffold(parameters);
    const deformed = deformVertices(restPositions, binding, targetScaffoldGeometry);

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < deformed.length; i += 3) {
      minY = Math.min(minY, deformed[i + 1]);
      maxY = Math.max(maxY, deformed[i + 1]);
    }
    const deformedHeight = maxY - minY;
    if (!(deformedHeight > 0) || !Number.isFinite(deformedHeight)) {
      targetScaffoldGeometry.dispose();
      throw new Error('Generated person has degenerate vertical geometry');
    }
    for (let i = 0; i < deformed.length; i += 3) {
      deformed[i + 1] = (deformed[i + 1] - minY) / deformedHeight * parameters.heightM;
    }

    const geometry = restProxyGeometry.clone();
    geometry.setAttribute('position', new THREE.BufferAttribute(deformed, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const root = new THREE.Group();
    root.name = 'KolmogorovPerson';
    const { mesh, skeleton } = createRiggedProxy(root, geometry, createPersonMetrics(parameters));

    const scaffold = new THREE.Mesh(
      targetScaffoldGeometry,
      new THREE.MeshBasicMaterial({ color: 0x55ffff, wireframe: true }),
    );
    scaffold.name = 'KolmogorovAnatomicalScaffold';
    scaffold.visible = false;

    const triangles = (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    return {
      root,
      mesh,
      scaffold,
      skeleton,
      binding,
      triangles,
      bones: skeleton.bones.length,
      parameters,
      dispose: () => {
        const materials = new Set<THREE.Material>();
        const geometries = new Set<THREE.BufferGeometry>();
        root.traverse((object) => {
          const candidate = object as THREE.Mesh;
          if (!candidate.isMesh) return;
          geometries.add(candidate.geometry);
          for (const material of Array.isArray(candidate.material) ? candidate.material : [candidate.material]) {
            materials.add(material);
          }
        });
        for (const geometryToDispose of geometries) geometryToDispose.dispose();
        for (const material of materials) material.dispose();
        targetScaffoldGeometry.dispose();
        scaffold.material.dispose();
        skeleton.dispose();
      },
    };
  } finally {
    restScaffoldGeometry.dispose();
    restProxyGeometry.dispose();
  }
}
