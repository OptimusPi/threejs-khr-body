import type * as THREE from 'three';
import { buildBodyGeometry } from './anatomicalScaffold';
import type { PersonParameters } from './types';

/** Original low-poly Kolmo topology; no external mesh assets are required. */
export function createKolmoProxy(parameters: PersonParameters): THREE.BufferGeometry {
  return buildBodyGeometry(parameters, 6, true);
}
