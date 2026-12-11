import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, type VRM } from '@pixiv/three-vrm';
import { disposeKhrBundle, loadKhrGlb } from '@khr3/core';
import {
  createAnatomicalScaffold,
  createKolmoProxy,
  exportPersonGLB,
  generatePerson,
  resolvePersonParameters,
} from './people/index';
import { importBodyAsset } from './bodyImporter';
import { gateBodyImportTransform, measureGateAsset, transformAndExportGateAsset } from './assetGate';
import { exportBodyRagdollGlb, exportBodyVrmGlb } from './bodyExporter';
import { assertBakedUnitScale, fitBodySiToHeight } from './anthropometrics';
import { collectArmoryAnchors } from './armoryProps';
import { createBodyFingerPoser } from './fingerPoser';
import { solveTwoBoneIk } from './ikSolver';
import { createSpringBoneSolver } from './springBoneSolver';
import { retargetBvhToBody } from './bvhImporter';
import { applySprayBrushToMask, extractMaskedGarmentFromBody } from './garment/garmentMasker';
import { runLayeredShrinkwrap } from './garment/shrinkwrapSolver';
import { transferSkinWeightsFromBody } from './garment/garmentTransfer';
import { parseWearableGlb } from './wearableImporter';
import {
  BODY_PROJECT_SCHEMA_VERSION,
  BODY_PROJECT_STORAGE_KEY,
  buildBodyProjectDocument,
  deserializeGarmentGeometry,
  loadBodyProjectFromStorage,
  parseBodyProject,
  saveBodyProjectToStorage,
  serializeBodyProject,
  stageAndApplyBodyProject,
} from './bodyProject';
import { useBodyStore } from '../store/useBodyStore';
import type { WeaponIkAnchorId } from '../types/bodySchema';
import { BODY_SOCKET_IDS } from '../types/bodySchema';

// Node polyfills for GLTFLoader embedded texture parsing in headless tests
(globalThis as Record<string, unknown>).self = globalThis;
if (typeof globalThis.createImageBitmap === 'undefined') {
  (globalThis as Record<string, unknown>).createImageBitmap = async () => ({
    width: 512,
    height: 512,
    close: () => {},
  });
}

const DEFAULT_ANTHRO = {
  heightM: 1.75,
  scaleMultiplier: 1.0,
  totalMassKg: 70,
  shoulderScale: 1.0,
  limbThickness: 1.0,
  use2DofGimbals: false,
};

const SYNTHETIC_BVH = `HIERARCHY
ROOT Hips
{
  OFFSET 0.00 95.00 0.00
  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
  JOINT Spine
  {
    OFFSET 0.00 12.00 0.00
    CHANNELS 3 Zrotation Xrotation Yrotation
    JOINT Spine1
    {
      OFFSET 0.00 16.00 0.00
      CHANNELS 3 Zrotation Xrotation Yrotation
      JOINT Neck
      {
        OFFSET 0.00 18.00 0.00
        CHANNELS 3 Zrotation Xrotation Yrotation
        JOINT Head
        {
          OFFSET 0.00 10.00 0.00
          CHANNELS 3 Zrotation Xrotation Yrotation
          End Site
          {
            OFFSET 0.00 14.00 0.00
          }
        }
      }
      JOINT LeftArm
      {
        OFFSET 18.00 14.00 0.00
        CHANNELS 3 Zrotation Xrotation Yrotation
        JOINT LeftForeArm
        {
          OFFSET 26.00 0.00 0.00
          CHANNELS 3 Zrotation Xrotation Yrotation
          End Site
          {
            OFFSET 24.00 0.00 0.00
          }
        }
      }
      JOINT RightArm
      {
        OFFSET -18.00 14.00 0.00
        CHANNELS 3 Zrotation Xrotation Yrotation
        JOINT RightForeArm
        {
          OFFSET -26.00 0.00 0.00
          CHANNELS 3 Zrotation Xrotation Yrotation
          End Site
          {
            OFFSET -24.00 0.00 0.00
          }
        }
      }
    }
  }
  JOINT LeftUpLeg
  {
    OFFSET 10.00 0.00 0.00
    CHANNELS 3 Zrotation Xrotation Yrotation
    JOINT LeftLeg
    {
      OFFSET 0.00 -42.00 0.00
      CHANNELS 3 Zrotation Xrotation Yrotation
      End Site
      {
        OFFSET 0.00 -42.00 0.00
      }
    }
  }
  JOINT RightUpLeg
  {
    OFFSET -10.00 0.00 0.00
    CHANNELS 3 Zrotation Xrotation Yrotation
    JOINT RightLeg
    {
      OFFSET 0.00 -42.00 0.00
      CHANNELS 3 Zrotation Xrotation Yrotation
      End Site
      {
        OFFSET 0.00 -42.00 0.00
      }
    }
  }
}
MOTION
Frames: 3
Frame Time: 0.0333333
0 95 0 0 0 0 0 5 0 0 5 0 0 0 0 0 0 0 0 0 -20 0 15 0 0 0 20 0 -15 0 10 0 0 -15 0 0 -10 0 0 15 0 0
0 96 0 0 0 0 0 10 0 0 10 0 0 0 0 0 0 0 0 0 -30 0 25 0 0 0 30 0 -25 0 20 0 0 -25 0 0 -20 0 0 25 0 0
0 95 0 0 0 0 0 5 0 0 5 0 0 0 0 0 0 0 0 0 -20 0 15 0 0 0 20 0 -15 0 10 0 0 -15 0 0 -10 0 0 15 0 0
`;

