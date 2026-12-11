import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Bounds, Bvh, Grid, OrbitControls, useBounds } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { BuiltBodyRig, GarmentMetadata, GarmentPresetActionId } from '../types/bodySchema';
import { SceneLighting } from './SceneLighting';
import { SceneAssets } from './SceneAssets';
import { LiveRagdollStage } from './LiveRagdollStage';
import { useBodyStore } from '../store/useBodyStore';
import { disposeKhrBundle, loadKhrGlb, type KhrAssetBundle } from '@khr3/core';
import { exportBodyRagdollGlb, triggerBinaryDownload } from '../engine/bodyExporter';
import {
  applySprayBrushToMask,
  buildAnatomicalGarmentBase,
  extractMaskedGarmentFromBody,
} from '../engine/garment/garmentMasker';
import {
  buildPolygonQuadPatch,
  decimateGarmentForGameLod,
  QuadMesh,
  quadMeshToBufferGeometry,
  solidifyGarmentGeometry,
  subdivideQuadMeshToTarget,
} from '../engine/garment/quadSubdivider';
import {
  FABRIC_BEND_STIFFNESS,
  LAYER_CLEARANCE_MM,
  runLayeredShrinkwrap,
} from '../engine/garment/shrinkwrapSolver';
import {
  buildFilteredBodyTargetGeometry,
  GarmentArmFilterMode,
  transferSkinWeightsFromBody,
} from '../engine/garment/garmentTransfer';
import { exportGarmentGlb } from '../engine/garment/garmentExporter';
import { createPiercingAt, hitToRigRoot, raycastBodySurface } from '../engine/nipplePiercing';

const PRESET_ACTION_SET = new Set<string>([
  'preset-top',
  'preset-briefs',
  'preset-vest',
  'preset-tank',
  'preset-cargo-pants',
  'preset-denim-shorts',
  'preset-crop-jacket',
]);

const FitRigBounds: React.FC<{ rig: BuiltBodyRig }> = ({ rig }) => {
  const bounds = useBounds();

  useEffect(() => {
    bounds.refresh(rig.root).clip().fit();
  }, [bounds, rig]);

  return null;
};

