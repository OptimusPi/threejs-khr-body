import * as THREE from 'three';
import type {
  AnthropometricSpec,
  BodyWorkspaceMode,
  GarmentFabricId,
  GarmentLayerIndex,
  TestWeaponPropId,
  WearableAttachmentTag,
} from '../types/bodySchema';
import type { EquippedGarmentEntry } from '../store/useBodyStore';
import type { ParsedWearableAsset } from './wearableImporter';
import { parseWearableGlb } from './wearableImporter';
import { loadSampleWearablePreset, SAMPLE_WEARABLE_PRESETS } from './sampleAssets';

export const BODY_PROJECT_SCHEMA_VERSION = 1 as const;
export const BODY_PROJECT_STORAGE_KEY = 'kolmo.body.project.v1';

export interface SerializedGarmentGeometry {
  positions: number[];
  normals?: number[];
  indices?: number[];
  skinIndices?: number[];
  skinWeights?: number[];
}

export interface SerializedEquippedGarment {
  id: string;
  name: string;
  layerIndex: GarmentLayerIndex;
  fabric: GarmentFabricId;
  colorHex: string;
  geometry: SerializedGarmentGeometry;
}

export interface SerializedWearableAttachment {
  id: string;
  name: string;
  fileName: string;
  tag: WearableAttachmentTag;
  samplePresetId?: string;
  glbBase64?: string;
}

export interface BodyProjectDocumentV1 {
  schemaVersion: typeof BODY_PROJECT_SCHEMA_VERSION;
  savedAt: string;
  workspace: BodyWorkspaceMode;
  anthropometrics: AnthropometricSpec;
  clip: string;
  wireframe: boolean;
  equippedGarments: SerializedEquippedGarment[];
  wearableAttachments: SerializedWearableAttachment[];
  equippedArmoryId: TestWeaponPropId;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function serializeGarmentGeometry(geometry: THREE.BufferGeometry): SerializedGarmentGeometry {
  const pos = geometry.getAttribute('position');
  const norm = geometry.getAttribute('normal');
  const skinIdx = geometry.getAttribute('skinIndex');
  const skinWgt = geometry.getAttribute('skinWeight');
  const index = geometry.getIndex();

  return {
    positions: pos ? Array.from(pos.array as ArrayLike<number>) : [],
    ...(norm ? { normals: Array.from(norm.array as ArrayLike<number>) } : {}),
    ...(index ? { indices: Array.from(index.array as ArrayLike<number>) } : {}),
    ...(skinIdx ? { skinIndices: Array.from(skinIdx.array as ArrayLike<number>) } : {}),
    ...(skinWgt ? { skinWeights: Array.from(skinWgt.array as ArrayLike<number>) } : {}),
  };
}

export function deserializeGarmentGeometry(data: SerializedGarmentGeometry): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
  if (data.normals && data.normals.length > 0) {
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
  } else {
    geo.computeVertexNormals();
  }
  if (data.indices && data.indices.length > 0) {
    geo.setIndex(data.indices);
  }
  if (data.skinIndices && data.skinIndices.length > 0) {
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(data.skinIndices, 4));
  }
  if (data.skinWeights && data.skinWeights.length > 0) {
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(data.skinWeights, 4));
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export interface BodyProjectSnapshotInput {
  workspace: BodyWorkspaceMode;
  anthropometrics: AnthropometricSpec;
  clip: string;
  wireframe: boolean;
  equippedGarments: readonly EquippedGarmentEntry[];
  wearableAttachments: readonly ParsedWearableAsset[];
  equippedArmoryId: TestWeaponPropId;
  includeBinaryPayloads?: boolean;
}