describe('Kolmo Body Workbench multi-subsystem regression suite', () => {
  it('1) builds watertight Kolmo topology and imports Kolmo Female/Male GLBs with NearestFilter + 52+ MPFB bones', async () => {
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
    assert.equal([...edgeCounts.values()].filter((c) => c !== 2).length, 0);
    for (const [dkey, count] of dirCounts) {
      const [a, b] = dkey.split('->');
      assert.equal(count, 1);
      assert.equal(dirCounts.get(`${b}->${a}`), 1);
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
      assert.ok(ws.distanceTo(new THREE.Vector3(1, 1, 1)) < 1e-4);
    }
    person.dispose();

    for (const [file, minH, maxH] of [
      ['kolmo-female-tpose.glb', 1.65, 1.75],
      ['kolmo-male-tpose.glb', 1.78, 1.88],
    ] as const) {
      const glbPath = path.join(process.cwd(), 'public/models/kolmo', file);
      const buf = fs.readFileSync(glbPath).buffer;
      const rig = await importBodyAsset(file, buf, DEFAULT_ANTHRO);
      assert.ok(rig.anthropometrics.heightM >= minH && rig.anthropometrics.heightM <= maxH);
      assert.ok(Object.keys(rig.bones).length >= 52, `Expected >=52 mapped MPFB bones on ${file}`);

      let foundNearest = false;
      rig.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          const std = mat as THREE.MeshStandardMaterial;
          if (std.map && std.map.magFilter === THREE.NearestFilter) foundNearest = true;
        }
      });
      assert.equal(foundNearest, true, `Expected THREE.NearestFilter albedo on ${file}`);
      rig.dispose();
    }
  });

  it('2) exports valid VRM 1.0 GLB with VRMC_springBone and steps dynamic SpringBone solver without NaNs', async () => {
    const person = generatePerson({ heightM: 1.75 });
    const glb = await exportPersonGLB(person);
    person.dispose();

    const rig = await importBodyAsset('KolmoVrmSpring.glb', glb, DEFAULT_ANTHRO);
    // Attach a 3-bone hair/cape spring chain under head
    const head = rig.bones.head!;
    const sb0 = new THREE.Bone();
    sb0.name = 'SpringHair_0';
    sb0.position.set(0, 0.05, -0.06);
    const sb1 = new THREE.Bone();
    sb1.name = 'SpringHair_1';
    sb1.position.set(0, -0.11, -0.02);
    const sb2 = new THREE.Bone();
    sb2.name = 'SpringHair_2';
    sb2.position.set(0, -0.11, -0.01);
    sb0.add(sb1);
    sb1.add(sb2);
    head.add(sb0);
    rig.root.updateMatrixWorld(true);

    rig.springChains.push({
      id: 'test_hair_chain',
      name: 'HairTail',
      colliderIds: ['col_head', 'col_chest'],
      joints: [
        { boneName: 'SpringHair_0', hitRadius: 0.02, stiffness: 1.1, dragForce: 0.35, gravityPower: 0.4, gravityDir: [0, -1, 0] },
        { boneName: 'SpringHair_1', hitRadius: 0.02, stiffness: 0.9, dragForce: 0.35, gravityPower: 0.5, gravityDir: [0, -1, 0] },
        { boneName: 'SpringHair_2', hitRadius: 0.015, stiffness: 0.7, dragForce: 0.35, gravityPower: 0.6, gravityDir: [0, -1, 0] },
      ],
    });

    const { buffer, validation } = await exportBodyVrmGlb(rig);
    assert.equal(validation.valid, true, validation.errors.join('; '));
    assert.equal(validation.clipCount, 7);
    assert.ok(validation.springChainCount >= 2);

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const parsed = await loader.parseAsync(buffer.slice(0), '');
    const vrm = parsed.userData?.vrm as VRM | undefined;
    assert.ok(vrm?.humanoid);

    const solver = createSpringBoneSolver(rig.root, rig.springChains, rig.springColliders);
    solver.injectImpulse(new THREE.Vector3(0.45, 0.1, -0.35));
    for (let i = 0; i < 30; i++) {
      solver.step(1 / 60, {
        enabled: true,
        stiffnessMul: 1,
        dragMul: 1,
        gravityMul: 1,
        windVec: new THREE.Vector3(0.2, 0, -0.3),
      });
    }
    const stats = solver.getStats();
    assert.equal(stats.hasNaN, false);
    assert.ok(stats.maxDeflectionDeg > 0.1, `Expected spring deflection, got ${stats.maxDeflectionDeg}`);

    rig.dispose();
  });

  it('3) retargets BVH humanoid motion clips cleanly via retargetBvhToBody', async () => {
    const person = generatePerson({ heightM: 1.75 });
    const glb = await exportPersonGLB(person);
    person.dispose();

    const rig = await importBodyAsset('KolmoBvhTarget.glb', glb, DEFAULT_ANTHRO);
    const retargeted = retargetBvhToBody('walk_test.bvh', SYNTHETIC_BVH, rig);
    assert.equal(retargeted.clip.name, 'walk_test');
    assert.ok(retargeted.mappedBoneCount >= 6, `Expected >=6 retargeted bones, got ${retargeted.mappedBoneCount}`);
    assert.ok(retargeted.clip.tracks.length >= 6);
    rig.dispose();
  });

  it('4) extracts/shrinkwraps/transfers 4-bone weights and preserves Wardrobe_* meshes in clothed Ragdoll GLB', async () => {
    const person = generatePerson({ heightM: 1.75 });
    const glb = await exportPersonGLB(person);
    person.dispose();

    const rig = await importBodyAsset('KolmoGarmentRagdoll.glb', glb, DEFAULT_ANTHRO);
    const bodyPos = rig.skinnedMesh.geometry.getAttribute('position');
    const mask = new Float32Array(bodyPos.count);

    // Spray-paint chest region around y = 1.25 m
    const changed = applySprayBrushToMask(
      rig.skinnedMesh.geometry,
      mask,
      new THREE.Vector3(0, 1.25, 0.1),
      0.22,
      false,
      true,
      rig.skinnedMesh
    );
    assert.ok(changed > 10, `Expected painted vertices > 10, got ${changed}`);

    const extracted = extractMaskedGarmentFromBody(rig.skinnedMesh.geometry, mask, 8);
    assert.ok(extracted, 'Expected extracted garment geometry');
    const shrinkRes = runLayeredShrinkwrap(extracted, rig.skinnedMesh.geometry, {
      layerIndex: 1,
      fabric: 'jacket',
      shrinkRatio: 0.92,
      gravityDrape: false,
      iterations: 4,
    });
    assert.ok(shrinkRes.vertexCount > 0);
    transferSkinWeightsFromBody(extracted, rig.skinnedMesh, 'exclude-all-arms');

    const wgtAttr = extracted.getAttribute('skinWeight');
    assert.ok(wgtAttr);
    for (let i = 0; i < Math.min(20, wgtAttr.count); i++) {
      const sum = wgtAttr.getX(i) + wgtAttr.getY(i) + wgtAttr.getZ(i) + wgtAttr.getW(i);
      assert.ok(Math.abs(sum - 1) < 1e-3, `Expected normalized 4-bone weights, got sum=${sum}`);
    }

    const wardrobeGroup = new THREE.Group();
    wardrobeGroup.name = 'EquippedWardrobe';
    const garmentMesh = new THREE.SkinnedMesh(
      extracted,
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    garmentMesh.name = 'Wardrobe_L1_jacket';
    rig.root.updateMatrixWorld(true);
    garmentMesh.bind(rig.skeleton, rig.root.matrixWorld);
    wardrobeGroup.add(garmentMesh);
    rig.root.add(wardrobeGroup);

    const { buffer, validation } = await exportBodyRagdollGlb(rig);
    assert.equal(validation.valid, true, validation.errors.join('; '));
    assert.equal(validation.bodyCount, 13);
    assert.equal(validation.jointCount, 12);

    const bundle = await loadKhrGlb(buffer.slice(0));
    assert.equal(bundle.bodies.length, 13);
    const wardrobeNodes: string[] = [];
    bundle.scene.traverse((obj) => {
      if (obj.name.startsWith('Wardrobe_')) wardrobeNodes.push(obj.name);
    });
    assert.ok(wardrobeNodes.length > 0, 'Expected Wardrobe_* child meshes on reloaded KHR ragdoll bundle');

    disposeKhrBundle(bundle);
    extracted.dispose();
    (garmentMesh.material as THREE.Material).dispose();
    rig.dispose();
  });

  it('5) solves 2-bone analytical IK, aligns MELEE 10-finger (IK_Pinky_*) sockets, and keeps Ecctrl capsule SI constants', () => {
    const person = generatePerson({ heightM: 1.75 });
    const boneMap: Record<string, THREE.Bone> = {};
    person.root.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) boneMap[obj.name] = obj as THREE.Bone;
    });

    // Analytical 2-bone IK reach test on right arm
    const targetPos = new THREE.Vector3(-0.35, 1.18, 0.28);
    const polePos = new THREE.Vector3(-0.4, 1.0, -0.2);
    const reachErr = solveTwoBoneIk(
      boneMap.rightUpperArm,
      boneMap.rightLowerArm,
      boneMap.rightHand,
      targetPos,
      polePos,
      1.0
    );
    assert.ok(reachErr < 0.02, `Expected analytical 2-bone IK error < 0.02m, got ${reachErr}`);

    // MELEE canonical IK_Palm_Secondary + Socket_Grip_Offhand_L + IK_Pinky_* + legacy IK_Little_* alias
    const meleeProp = new THREE.Group();
    const mkAnchor = (name: WeaponIkAnchorId, x: number, y: number, z: number, socketId?: string) => {
      const n = new THREE.Object3D();
      n.name = name;
      if (socketId) n.userData.socketId = socketId;
      n.position.set(x, y, z);
      meleeProp.add(n);
      return n;
    };

    mkAnchor('Socket_Grip_R', 0, 0, 0, 'grip_primary');
    mkAnchor('IK_Palm_Secondary', 0, 0.25, 0, 'grip_secondary');
    mkAnchor('Socket_Grip_Offhand_L', 0, 0.25, 0);

    const fingerSocketNames: WeaponIkAnchorId[] = [
      'IK_Thumb_Primary',
      'IK_Index_Primary',
      'IK_Middle_Primary',
      'IK_Ring_Primary',
      'IK_Pinky_Primary',
      'IK_Thumb_Secondary',
      'IK_Index_Secondary',
      'IK_Middle_Secondary',
      'IK_Ring_Secondary',
      'IK_Pinky_Secondary',
    ];

    const rHandPos = boneMap.rightHand.getWorldPosition(new THREE.Vector3());
    const lHandPos = boneMap.leftHand.getWorldPosition(new THREE.Vector3());
    for (const name of fingerSocketNames) {
      const isPrimary = name.endsWith('_Primary');
      const base = isPrimary ? rHandPos : lHandPos;
      mkAnchor(name, base.x + (isPrimary ? -0.05 : 0.05), base.y - 0.06, base.z + 0.02);
    }
    meleeProp.updateMatrixWorld(true);

    const anchors = collectArmoryAnchors(meleeProp);
    assert.ok(anchors.IK_Palm_Primary);
    assert.ok(anchors.IK_Palm_Secondary);
    assert.ok(anchors.Socket_Grip_Offhand_L);
    assert.equal(anchors.IK_Palm_Forend, anchors.IK_Palm_Secondary);
    for (const name of fingerSocketNames) {
      assert.ok(anchors[name], `Missing MELEE finger contact socket ${name}`);
    }

    const poser = createBodyFingerPoser(boneMap);
    const beforePinky = boneMap.rightLittleDistal
      .getWorldPosition(new THREE.Vector3())
      .distanceTo(anchors.IK_Pinky_Primary!.getWorldPosition(new THREE.Vector3()));
    poser.apply('pistol_grip', 0.4, 1.0, anchors);
    boneMap.rightHand.updateMatrixWorld(true);
    const afterPinky = boneMap.rightLittleDistal
      .getWorldPosition(new THREE.Vector3())
      .distanceTo(anchors.IK_Pinky_Primary!.getWorldPosition(new THREE.Vector3()));
    assert.ok(afterPinky < beforePinky, `Expected Pinky alignment (${afterPinky} < ${beforePinky})`);

    // Verify bidirectional IK_Pinky_* <-> IK_Little_* alias works in both directions
    const legacyGroup = new THREE.Group();
    const legacyLittle = new THREE.Object3D();
    legacyLittle.name = 'IK_Little_Primary';
    legacyGroup.add(legacyLittle);
    const legacyAnchors = collectArmoryAnchors(legacyGroup);
    assert.equal(legacyAnchors.IK_Pinky_Primary, legacyLittle);
    assert.equal(legacyAnchors.IK_Little_Primary, legacyLittle);

    const canonicalGroup = new THREE.Group();
    const canonicalPinky = new THREE.Object3D();
    canonicalPinky.name = 'IK_Pinky_Primary';
    const canonicalPinkySec = new THREE.Object3D();
    canonicalPinkySec.name = 'IK_Pinky_Secondary';
    canonicalGroup.add(canonicalPinky, canonicalPinkySec);
    const canonicalAnchors = collectArmoryAnchors(canonicalGroup);
    assert.equal(canonicalAnchors.IK_Pinky_Primary, canonicalPinky);
    assert.equal(canonicalAnchors.IK_Little_Primary, canonicalPinky);
    assert.equal(canonicalAnchors.IK_Pinky_Secondary, canonicalPinkySec);
    assert.equal(canonicalAnchors.IK_Little_Secondary, canonicalPinkySec);

    for (const h of [1.35, 1.75, 2.15]) {
      const si = fitBodySiToHeight(h);
      assert.equal(si.capsuleRadius, 0.3);
      assert.equal(si.floatHeight, 0.15);
      assert.ok(Math.abs(si.capsuleHalfHeight - Math.max(0.15, (h - 0.75) * 0.5)) < 1e-6);
    }

    person.dispose();
  });

  it('fits the selected axis after rotation and leaves the source mesh unchanged', async () => {
    const scene = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.5), new THREE.MeshStandardMaterial());
    scene.add(mesh);
    const asset = {
      fileName: 'fixture.glb', scene, animations: [], bounds: measureGateAsset(scene),
      suggestedKind: 'character' as const,
    };
    const config = {
      kind: 'character' as const, rotation: new THREE.Euler(0, 0, Math.PI / 2),
      sizeAxis: 'y' as const, targetDimensionM: 2,
    };
    assert.ok(Math.abs(gateBodyImportTransform(asset, config).scale - 2) < 1e-6);
    const glb = await transformAndExportGateAsset(asset, config);
    const result = await new GLTFLoader().parseAsync(glb, '');
    assert.ok(Math.abs(measureGateAsset(result.scene).heightM - 2) < 1e-6);
    assert.deepEqual(measureGateAsset(scene), asset.bounds);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it('6) round-trips BodyProjectDocumentV2 losslessly, rejects malformed geometry, preserves prior storage on error, and rolls back atomically', async () => {
    const person = generatePerson({ heightM: 1.75 });
    const personGlb = await exportPersonGLB(person);
    person.dispose();

    // Custom wearable GLB
    const wearableGroup = new THREE.Group();
    const wearableMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.12, 0.12),
      new THREE.MeshStandardMaterial({ color: 0xf97316 })
    );
    wearableGroup.add(wearableMesh);
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const wearableGlb = (await new GLTFExporter().parseAsync(wearableGroup, { binary: true })) as ArrayBuffer;
    const customWearable = await parseWearableGlb('custom_pack.glb', wearableGlb);

    const geo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const weaponGroup = new THREE.Group();
    const weaponBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.75, 0.02),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8 })
    );
    const palmNode = new THREE.Object3D();
    palmNode.name = 'IK_Palm_Primary';
    weaponGroup.add(weaponBlade, palmNode);
    const customWeaponGlb = (await new GLTFExporter().parseAsync(weaponGroup, { binary: true })) as ArrayBuffer;

    const doc = buildBodyProjectDocument({
      workspace: 'garment',
      anthropometrics: { ...DEFAULT_ANTHRO, heightM: 1.82, totalMassKg: 76 },
      clip: 'Walk_Loop',
      wireframe: true,
      uploadedBody: {
        name: 'custom_actor.glb',
        ext: 'glb',
        buffer: personGlb,
        uploadedAt: Date.now(),
        transform: { rotation: [0, 0.25, 0], scale: 1 },
        motions: [{ fileName: 'pirouette.bvh', text: fs.readFileSync('public/models/pirouette.bvh', 'utf8') }],
      },
      uploadedWeapon: {
        name: 'custom_katana.glb',
        buffer: customWeaponGlb,
        uploadedAt: Date.now(),
      },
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
      wearableAttachments: [customWearable],
      equippedArmoryId: 'custom-glb',
      includeBinaryPayloads: true,
    });

    assert.equal(doc.schemaVersion, BODY_PROJECT_SCHEMA_VERSION);
    assert.equal(doc.bodySource?.kind, 'uploaded-glb');
    assert.equal(doc.uploadedWeapon?.fileName, 'custom_katana.glb');
    assert.ok(doc.wearableAttachments[0].glbBase64);

    const raw = serializeBodyProject(doc);
    const parsed = parseBodyProject(raw);
    assert.equal(parsed.schemaVersion, 2);
    assert.equal(parsed.bodySource?.kind, 'uploaded-glb');
    assert.deepEqual(parsed.bodySource, doc.bodySource);
    assert.equal(parsed.uploadedWeapon?.fileName, 'custom_katana.glb');
    assert.ok(parsed.wearableAttachments[0].glbBase64);

    // V2-without-uploadedWeapon migrates cleanly to uploadedWeapon === null
    const { uploadedWeapon: _omittedWeapon, ...v2WithoutWeapon } = parsed;
    const migratedV2NoWeapon = parseBodyProject(JSON.stringify(v2WithoutWeapon));
    assert.equal(migratedV2NoWeapon.uploadedWeapon, null);

    // V1 migration
    const v1Raw = JSON.stringify({
      schemaVersion: 1,
      savedAt: '2026-12-05T00:00:00.000Z',
      workspace: 'ik',
      anthropometrics: DEFAULT_ANTHRO,
      clip: 'Idle_Loop',
      wireframe: false,
      equippedGarments: [],
      wearableAttachments: [],
      equippedArmoryId: 'smg',
    });
    const migrated = parseBodyProject(v1Raw);
    assert.equal(migrated.schemaVersion, 2);
    assert.equal(migrated.bodySource, null);

    // Deep validation rejections
    assert.throws(() =>
      parseBodyProject(JSON.stringify({ ...parsed, anthropometrics: { ...DEFAULT_ANTHRO, heightM: 99 } }))
    );
    assert.throws(() =>
      parseBodyProject(
        JSON.stringify({
          ...parsed,
          equippedGarments: [{ ...parsed.equippedGarments[0], geometry: { positions: [0, 1] } }],
        })
      )
    );
    assert.throws(() =>
      parseBodyProject(
        JSON.stringify({
          ...parsed,
          equippedGarments: [
            {
              ...parsed.equippedGarments[0],
              geometry: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 999] },
            },
          ],
        })
      )
    );
    assert.throws(() =>
      parseBodyProject(
        JSON.stringify({
          ...parsed,
          equippedGarments: [
            {
              ...parsed.equippedGarments[0],
              geometry: {
                positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
                skinIndices: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
              },
            },
          ],
        })
      )
    );

    // Non-destructive storage failure preserves prior valid saved value untouched
    const storeMap = new Map<string, string>();
    let failQuota = false;
    const mockStorage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (failQuota) throw new Error('QuotaExceededError');
        storeMap.set(k, v);
      },
    } as unknown as Storage;

    const okSave = saveBodyProjectToStorage(doc, mockStorage);
    assert.equal(okSave.ok, true);
    const priorSnapshot = storeMap.get(BODY_PROJECT_STORAGE_KEY);
    assert.ok(priorSnapshot);

    failQuota = true;
    const failedSave = saveBodyProjectToStorage(
      { ...doc, workspace: 'arena' },
      mockStorage
    );
    assert.equal(failedSave.ok, false);
    assert.equal(storeMap.get(BODY_PROJECT_STORAGE_KEY), priorSnapshot);

    // Atomic stage-then-commit rollback check
    useBodyStore.getState().setWorkspace('rig');
    useBodyStore.getState().setWeaponProp('pistol');
    const prevGarmentGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    useBodyStore.getState().equipGarmentLayer({
      id: 'existing_eq',
      name: 'ExistingLayer',
      layerIndex: 0,
      fabric: 'cotton',
      colorHex: '#ffffff',
      geometry: prevGarmentGeo,
    });

    await assert.rejects(
      () =>
        stageAndApplyBodyProject(parsed, useBodyStore, {
          restoreWearables: async () => {
            throw new Error('Simulated corrupt wearable GLB');
          },
        }),
      /Simulated corrupt wearable GLB/
    );
    // Live store state remains completely intact after failed restore
    assert.equal(useBodyStore.getState().workspace, 'rig');
    assert.equal(useBodyStore.getState().weaponProp, 'pistol');
    assert.equal(useBodyStore.getState().equippedGarments.length, 1);
    assert.equal(useBodyStore.getState().equippedGarments[0].id, 'existing_eq');

    // Successful atomic restore commits cleanly (including uploadedWeapon byte-for-byte)
    await stageAndApplyBodyProject(parsed, useBodyStore);
    assert.equal(useBodyStore.getState().workspace, 'garment');
    assert.equal(useBodyStore.getState().weaponProp, 'custom-glb');
    assert.equal(useBodyStore.getState().equippedGarments.length, 1);
    assert.equal(useBodyStore.getState().wearableAttachments.length, 1);
    assert.equal(useBodyStore.getState().uploadedBody?.name, 'custom_actor.glb');
    assert.equal(useBodyStore.getState().uploadedWeapon?.name, 'custom_katana.glb');
    assert.deepEqual(
      new Uint8Array(useBodyStore.getState().uploadedWeapon!.buffer),
      new Uint8Array(customWeaponGlb)
    );

    // Mid-commit throw in custom ProjectApplyTarget (4th mutation: equipGarmentLayer) rolls back completely + disposes staged geometries
    let disposedStagedCount = 0;
    const origDispose = THREE.BufferGeometry.prototype.dispose;
    THREE.BufferGeometry.prototype.dispose = function patchedDispose(this: THREE.BufferGeometry) {
      disposedStagedCount++;
      return origDispose.call(this);
    };
    try {
      const baseState = useBodyStore.getState();
      let equipCalls = 0;
      const throwingAdapter = {
        setState: useBodyStore.setState,
        getState: () => {
          const s = useBodyStore.getState();
          return {
            workspace: s.workspace,
            anthropometrics: s.anthropometrics,
            previewClip: s.previewClip,
            wireframe: s.wireframe,
            weaponProp: s.weaponProp,
            equippedGarments: s.equippedGarments,
            wearableAttachments: s.wearableAttachments,
            uploadedBody: s.uploadedBody,
            uploadedWeapon: s.uploadedWeapon,
            setWorkspace: s.setWorkspace,
            patchAnthropometrics: s.patchAnthropometrics,
            setPreviewClip: s.setPreviewClip,
            toggleFlag: s.toggleFlag,
            setWeaponProp: s.setWeaponProp,
            clearEquippedGarments: s.clearEquippedGarments,
            equipGarmentLayer: () => {
              equipCalls++;
              throw new Error('Mid-commit equipGarmentLayer failure');
            },
            setWearableAttachments: s.setWearableAttachments,
            setUploadedBody: s.setUploadedBody,
            setUploadedWeapon: s.setUploadedWeapon,
          };
        },
      };
      const beforeWorkspace = baseState.workspace;
      const beforeWeapon = baseState.weaponProp;
      const beforeGarmentIds = baseState.equippedGarments.map((g) => g.id);
      disposedStagedCount = 0;
      await assert.rejects(
        () =>
          stageAndApplyBodyProject(
            { ...parsed, workspace: 'arena', equippedArmoryId: 'rpg' },
            throwingAdapter,
            {
              validateBodyBuffer: async () => {},
              validateWeaponBuffer: async () => {},
            }
          ),
        /Mid-commit equipGarmentLayer failure/
      );
      assert.equal(equipCalls, 1);
      assert.equal(useBodyStore.getState().workspace, beforeWorkspace);
      assert.equal(useBodyStore.getState().weaponProp, beforeWeapon);
      assert.deepEqual(useBodyStore.getState().equippedGarments.map((g) => g.id), beforeGarmentIds);
      assert.ok(disposedStagedCount >= 1, 'Expected staged garment geometry to be disposed on rollback');
    } finally {
      THREE.BufferGeometry.prototype.dispose = origDispose;
    }

    // Restoring a procedural-mannequin project (bodySource === null, uploadedWeapon === null) over an active
    // custom body + weapon must clear BOTH uploadedBody and uploadedWeapon back to null.
    await stageAndApplyBodyProject(migrated, useBodyStore);
    assert.equal(useBodyStore.getState().uploadedBody, null);
    assert.equal(useBodyStore.getState().uploadedWeapon, null);
    assert.equal(useBodyStore.getState().weaponProp, 'smg');

    const restoredGeo = deserializeGarmentGeometry(parsed.equippedGarments[0].geometry);
    assert.equal(restoredGeo.getAttribute('position').count, geo.getAttribute('position').count);
    assert.ok(loadBodyProjectFromStorage(mockStorage));

    restoredGeo.dispose();
    geo.dispose();
    customWearable.dispose();
    useBodyStore.getState().clearEquippedGarments();
    useBodyStore.getState().clearWearableAttachments();
    useBodyStore.getState().setUploadedBody(null);
    useBodyStore.getState().setUploadedWeapon(null);
    (weaponBlade.material as THREE.Material).dispose();
    weaponBlade.geometry.dispose();
    (wearableMesh.material as THREE.Material).dispose();
    wearableMesh.geometry.dispose();
  });
});
