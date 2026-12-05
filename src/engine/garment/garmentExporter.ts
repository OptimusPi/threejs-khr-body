import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GarmentMetadata } from '../../types/bodySchema';

function ensureFileReader(): void {
  if (typeof globalThis.FileReader === 'undefined' && typeof Blob !== 'undefined') {
    class PolyfillFileReader {
      result: ArrayBuffer | string | null = null;
      onloadend: (() => void) | null = null;
      readAsArrayBuffer(blob: Blob): void {
        blob.arrayBuffer().then((buf) => {
          this.result = buf;
          this.onloadend?.();
        });
      }
    }
    (globalThis as unknown as { FileReader: unknown }).FileReader = PolyfillFileReader;
  }
}

/**
 * Exports a lossless standalone HD Garment `.glb` (or post-fit Game LOD `.glb`)
 * preserving exact geometry, UVs, PBR fabric material, and `extras.khrGarment`.
 */
export async function exportGarmentGlb(
  geometry: THREE.BufferGeometry,
  meta: GarmentMetadata,
  variant: 'hd-master' | 'game-lod' = 'hd-master'
): Promise<ArrayBuffer> {
  ensureFileReader();
  const scene = new THREE.Group();
  scene.name = `Garment_${meta.name.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  scene.userData.khrGarment = { ...meta, variant };

  const mat = new THREE.MeshStandardMaterial({
    name: `Mat_Garment_${meta.fabric}`,
    color: new THREE.Color(meta.colorHex),
    roughness: meta.fabric === 'spandex' ? 0.35 : meta.fabric === 'armor' ? 0.3 : 0.78,
    metalness: meta.fabric === 'armor' ? 0.65 : 0.04,
    side: THREE.DoubleSide,
  });

  // Strip skinning attributes for standalone static garment mesh export (weights re-transfer on fit)
  const cleanGeo = geometry.clone();
  cleanGeo.deleteAttribute('skinIndex');
  cleanGeo.deleteAttribute('skinWeight');

  const mesh = new THREE.Mesh(cleanGeo, mat);
  mesh.name = `${scene.name}_${variant}`;
  mesh.userData.khrGarment = { ...meta, variant };
  scene.add(mesh);

  const exporter = new GLTFExporter();
  try {
    const res = await exporter.parseAsync(scene, { binary: true, trs: true });
    if (!(res instanceof ArrayBuffer)) {
      throw new Error('GLTFExporter failed to emit binary garment GLB');
    }
    return res;
  } finally {
    cleanGeo.dispose();
    mat.dispose();
  }
}
