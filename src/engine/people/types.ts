import type * as THREE from 'three';

export interface PersonParameters {
  heightM: number;
  shoulderWidth: number;
  hipWidth: number;
  armLength: number;
  legLength: number;
  chestDepth: number;
  waistDepth: number;
  muscle: number;
}

export interface BarycentricBinding {
  triangleIndex: number;
  weights: [number, number, number];
  offset: number;
}

export interface GeneratedPerson {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  scaffold: THREE.Mesh;
  skeleton: THREE.Skeleton;
  binding: BarycentricBinding[];
  triangles: number;
  bones: number;
  parameters: PersonParameters;
  dispose: () => void;
}

export const DEFAULT_PERSON_PARAMETERS: PersonParameters = {
  heightM: 1.75,
  shoulderWidth: 1,
  hipWidth: 1,
  armLength: 1,
  legLength: 1,
  chestDepth: 1,
  waistDepth: 1,
  muscle: 1,
};

export function resolvePersonParameters(input: Partial<PersonParameters> = {}): PersonParameters {
  const ranges: Record<keyof PersonParameters, [number, number]> = {
    heightM: [0.5, 2.5],
    shoulderWidth: [0.7, 1.4],
    hipWidth: [0.7, 1.4],
    armLength: [0.8, 1.2],
    legLength: [0.85, 1.15],
    chestDepth: [0.7, 1.5],
    waistDepth: [0.7, 1.5],
    muscle: [0.7, 1.6],
  };
  const result = { ...DEFAULT_PERSON_PARAMETERS };
  for (const key of Object.keys(ranges) as Array<keyof PersonParameters>) {
    const value = input[key] ?? result[key];
    if (!Number.isFinite(value)) throw new Error(`${key} must be finite`);
    const [min, max] = ranges[key];
    result[key] = Math.min(max, Math.max(min, value));
  }
  return result;
}
