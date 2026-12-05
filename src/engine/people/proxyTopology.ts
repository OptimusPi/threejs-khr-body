import type * as THREE from 'three';
import { buildBodyGeometry } from './anatomicalScaffold';
import type { PersonParameters } from './types';

/** Original low-poly Dreamcast++ topology; no external mesh assets are required. */
export function createDreamcastProxy(parameters: PersonParameters): THREE.BufferGeometry {
  return buildBodyGeometry(parameters, 6, true);
}
