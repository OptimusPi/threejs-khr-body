import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { bakeUniformScaleAndOrientation } from './anthropometrics';

export type AssetGateKind = 'character' | 'clothing' | 'handheld' | 'vehicle' | 'building' | 'prop';
export type AssetGateSizeAxis = 'x' | 'y' | 'z';

export const CHARACTER_MIN_HEIGHT_M = 1.35;
export const CHARACTER_MAX_HEIGHT_M = 2.15;

export function isValidCharacterHeightM(heightM: number): boolean {
  return Number.isFinite(heightM) && heightM >= CHARACTER_MIN_HEIGHT_M && heightM <= CHARACTER_MAX_HEIGHT_M;
}

export interface AssetGateBounds {
  readonly widthM: number;
  readonly heightM: number;
  readonly lengthM: number;
  readonly triangleCount: number;
}

export interface GateAsset {
  readonly fileName: string;
  readonly scene: THREE.Group;
  readonly animations: THREE.AnimationClip[];
  readonly bounds: AssetGateBounds;
  readonly suggestedKind: AssetGateKind;
}

export interface AssetGateTransform {
  readonly rotation: THREE.Euler;
  readonly targetDimensionM: number;
  readonly sizeAxis: AssetGateSizeAxis;
  readonly kind: AssetGateKind;
}

export function measureGateAsset(scene: THREE.Object3D): AssetGateBounds {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  let triangleCount = 0;
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    triangleCount += mesh.geometry.index
      ? Math.floor(mesh.geometry.index.count / 3)
      : Math.floor((mesh.geometry.getAttribute('position')?.count ?? 0) / 3);
  });
  return {
    widthM: size.x,
    heightM: size.y,
    lengthM: size.z,
    triangleCount,
  };
}

export function suggestAssetKind(fileName: string, scene: THREE.Object3D): AssetGateKind {
  const name = fileName.toLowerCase();
  if (/vrm$|character|human|person|npc|basemesh|body|mannequin|athlete|outfit-complete/.test(name)) return 'character';
  if (/shirt|tank|jeans|pants|short|jacket|belt|shoe|boot|earring|pendant|cloth|wearable/.test(name)) return 'clothing';
  if (/gun|pistol|rifle|smg|shotgun|revolver|launcher|weapon|tool/.test(name)) return 'handheld';
  if (/car|truck|vehicle|wheel|kart|rover/.test(name)) return 'vehicle';
  if (/wall|floor|stairs|building|doorway|window|roof/.test(name)) return 'building';
  let hasSkin = false;
  scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) hasSkin = true;
  });
  return hasSkin ? 'character' : 'prop';
}

export async function loadGateAsset(fileName: string, buffer: ArrayBuffer): Promise<GateAsset> {
  let scene: THREE.Group;
  let animations: THREE.AnimationClip[];

  if (/\.fbx$/i.test(fileName)) {
    scene = new FBXLoader().parse(buffer.slice(0), '');
    animations = scene.animations || [];
  } else {
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.parseAsync(buffer.slice(0), '');
    scene = (gltf.userData.vrm?.scene ?? gltf.scene) as THREE.Group;
    animations = gltf.animations;
  }

  const bounds = measureGateAsset(scene);
  if (bounds.triangleCount === 0) throw new Error(`${fileName} contains no mesh triangles`);
  return {
    fileName,
    scene,
    animations,
    bounds,
    suggestedKind: suggestAssetKind(fileName, scene),
  };
}

function removeUnexportableTextures(scene: THREE.Object3D): void {
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const slots = material as unknown as Record<string, unknown>;
      for (const [key, value] of Object.entries(slots)) {
        const texture = value as THREE.Texture;
        if (!texture?.isTexture) continue;
        const image = texture.image as { width?: number; naturalWidth?: number; data?: unknown } | undefined;
        const width = image?.naturalWidth ?? image?.width ?? 0;
        if (!image || (!(width > 0) && !image.data)) slots[key] = null;
      }
    }
  });
}

export async function transformAndExportGateAsset(
  asset: GateAsset,
  config: AssetGateTransform
): Promise<ArrayBuffer> {
  const scene = cloneSkeleton(asset.scene) as THREE.Group;
  removeUnexportableTextures(scene);
  scene.rotation.copy(config.rotation);
  const currentSpan = config.sizeAxis === 'x'
    ? asset.bounds.widthM
    : config.sizeAxis === 'y'
      ? asset.bounds.heightM
      : asset.bounds.lengthM;
  if (!(currentSpan > 0) || !(config.targetDimensionM > 0)) {
    throw new Error(`${asset.fileName} needs a positive source span and target dimension`);
  }
  const scale = config.targetDimensionM / currentSpan;
  bakeUniformScaleAndOrientation(scene, scale, false, asset.animations);
  const box = new THREE.Box3().setFromObject(scene);
  scene.position.y -= box.min.y;
  scene.updateMatrixWorld(true);
  if (config.kind === 'character') {
    const finalHeightM = box.max.y - box.min.y;
    if (!isValidCharacterHeightM(finalHeightM)) {
      throw new Error(
        `Character height ${finalHeightM.toFixed(2)} m is outside the SI gate range (${CHARACTER_MIN_HEIGHT_M} m – ${CHARACTER_MAX_HEIGHT_M} m)`
      );
    }
  }

  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(scene, {
    binary: true,
    onlyVisible: false,
    animations: asset.animations,
  });
  if (!(result instanceof ArrayBuffer)) throw new Error('Asset gate produced JSON instead of binary GLB');
  return result;
}
