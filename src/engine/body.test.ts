import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { disposeKhrBundle, loadKhrGlb } from '@khr3/core';
import {
  createAnatomicalScaffold,
  createKolmoProxy,
  exportPersonGLB,
  generatePerson,
  resolvePersonParameters,
} from './people/index';
import { importBodyAsset } from './bodyImporter';
import { exportBodyRagdollGlb } from './bodyExporter';
import { assertBakedUnitScale, fitBodySiToHeight } from './anthropometrics';
import { collectArmoryAnchors } from './armoryProps';
import { createBodyFingerPoser } from './fingerPoser';
import {
  BODY_PROJECT_SCHEMA_VERSION,
  BODY_PROJECT_STORAGE_KEY,
  buildBodyProjectDocument,
  deserializeGarmentGeometry,
  loadBodyProjectFromStorage,
  parseBodyProject,
  saveBodyProjectToStorage,
  serializeBodyProject,
} from './bodyProject';
import type { WeaponIkAnchorId } from '../types/bodySchema';
import { BODY_SOCKET_IDS } from '../types/bodySchema';

const DEFAULT_ANTHRO = {
  heightM: 1.75,
  scaleMultiplier: 1.0,
  totalMassKg: 70,
  shoulderScale: 1.0,
  limbThickness: 1.0,
  use2DofGimbals: false,
};