const AtelierWorld: React.FC<{ rig: BuiltBodyRig }> = ({ rig }) => {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const [garmentGeo, setGarmentGeo] = useState<THREE.BufferGeometry | null>(null);
  const [lodGeo, setLodGeo] = useState<THREE.BufferGeometry | null>(null);
  const [showLodPreview, setShowLodPreview] = useState(false);
  const [polyPoints, setPolyPoints] = useState<THREE.Vector3[]>([]);
  const [maskVersion, setMaskVersion] = useState(0);
  const [liveRagdollBundle, setLiveRagdollBundle] = useState<KhrAssetBundle | null>(null);

  const quadBaseRef = useRef<QuadMesh | null>(null);
  const armFilterRef = useRef<GarmentArmFilterMode>('exclude-all-arms');
  const isPaintingRef = useRef(false);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const [painting, setPainting] = useState(false);
  const lastActionNonceRef = useRef(0);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const previewClip = useBodyStore((s) => s.previewClip);

  useEffect(() => {
    const mixer = new THREE.AnimationMixer(rig.root);
    mixerRef.current = mixer;
    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(rig.root);
      mixerRef.current = null;
      activeActionRef.current = null;
    };
  }, [rig]);

  useEffect(() => {
    const mixer = mixerRef.current;
    if (!mixer) return;
    activeActionRef.current?.stop();
    activeActionRef.current = null;
    if (previewClip === 't-pose') {
      rig.skeleton.pose();
      return;
    }
    const clip = rig.clips.find((candidate) => candidate.name === previewClip) ?? rig.clips[0];
    if (!clip) return;
    const action = mixer.clipAction(clip);
    action.reset().play();
    activeActionRef.current = action;
  }, [previewClip, rig]);

  useEffect(() => {
    const dom = gl.domElement;
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const { pierceKind, pierceSides, addWearableAttachment } = useBodyStore.getState();
      if (!pierceKind) return;
      const hit = raycastBodySurface(rig, camera, dom, event);
      const faceNormal = hit?.face?.normal;
      if (!hit || !faceNormal) return;
      const { point, normal } = hitToRigRoot(rig, hit.point, faceNormal);
      addWearableAttachment(createPiercingAt(rig, pierceKind, pierceSides, point, normal));
    };
    dom.addEventListener('click', onClick);
    return () => dom.removeEventListener('click', onClick);
  }, [camera, gl, rig]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    if (mixerRef.current && useBodyStore.getState().previewClip !== 't-pose') {
      mixerRef.current.update(dt);
    }
  });

  const garmentTool = useBodyStore((s) => s.garmentTool);
  const garmentMirrorX = useBodyStore((s) => s.garmentMirrorX);
  const garmentBrushRadius = useBodyStore((s) => s.garmentBrushRadius);
  const garmentColorHex = useBodyStore((s) => s.garmentColorHex);
  const garmentFabric = useBodyStore((s) => s.garmentFabric);
  const wireframe = useBodyStore((s) => s.wireframe);
  const actionNonce = useBodyStore((s) => s.garmentActionNonce);
  const pendingAction = useBodyStore((s) => s.garmentPendingAction);
  const setGarmentParams = useBodyStore((s) => s.setGarmentParams);
  const equipGarmentLayer = useBodyStore((s) => s.equipGarmentLayer);
  const clearEquippedGarments = useBodyStore((s) => s.clearEquippedGarments);
  const setStatusToast = useBodyStore((s) => s.setStatusToast);
  const ragdollActive = useBodyStore((s) => s.ragdollActive);
  const ragdollImpulseN = useBodyStore((s) => s.ragdollImpulseN);
  const ragdollNudgeNonce = useBodyStore((s) => s.ragdollNudgeNonce);
  const wearableAttachments = useBodyStore((s) => s.wearableAttachments);
  const equippedGarments = useBodyStore((s) => s.equippedGarments);

  const maskRef = useRef<Float32Array>(new Float32Array(0));
  const maskPreviewGeo = useMemo(() => {
    const src = rig.skinnedMesh.geometry;
    const g = src.clone();
    const count = g.getAttribute('position')?.count ?? 0;
    maskRef.current = new Float32Array(count);
    const colors = new Float32Array(count * 3).fill(1);
    g.userData.baseColors = src.getAttribute('color');
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }, [rig]);
  useEffect(() => {
    const mesh = rig.skinnedMesh;
    const originalGeo = mesh.geometry;
    const originalMaterial = mesh.material;
    const originals = Array.isArray(originalMaterial) ? originalMaterial : [originalMaterial];
    const previews = originals.map(source => {
      const material = source.clone() as THREE.MeshStandardMaterial;
      material.vertexColors = true;
      return material;
    });
    mesh.geometry = maskPreviewGeo;
    mesh.material = Array.isArray(originalMaterial) ? previews : previews[0]!;
    return () => {
      mesh.geometry = originalGeo;
      mesh.material = originalMaterial;
      previews.forEach(material => material.dispose());
      maskPreviewGeo.dispose();
    };
  }, [rig, maskPreviewGeo]);

  useEffect(() => {
    const stopPainting = () => {
      isPaintingRef.current = false;
      setPainting(false);
      if (controlsRef.current) controlsRef.current.enabled = true;
    };
    window.addEventListener('pointerup', stopPainting);
    window.addEventListener('pointercancel', stopPainting);
    window.addEventListener('blur', stopPainting);
    return () => {
      window.removeEventListener('pointerup', stopPainting);
      window.removeEventListener('pointercancel', stopPainting);
      window.removeEventListener('blur', stopPainting);
    };
  }, []);

  useEffect(() => {
    const colAttr = maskPreviewGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!colAttr) return;
    const mask = maskRef.current;
    const base = maskPreviewGeo.userData.baseColors as THREE.BufferAttribute | undefined;
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] >= 0.5) {
        colAttr.setXYZ(i, 0.95, 0.68, 0.18);

      } else {
        colAttr.setXYZ(i, base?.getX(i) ?? 1, base?.getY(i) ?? 1, base?.getZ(i) ?? 1);
      }
    }
    colAttr.needsUpdate = true;

  }, [maskPreviewGeo, maskVersion]);

  useEffect(
    () => () => {
      garmentGeo?.dispose();
      lodGeo?.dispose();
    },
    [garmentGeo, lodGeo]
  );

  const buildMeta = (geo: THREE.BufferGeometry, name: string): GarmentMetadata => {
    const s = useBodyStore.getState();
    const triCount = geo.index ? geo.index.count / 3 : geo.getAttribute('position').count / 3;
    return {
      version: 1,
      id: `garment_${Date.now()}`,
      name,
      layerIndex: s.garmentLayer,
      fabric: s.garmentFabric,
      clearanceMm: LAYER_CLEARANCE_MM[s.garmentLayer],
      inflateMm: s.garmentInflateMm,
      shrinkRatio: s.garmentShrinkRatio,
      bendStiffness: FABRIC_BEND_STIFFNESS[s.garmentFabric],
      thicknessMm: s.garmentThicknessMm,
      quadCount: Math.round(triCount / 2),
      targetHeightM: rig.anthropometrics.heightM,
      canonicalPose: 'vrm1-apose',
      colorHex: s.garmentColorHex,
    };
  };

  useEffect(() => {
    if (actionNonce === lastActionNonceRef.current || !pendingAction) return;
    lastActionNonceRef.current = actionNonce;
    const s = useBodyStore.getState();

    if (pendingAction === 'clear-mask') {
      maskRef.current.fill(0);
      setPolyPoints([]);
      setMaskVersion((v) => v + 1);
      quadBaseRef.current = null;
      setGarmentGeo(null);
      setLodGeo(null);
      setShowLodPreview(false);
      setGarmentParams({ garmentStatsText: 'Cleared paint mask and active preview garment.' });
      return;
    }

    if (pendingAction === 'clear-wardrobe') {
      clearEquippedGarments();
      setStatusToast({ tone: 'info', message: 'Cleared equipped pattern layers from character.' });
      return;
    }

    if (PRESET_ACTION_SET.has(pendingAction)) {
      const presetId = pendingAction as GarmentPresetActionId;
      const armMode: GarmentArmFilterMode =
        presetId === 'preset-crop-jacket' ? 'exclude-lower-arms' : 'exclude-all-arms';
      armFilterRef.current = armMode;
      const baseQuad = buildAnatomicalGarmentBase(presetId, rig.anthropometrics.heightM, s.garmentInflateMm);
      const liveQuad = subdivideQuadMeshToTarget(baseQuad, 4500);
      quadBaseRef.current = baseQuad;
      const geo = quadMeshToBufferGeometry(liveQuad);
      const targetBodyGeo = buildFilteredBodyTargetGeometry(rig.skinnedMesh, armMode);
      const res = runLayeredShrinkwrap(geo, targetBodyGeo, {
        layerIndex: s.garmentLayer,
        fabric: s.garmentFabric,
        shrinkRatio: s.garmentShrinkRatio,
        gravityDrape: s.garmentGravityDrape,
        iterations: 14,
      });
      if (targetBodyGeo !== rig.skinnedMesh.geometry) targetBodyGeo.dispose();
      transferSkinWeightsFromBody(geo, rig.skinnedMesh, armMode);
      setGarmentGeo(geo);
      setLodGeo(null);
      setShowLodPreview(false);
      setGarmentParams({
        garmentStatsText: `Shrinkwrapped ${presetId.replace('preset-', '')} (${liveQuad.quads.length / 4} quads, min ${res.minSignedClearanceMm.toFixed(1)}mm).`,
      });
      return;
    }

    if (pendingAction === 'extract') {
      let extracted: THREE.BufferGeometry | null = null;
      if (polyPoints.length >= 3) {
        const patch = buildPolygonQuadPatch(polyPoints, 8);
        quadBaseRef.current = patch;
        extracted = quadMeshToBufferGeometry(subdivideQuadMeshToTarget(patch, 4000));
      } else {
        extracted = extractMaskedGarmentFromBody(
          rig.skinnedMesh.geometry,
          maskRef.current,
          s.garmentInflateMm
        );
        quadBaseRef.current = null;
      }
      if (!extracted) {
        setStatusToast({ tone: 'error', message: 'Spray-paint a region or click 3+ polygon points on the character first.' });
        return;
      }
      setGarmentGeo(extracted);
      setLodGeo(null);
      setShowLodPreview(false);
      const tris = extracted.index ? extracted.index.count / 3 : extracted.getAttribute('position').count / 3;
      setGarmentParams({
        garmentStatsText: `Extracted inflated garment (${Math.round(tris / 2)} quads, +${s.garmentInflateMm}mm).`,
      });
      return;
    }

    if (pendingAction === 'shrink') {
      if (!garmentGeo) {
        setStatusToast({ tone: 'error', message: 'Pick a garment pattern or extract a painted mask first.' });
        return;
      }
      const next = garmentGeo.clone();
      const targetBodyGeo = buildFilteredBodyTargetGeometry(rig.skinnedMesh, armFilterRef.current);
      const res = runLayeredShrinkwrap(next, targetBodyGeo, {
        layerIndex: s.garmentLayer,
        fabric: s.garmentFabric,
        shrinkRatio: s.garmentShrinkRatio,
        gravityDrape: s.garmentGravityDrape,
        iterations: 16,
      });
      if (targetBodyGeo !== rig.skinnedMesh.geometry) targetBodyGeo.dispose();
      transferSkinWeightsFromBody(next, rig.skinnedMesh, armFilterRef.current);
      setGarmentGeo(next);
      setShowLodPreview(false);
      setGarmentParams({
        garmentStatsText: `Shrinkwrapped L${s.garmentLayer} (${s.garmentFabric}): ${res.vertexCount} verts, min clearance ${res.minSignedClearanceMm.toFixed(1)}mm.`,
      });
      return;
    }

    if (pendingAction === 'equip-garment') {
      const target = showLodPreview && lodGeo ? lodGeo : garmentGeo;
      if (!target) {
        setStatusToast({ tone: 'error', message: 'Fit or select a garment pattern before equipping.' });
        return;
      }
      const equippedGeo = target.clone();
      if (!equippedGeo.getAttribute('skinIndex')) {
        transferSkinWeightsFromBody(equippedGeo, rig.skinnedMesh, armFilterRef.current);
      }
      equipGarmentLayer({
        id: `eq_${Date.now()}`,
        name: `L${s.garmentLayer}_${s.garmentFabric}`,
        layerIndex: s.garmentLayer,
        fabric: s.garmentFabric,
        colorHex: s.garmentColorHex,
        geometry: equippedGeo,
      });
      setGarmentGeo(null);
      setStatusToast({
        tone: 'ok',
        message: `Equipped L${s.garmentLayer} ${s.garmentFabric} garment onto character.`,
      });
      return;
    }

    if (pendingAction === 'bake-hd') {
      let hdGeo: THREE.BufferGeometry | null = null;
      if (quadBaseRef.current) {
        const hdQuad = subdivideQuadMeshToTarget(quadBaseRef.current, s.garmentTargetQuads);
        hdGeo = quadMeshToBufferGeometry(hdQuad);
      } else if (garmentGeo) {
        hdGeo = garmentGeo.clone();
      }
      if (!hdGeo) {
        setStatusToast({ tone: 'error', message: 'No garment to bake HD.' });
        return;
      }
      const targetBodyGeo = buildFilteredBodyTargetGeometry(rig.skinnedMesh, armFilterRef.current);
      const res = runLayeredShrinkwrap(hdGeo, targetBodyGeo, {
        layerIndex: s.garmentLayer,
        fabric: s.garmentFabric,
        shrinkRatio: s.garmentShrinkRatio,
        gravityDrape: s.garmentGravityDrape,
        iterations: 12,
      });
      if (targetBodyGeo !== rig.skinnedMesh.geometry) targetBodyGeo.dispose();
      const solidified = solidifyGarmentGeometry(hdGeo, s.garmentThicknessMm);
      hdGeo.dispose();
      transferSkinWeightsFromBody(solidified, rig.skinnedMesh, armFilterRef.current);
      setGarmentGeo(solidified);
      setShowLodPreview(false);

      const slug = rig.label.replace(/[^a-zA-Z0-9_-]/g, '_');
      const meta = buildMeta(solidified, `${slug}_${s.garmentFabric}_L${s.garmentLayer}`);
      void exportGarmentGlb(solidified, meta, 'hd-master')
        .then((buf) => {
          triggerBinaryDownload(buf, `${meta.name}_HD.glb`);
          setStatusToast({
            tone: 'ok',
            message: `Saved HD Master GLB (${meta.quadCount.toLocaleString()} quads, ${(buf.byteLength / 1024).toFixed(0)} kB).`,
          });
        })
        .catch((error) => {
          setStatusToast({
            tone: 'error',
            message: `HD garment export failed: ${error instanceof Error ? error.message : String(error)}`,
          });
        });
      setGarmentParams({
        garmentStatsText: `HD Master Baked: ${meta.quadCount.toLocaleString()} quads · min clearance ${res.minSignedClearanceMm.toFixed(1)}mm.`,
      });
      return;
    }

    if (pendingAction === 'decimate-lod') {
      if (!garmentGeo) {
        setStatusToast({ tone: 'error', message: 'Fit or bake an HD garment before decimating a Game LOD.' });
        return;
      }
      const dec = decimateGarmentForGameLod(garmentGeo, 0.014);
      transferSkinWeightsFromBody(dec, rig.skinnedMesh, armFilterRef.current);
      setLodGeo(dec);
      setShowLodPreview(true);
      const tris = dec.index ? dec.index.count / 3 : dec.getAttribute('position').count / 3;
      const slug = rig.label.replace(/[^a-zA-Z0-9_-]/g, '_');
      const meta = buildMeta(dec, `${slug}_${s.garmentFabric}_L${s.garmentLayer}`);
      void exportGarmentGlb(dec, meta, 'game-lod')
        .then((buf) => {
          triggerBinaryDownload(buf, `${meta.name}_GameLOD.glb`);
          setStatusToast({
            tone: 'ok',
            message: `Exported post-fit Game LOD (${Math.round(tris).toLocaleString()} tris).`,
          });
        })
        .catch((error) => {
          setStatusToast({
            tone: 'error',
            message: `Game LOD export failed: ${error instanceof Error ? error.message : String(error)}`,
          });
        });
      setGarmentParams({
        garmentStatsText: `Game LOD decimated to ${Math.round(tris).toLocaleString()} tris.`,
      });
    }
  }, [
    actionNonce,
    pendingAction,
    garmentGeo,
    lodGeo,
    showLodPreview,
    polyPoints,
    rig,
    setGarmentParams,
    equipGarmentLayer,
    clearEquippedGarments,
    setStatusToast,
  ]);

  const handlePointerPaint = (e: ThreeEvent<PointerEvent>) => {
    if (useBodyStore.getState().pierceKind) return;
    if (garmentTool === 'polygon' || e.object !== rig.skinnedMesh) return;
    e.stopPropagation();
    const changed = applySprayBrushToMask(
      rig.skinnedMesh.geometry,
      maskRef.current,
      e.point,
      garmentBrushRadius,
      garmentTool === 'erase',
      garmentMirrorX,
      rig.skinnedMesh
    );
    if (changed > 0) setMaskVersion((v) => v + 1);
  };

  const handlePolygonClick = (e: ThreeEvent<MouseEvent>) => {
    if (useBodyStore.getState().pierceKind) return;
    if (e.object !== rig.skinnedMesh || e.button !== 0 || garmentTool !== 'polygon') return;
    e.stopPropagation();
    const pt = e.point.clone().addScaledVector(e.face?.normal ?? new THREE.Vector3(0, 0, 1), 0.01);
    setPolyPoints((prev) => (prev.length >= 4 ? [pt] : [...prev, pt]));
  };

  const activeDisplayGeo = showLodPreview && lodGeo ? lodGeo : garmentGeo;

  // Compile clothed ragdoll (rig + wearables + equipped garments + active preview garment) for live drop in Clothes tab
  useEffect(() => {
    let cancelled = false;
    if (!ragdollActive) {
      setLiveRagdollBundle((prev) => {
        if (prev) disposeKhrBundle(prev);
        return null;
      });
      return;
    }

    let tempPreviewMesh: THREE.Mesh | null = null;
    let tempPreviewMat: THREE.MeshStandardMaterial | null = null;
    let tempPreviewGeo: THREE.BufferGeometry | null = null;

    if (activeDisplayGeo) {
      tempPreviewGeo = activeDisplayGeo.clone();
      tempPreviewMat = new THREE.MeshStandardMaterial({
        color: garmentColorHex,
        roughness: garmentFabric === 'spandex' ? 0.35 : garmentFabric === 'armor' ? 0.3 : 0.78,
        metalness: garmentFabric === 'armor' ? 0.6 : 0.04,
        side: THREE.DoubleSide,
      });
      if (tempPreviewGeo.getAttribute('skinIndex') && tempPreviewGeo.getAttribute('skinWeight')) {
        const sm = new THREE.SkinnedMesh(tempPreviewGeo, tempPreviewMat);
        sm.name = `Wardrobe_Preview_${garmentFabric}`;
        rig.root.updateMatrixWorld(true);
        sm.bind(rig.skeleton, rig.root.matrixWorld);
        tempPreviewMesh = sm;
      } else {
        tempPreviewMesh = new THREE.Mesh(tempPreviewGeo, tempPreviewMat);
        tempPreviewMesh.name = `Wardrobe_Preview_${garmentFabric}`;
      }
      rig.root.add(tempPreviewMesh);
    }

    exportBodyRagdollGlb(rig, wearableAttachments)
      .then(async ({ buffer, validation }) => {
        if (cancelled) return;
        if (!validation.valid) {
          useBodyStore.getState().setRagdollActive(false);
          setStatusToast({
            tone: 'error',
            message: `Clothes ragdoll validation failed: ${validation.errors[0] ?? 'unknown error'}`,
          });
          return;
        }
        const loaded = await loadKhrGlb(buffer.slice(0));
        if (cancelled) {
          disposeKhrBundle(loaded);
          return;
        }
        setLiveRagdollBundle((prev) => {
          if (prev) disposeKhrBundle(prev);
          return loaded;
        });
      })
      .catch((error) => {
        if (cancelled) return;
        useBodyStore.getState().setRagdollActive(false);
        setStatusToast({
          tone: 'error',
          message: `Clothes ragdoll build failed: ${error instanceof Error ? error.message : String(error)}`,
        });
      })
      .finally(() => {
        if (tempPreviewMesh && tempPreviewMesh.parent === rig.root) {
          rig.root.remove(tempPreviewMesh);
        }
        tempPreviewGeo?.dispose();
        tempPreviewMat?.dispose();
      });

    return () => {
      cancelled = true;
    };
  }, [
    ragdollActive,
    rig,
    wearableAttachments,
    equippedGarments,
    activeDisplayGeo,
    garmentColorHex,
    garmentFabric,
  ]);

  useEffect(
    () => () => {
      setLiveRagdollBundle((prev) => {
        if (prev) disposeKhrBundle(prev);
        return null;
      });
    },
    []
  );

  const showLiveRagdoll = ragdollActive && Boolean(liveRagdollBundle);

  return (
    <>
      <color attach="background" args={['#1b1f26']} />
      <SceneLighting />

      <Grid args={[12, 12]} cellSize={0.25} cellColor="#262c3a" sectionSize={1} sectionColor="#384359" />

      {showLiveRagdoll && liveRagdollBundle && (
        <LiveRagdollStage
          bundle={liveRagdollBundle}
          impulseN={ragdollImpulseN}
          nudgeNonce={ragdollNudgeNonce}
        />
      )}

      <group visible={!showLiveRagdoll}>
        <Bounds fit clip observe margin={1.2}>
          <Bvh firstHitOnly>
            <group
              onPointerDown={(e: ThreeEvent<PointerEvent>) => {
                if (useBodyStore.getState().pierceKind) return;
                if (e.object !== rig.skinnedMesh || e.button !== 0 || (garmentTool !== 'spray' && garmentTool !== 'erase')) return;
                isPaintingRef.current = true;
                setPainting(true);
                if (controlsRef.current) controlsRef.current.enabled = false;
                (e.nativeEvent.target as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
                handlePointerPaint(e);
              }}
              onPointerMove={(e: ThreeEvent<PointerEvent>) => {
                if (useBodyStore.getState().pierceKind) return;
                if (isPaintingRef.current) handlePointerPaint(e);
              }}
              onPointerUp={() => {
                isPaintingRef.current = false;
                setPainting(false);
                if (controlsRef.current) controlsRef.current.enabled = true;
              }}
              onClick={handlePolygonClick}
            >
              <primitive object={rig.root} dispose={null} />
            </group>
          </Bvh>
          <FitRigBounds rig={rig} />
        </Bounds>
        <Bvh firstHitOnly>
          <SceneAssets />
        </Bvh>

        {polyPoints.map((pt, idx) => (
          <mesh key={idx} position={[pt.x, pt.y, pt.z]}>
            <sphereGeometry args={[0.014, 10, 8]} />
            <meshBasicMaterial color="#38bdf8" />
          </mesh>
        ))}

        {activeDisplayGeo && (
          <mesh geometry={activeDisplayGeo} castShadow receiveShadow>
            <meshStandardMaterial
              color={garmentColorHex}
              roughness={garmentFabric === 'spandex' ? 0.35 : garmentFabric === 'armor' ? 0.3 : 0.78}
              metalness={garmentFabric === 'armor' ? 0.6 : 0.04}
              wireframe={wireframe}
              side={THREE.DoubleSide}
            />
          </mesh>
        )}
      </group>

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enabled={!painting}
        maxDistance={6}
        minDistance={0.28}
        enableDamping
      />
    </>
  );
};

export const GarmentAtelierScene: React.FC<{ rig: BuiltBodyRig }> = ({ rig }) => {
  return (
    <div className="w-full h-full relative">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0.85, 1.25, 1.55], fov: 38, near: 0.01, far: 60 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
      >
        <AtelierWorld rig={rig} />
      </Canvas>
    </div>
  );
};