export function buildBodyProjectDocument(input: BodyProjectSnapshotInput): BodyProjectDocumentV1 {
  const includeBin = input.includeBinaryPayloads ?? true;
  return {
    schemaVersion: BODY_PROJECT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    workspace: input.workspace,
    anthropometrics: structuredClone(input.anthropometrics),
    clip: input.clip,
    wireframe: input.wireframe,
    equippedGarments: input.equippedGarments.map((g) => ({
      id: g.id,
      name: g.name,
      layerIndex: g.layerIndex,
      fabric: g.fabric,
      colorHex: g.colorHex,
      geometry: serializeGarmentGeometry(g.geometry),
    })),
    wearableAttachments: input.wearableAttachments.map((w) => {
      const sampleMatch = SAMPLE_WEARABLE_PRESETS.find((p) => p.fileName === w.fileName);
      return {
        id: w.id,
        name: w.name,
        fileName: w.fileName,
        tag: structuredClone(w.tag),
        ...(sampleMatch ? { samplePresetId: sampleMatch.id } : {}),
        ...(includeBin && !sampleMatch && w.sourceBuffer
          ? { glbBase64: arrayBufferToBase64(w.sourceBuffer) }
          : {}),
      };
    }),
    equippedArmoryId: input.equippedArmoryId,
  };
}

export function serializeBodyProject(doc: BodyProjectDocumentV1): string {
  return JSON.stringify(doc, null, 2);
}

const VALID_WORKSPACES = new Set<BodyWorkspaceMode>(['rig', 'jiggly', 'ik', 'garment', 'arena']);

export function parseBodyProject(raw: string): BodyProjectDocumentV1 {
  const parsed = JSON.parse(raw) as Partial<BodyProjectDocumentV1>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid Kolmo Body project JSON');
  }
  if (parsed.schemaVersion !== BODY_PROJECT_SCHEMA_VERSION) {
    throw new Error(`Unsupported Body project schemaVersion: ${String(parsed.schemaVersion)}`);
  }
  if (!parsed.workspace || !VALID_WORKSPACES.has(parsed.workspace)) {
    throw new Error(`Invalid workspace "${String(parsed.workspace)}" in Body project`);
  }
  if (!parsed.anthropometrics || typeof parsed.anthropometrics.heightM !== 'number') {
    throw new Error('Missing anthropometrics in Body project');
  }
  return {
    schemaVersion: BODY_PROJECT_SCHEMA_VERSION,
    savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    workspace: parsed.workspace,
    anthropometrics: parsed.anthropometrics,
    clip: typeof parsed.clip === 'string' ? parsed.clip : 'Idle_Loop',
    wireframe: Boolean(parsed.wireframe),
    equippedGarments: Array.isArray(parsed.equippedGarments) ? parsed.equippedGarments : [],
    wearableAttachments: Array.isArray(parsed.wearableAttachments) ? parsed.wearableAttachments : [],
    equippedArmoryId: (parsed.equippedArmoryId ?? 'none') as TestWeaponPropId,
  };
}

export function saveBodyProjectToStorage(
  doc: BodyProjectDocumentV1,
  storage: Storage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(BODY_PROJECT_STORAGE_KEY, JSON.stringify(doc));
    return true;
  } catch {
    try {
      const compact: BodyProjectDocumentV1 = {
        ...doc,
        equippedGarments: [],
        wearableAttachments: doc.wearableAttachments.map((w) => ({
          id: w.id,
          name: w.name,
          fileName: w.fileName,
          tag: w.tag,
          ...(w.samplePresetId ? { samplePresetId: w.samplePresetId } : {}),
        })),
      };
      storage.setItem(BODY_PROJECT_STORAGE_KEY, JSON.stringify(compact));
      return true;
    } catch {
      return false;
    }
  }
}

export function loadBodyProjectFromStorage(
  storage: Storage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined
): BodyProjectDocumentV1 | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(BODY_PROJECT_STORAGE_KEY);
    if (!raw) return null;
    return parseBodyProject(raw);
  } catch {
    return null;
  }
}

export async function restoreWearablesFromProject(
  entries: readonly SerializedWearableAttachment[]
): Promise<ParsedWearableAsset[]> {
  const restored: ParsedWearableAsset[] = [];
  for (const item of entries) {
    if (item.samplePresetId) {
      const preset = SAMPLE_WEARABLE_PRESETS.find((p) => p.id === item.samplePresetId);
      if (preset) {
        restored.push(await loadSampleWearablePreset({ ...preset, tag: item.tag }));
        continue;
      }
    }
    if (item.glbBase64) {
      restored.push(await parseWearableGlb(item.fileName, base64ToArrayBuffer(item.glbBase64), item.tag));
    }
  }
  return restored;
}