describe('Kolmo Body Workbench regression suite', () => {
  it('createAnatomicalScaffold & createKolmoProxy have 0 open/non-manifold edges and unit-scale sockets', () => {
    const scaffold = createAnatomicalScaffold(resolvePersonParameters());
    const idx = scaffold.getIndex();
    assert.ok(idx && idx.count > 0);

    const edgeCounts = new Map<string, number>();
    const dirCounts = new Map<string, number>();
    for (let i = 0; i < idx.count; i += 3) {
      const tri = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      for (let e = 0; e < 3; e++) {
        const a = tri[e];
        const b = tri[(e + 1) % 3];
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
        const dkey = `${a}->${b}`;
        dirCounts.set(dkey, (dirCounts.get(dkey) ?? 0) + 1);
      }
    }

    const openOrNonManifold = [...edgeCounts.values()].filter((count) => count !== 2);
    assert.equal(openOrNonManifold.length, 0, 'Expected 0 open or non-manifold edges on scaffold');

    for (const [dkey, count] of dirCounts) {
      const [a, b] = dkey.split('->');
      assert.equal(count, 1);
      assert.equal(dirCounts.get(`${b}->${a}`), 1, `Winding mismatch on edge ${dkey}`);
    }

    const proxy = createKolmoProxy(resolvePersonParameters());
    assert.ok((proxy.getIndex()?.count ?? 0) > 0);
    proxy.dispose();
    scaffold.dispose();

    const person = generatePerson({ heightM: 1.75 });
    assert.deepEqual(assertBakedUnitScale(person.root), []);
    for (const sid of BODY_SOCKET_IDS) {
      const sock = person.root.getObjectByName(sid);
      assert.ok(sock, `Missing socket ${sid}`);
      const ws = sock.getWorldScale(new THREE.Vector3());
      assert.ok(ws.distanceTo(new THREE.Vector3(1, 1, 1)) < 1e-4, `Non-unit world scale on ${sid}`);
    }
    person.dispose();
  });

  it('collects MELEE IK_Palm_Secondary, Socket_Grip_Offhand_L, and 10 finger-contact sockets and aligns fingers', () => {
    const person = generatePerson({ heightM: 1.75 });
    const boneMap: Record<string, THREE.Bone> = {};
    person.root.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) boneMap[obj.name] = obj as THREE.Bone;
    });

    const meleeProp = new THREE.Group();
    const mkAnchor = (name: WeaponIkAnchorId, x: number, y: number, z: number) => {
      const n = new THREE.Object3D();
      n.name = name;
      n.position.set(x, y, z);
      meleeProp.add(n);
      return n;
    };

    mkAnchor('Socket_Grip_R', 0, 0, 0);
    mkAnchor('IK_Palm_Secondary', 0, 0.25, 0);
    mkAnchor('Socket_Grip_Offhand_L', 0, 0.25, 0);

    const fingerSocketNames: WeaponIkAnchorId[] = [
      'IK_Thumb_Primary',
      'IK_Index_Primary',
      'IK_Middle_Primary',
      'IK_Ring_Primary',
      'IK_Little_Primary',
      'IK_Thumb_Secondary',
      'IK_Index_Secondary',
      'IK_Middle_Secondary',
      'IK_Ring_Secondary',
      'IK_Little_Secondary',
    ];

    const rHandPos = boneMap.rightHand.getWorldPosition(new THREE.Vector3());
    const lHandPos = boneMap.leftHand.getWorldPosition(new THREE.Vector3());
    for (const name of fingerSocketNames) {
      const isPrimary = name.endsWith('_Primary');
      const base = isPrimary ? rHandPos : lHandPos;
      // Target curled inward (-Y) relative to extended palm
      mkAnchor(name, base.x + (isPrimary ? -0.05 : 0.05), base.y - 0.06, base.z + 0.02);
    }
    meleeProp.updateMatrixWorld(true);

    const anchors = collectArmoryAnchors(meleeProp);
    assert.ok(anchors.IK_Palm_Primary, 'Socket_Grip_R should map to IK_Palm_Primary');
    assert.ok(anchors.IK_Palm_Secondary, 'IK_Palm_Secondary should be collected');
    assert.ok(anchors.Socket_Grip_Offhand_L, 'Socket_Grip_Offhand_L should be collected');
    assert.equal(anchors.IK_Palm_Forend, anchors.IK_Palm_Secondary);
    for (const name of fingerSocketNames) {
      assert.ok(anchors[name], `Missing finger contact socket ${name}`);
    }

    const poser = createBodyFingerPoser(boneMap);
    const beforeDist = boneMap.rightIndexDistal
      .getWorldPosition(new THREE.Vector3())
      .distanceTo(anchors.IK_Index_Primary!.getWorldPosition(new THREE.Vector3()));
    poser.apply('pistol_grip', 0.4, 1.0, anchors);
    boneMap.rightHand.updateMatrixWorld(true);
    const afterDist = boneMap.rightIndexDistal
      .getWorldPosition(new THREE.Vector3())
      .distanceTo(anchors.IK_Index_Primary!.getWorldPosition(new THREE.Vector3()));

    assert.ok(afterDist < beforeDist, `Expected finger alignment to move distal tip closer (${afterDist} < ${beforeDist})`);
    person.dispose();
  });

  it('round-trips a clothed body + garment through exportBodyRagdollGlb and loadKhrGlb', async () => {
    const person = generatePerson({ heightM: 1.75 });
    const glb = await exportPersonGLB(person);
    person.dispose();

    const rig = await importBodyAsset('KolmoClothedTest.glb', glb, DEFAULT_ANTHRO);

    // Mount a skinned garment mesh onto rig.root
    const garmentGeo = new THREE.BoxGeometry(0.32, 0.42, 0.22);
    const vCount = garmentGeo.getAttribute('position').count;
    const chestIdx = rig.skeleton.bones.indexOf(rig.bones.chest!);
    assert.ok(chestIdx >= 0);
    const skinIdx = new Uint16Array(vCount * 4);
    const skinWgt = new Float32Array(vCount * 4);
    for (let i = 0; i < vCount; i++) {
      skinIdx[i * 4] = chestIdx;
      skinWgt[i * 4] = 1;
    }
    garmentGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
    garmentGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWgt, 4));
    garmentGeo.translate(0, 1.15, 0);
    const garmentMesh = new THREE.SkinnedMesh(
      garmentGeo,
      new THREE.MeshStandardMaterial({ color: 0x38bdf8 })
    );
    garmentMesh.name = 'Wardrobe_L1_jacket';
    rig.root.updateMatrixWorld(true);
    garmentMesh.bind(rig.skeleton, rig.root.matrixWorld);
    rig.root.add(garmentMesh);

    const { buffer, validation } = await exportBodyRagdollGlb(rig);
    assert.equal(validation.valid, true, validation.errors.join('; '));
    assert.equal(validation.bodyCount, 13);
    assert.equal(validation.jointCount, 12);

    const bundle = await loadKhrGlb(buffer.slice(0));
    assert.equal(bundle.bodies.length, 13);
    const torsoMesh = bundle.scene.getObjectByName('Ragdoll_Torso_Mesh') as THREE.Mesh | undefined;
    assert.ok(torsoMesh && torsoMesh.geometry.getAttribute('position').count > 0);

    disposeKhrBundle(bundle);
    garmentGeo.dispose();
    (garmentMesh.material as THREE.Material).dispose();
    rig.dispose();
  });

  it('persists and restores BodyProjectDocumentV1 via JSON and localStorage', () => {
    const geo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const doc = buildBodyProjectDocument({
      workspace: 'garment',
      anthropometrics: { ...DEFAULT_ANTHRO, heightM: 1.82, totalMassKg: 76 },
      clip: 'Walk_Loop',
      wireframe: true,
      equippedGarments: [
        {
          id: 'eq_1',
          name: 'L1_denim',
          layerIndex: 1,
          fabric: 'denim',
          colorHex: '#334155',
          geometry: geo,
        },
      ],
      wearableAttachments: [],
      equippedArmoryId: 'shotgun',
    });

    assert.equal(doc.schemaVersion, BODY_PROJECT_SCHEMA_VERSION);
    const raw = serializeBodyProject(doc);
    const parsed = parseBodyProject(raw);
    assert.equal(parsed.workspace, 'garment');
    assert.equal(parsed.anthropometrics.heightM, 1.82);
    assert.equal(parsed.clip, 'Walk_Loop');
    assert.equal(parsed.wireframe, true);
    assert.equal(parsed.equippedArmoryId, 'shotgun');
    assert.equal(parsed.equippedGarments.length, 1);

    const restoredGeo = deserializeGarmentGeometry(parsed.equippedGarments[0].geometry);
    assert.equal(restoredGeo.getAttribute('position').count, geo.getAttribute('position').count);
    restoredGeo.dispose();
    geo.dispose();

    const storeMap = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, v);
      },
    } as unknown as Storage;

    assert.equal(saveBodyProjectToStorage(doc, mockStorage), true);
    assert.ok(storeMap.has(BODY_PROJECT_STORAGE_KEY));
    const reloaded = loadBodyProjectFromStorage(mockStorage);
    assert.ok(reloaded);
    assert.equal(reloaded.schemaVersion, 1);
    assert.equal(reloaded.equippedArmoryId, 'shotgun');
  });

  it('keeps Ecctrl capsuleRadius (0.30) and floatHeight (0.15) fixed across heights', () => {
    for (const h of [1.35, 1.75, 2.15]) {
      const si = fitBodySiToHeight(h);
      assert.equal(si.capsuleRadius, 0.3);
      assert.equal(si.floatHeight, 0.15);
      assert.ok(Math.abs(si.capsuleHalfHeight - Math.max(0.15, (h - 0.75) * 0.5)) < 1e-6);
    }
  });
});
