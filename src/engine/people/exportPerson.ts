import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { ensureHeadlessFileReader } from '@khr3/core';
import type { GeneratedPerson } from './types';

export async function exportPersonGLB(person: GeneratedPerson): Promise<ArrayBuffer> {
  ensureHeadlessFileReader();
  person.root.updateMatrixWorld(true);
  const result = await new GLTFExporter().parseAsync(person.root, {
    binary: true,
    onlyVisible: true,
    trs: true,
  });
  if (!(result instanceof ArrayBuffer)) {
    throw new Error('Kolmogorov People exporter returned JSON instead of binary GLB');
  }
  return result;
}
