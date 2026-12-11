import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Crosshair, PanelRightClose, RotateCcw, RotateCw, Upload, Wind, Zap } from 'lucide-react';
import {
  ArmoryArchetypePropId,
  BuiltBodyRig,
  EcctrlAnimClipName,
  ExpressionPresetId,
  FingerPoseTag,
  GarmentFabricId,
  GarmentLayerIndex,
  GarmentToolId,
  TestWeaponPropId,
} from '../types/bodySchema';
import type { MuzzleAttachmentId, OpticAttachmentId } from '@khr3/launchers';
import { ECCTRL_CLIP_NAMES } from '../engine/locomotionClips';
import {
  KOLMO_CHARACTER_PRESETS,
  loadKolmoCharacterBuffer,
  type KolmoCharacterPreset,
} from '../engine/sampleAssets';
import { useBodyStore } from '../store/useBodyStore';
import { WearableTaggerPanel } from './WearableTaggerPanel';
import { KolmogorovPeoplePanel } from './KolmogorovPeoplePanel';

const EXPRESSION_PRESETS: Array<[ExpressionPresetId, string]> = [
  ['neutral', 'Neutral'],
  ['smirk', 'Smirk'],
  ['wink', 'Wink'],
  ['fierce', 'Fierce'],
  ['laugh', 'Laugh'],
  ['surprise', 'Surprise'],
];

const WEAPON_PROPS: Array<[TestWeaponPropId, string]> = [
  ['none', 'Unarmed'],
  ['pistol', 'Pistol 9mm'],
  ['revolver', 'Revolver .44'],
  ['smg', 'Roller SMG'],
  ['shotgun', 'Pump 12ga'],
  ['bolt-rifle', 'Bolt 7.62'],
  ['rotary-gl', 'Rotary 40mm'],
  ['rpg', 'RPG 85mm'],
];

const ARENA_WEAPONS: Array<[ArmoryArchetypePropId, string]> = [
  ['pistol', '1 Pistol'],
  ['revolver', '2 Revolver'],
  ['smg', '3 SMG'],
  ['shotgun', '4 Shotgun'],
  ['bolt-rifle', '5 Bolt 7.62'],
  ['rotary-gl', '6 GL 40mm'],
  ['rpg', '7 RPG'],
];

const ARENA_OPTICS: Array<[OpticAttachmentId, string]> = [
  ['iron', 'Irons'],
  ['red-dot', 'Red Dot'],
  ['holographic', 'Holo'],
  ['zoom-scope', '4x Scope'],
];

const ARENA_MUZZLES: Array<[MuzzleAttachmentId, string]> = [
  ['standard', 'Std'],
  ['compensator', 'Comp'],
  ['suppressor', 'Supp'],
];

const FINGER_TAGS: FingerPoseTag[] = [
  'relaxed',
  'pistol_grip',
  'trigger_ready',
  'forend_vertical',
  'forend_pump',
  'forend_angled',
  'launcher_grip',
  'open_palm',
];

const pill = (active: boolean) =>
  `px-2 py-0.5 rounded text-[11px] font-medium border transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-[var(--accent-signal)] ${
    active
      ? 'bg-[var(--surface-control)] border-[var(--accent-signal)] text-[var(--accent-signal)]'
      : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] text-[var(--ink-primary)] hover:bg-[var(--surface-control)] hover:border-[var(--ink-muted)]'
  }`;

export interface BodyLabDockProps {
  activeRig: BuiltBodyRig | null;
  onOpenBodyPicker: () => void;
  onOpenWearablePicker: () => void;
}

export const BodyLabDock: React.FC<BodyLabDockProps> = ({
  activeRig,
  onOpenBodyPicker,
  onOpenWearablePicker,
}) => {
  const s = useBodyStore(
    useShallow((st) => ({
      workspace: st.workspace,
      inspectorOpen: st.inspectorOpen,
      anthro: st.anthropometrics,
      uploadedBody: st.uploadedBody,
      expressionPreset: st.expressionPreset,
      wireframe: st.wireframe,
      showSkeleton: st.showSkeleton,
      showColliders: st.showColliders,
      showSockets: st.showSockets,
      showSpringGizmos: st.showSpringGizmos,
      springEnabled: st.springEnabled,
      springStiffnessMul: st.springStiffnessMul,
      springDragMul: st.springDragMul,
      springGravityMul: st.springGravityMul,
      windStrength: st.windStrength,
      turntableSpin: st.turntableSpin,
      weaponProp: st.weaponProp,
      ikEnabled: st.ikEnabled,
      twoHandIk: st.twoHandIk,
      forearmRollEnabled: st.forearmRollEnabled,
      fingerPoseTag: st.fingerPoseTag,
      triggerSqueeze: st.triggerSqueeze,
      adsEyePreview: st.adsEyePreview,
      previewClip: st.previewClip,
      ragdollActive: st.ragdollActive,
      arenaPerspective: st.arenaPerspective,
      arenaWeapon: st.arenaWeapon,
      arenaOptic: st.arenaOptic,
      arenaMuzzle: st.arenaMuzzle,
      arenaAmmoText: st.arenaAmmoText,
      arenaScore: st.arenaScore,
      ragdollImpulseN: st.ragdollImpulseN,
      lastHitReport: st.lastHitReport,
      lastExportReport: st.lastExportReport,
      garmentTool: st.garmentTool,
      garmentMirrorX: st.garmentMirrorX,
      garmentLayer: st.garmentLayer,
      garmentFabric: st.garmentFabric,
      garmentInflateMm: st.garmentInflateMm,
      garmentShrinkRatio: st.garmentShrinkRatio,
      garmentTargetQuads: st.garmentTargetQuads,
      garmentColorHex: st.garmentColorHex,
      garmentGravityDrape: st.garmentGravityDrape,
      garmentStatsText: st.garmentStatsText,
      equippedGarments: st.equippedGarments,
    }))
  );

  const act = useBodyStore.getState();

  const loadKolmoPreset = async (preset: KolmoCharacterPreset) => {
    try {
      const buffer = await loadKolmoCharacterBuffer(preset);
      act.patchAnthropometrics({ heightM: preset.heightM, scaleMultiplier: 1.0 });
      act.setUploadedBody({
        name: preset.fileName,
        ext: 'glb',
        buffer,
        uploadedAt: Date.now(),
        presetId: preset.id,
      });
    } catch (error) {
      act.setStatusToast({
        tone: 'error',
        message: `Failed to load ${preset.label}: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  };

  if (!s.inspectorOpen) return null;

  const scaleMul = s.anthro.scaleMultiplier ?? 1.0;
  const displayHeight = activeRig?.anthropometrics.heightM ?? s.anthro.heightM;

  return (
    <aside
      aria-label="Asset pipeline inspector"
      className="w-80 max-w-[88vw] shrink-0 border-l border-[var(--border-hairline)] bg-[var(--surface-dock)] flex flex-col min-h-0 text-xs select-none"
    >
      {/* Inspector Header */}
      <div className="h-9 px-3 shrink-0 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
        <div className="min-w-0 truncate">
          <span className="text-[var(--ink-primary)] font-semibold uppercase">{s.workspace}</span>
          <span className="text-[var(--ink-muted)]"> · {displayHeight.toFixed(2)}m · {s.anthro.totalMassKg.toFixed(0)}kg</span>
        </div>
        <button
          type="button"
          onClick={() => act.setInspectorOpen(false)}
          title="Collapse side inspector"
          className="p-1 rounded text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-control)] cursor-pointer"
        >
          <PanelRightClose className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3 inspector-scroll">
        {s.lastExportReport && (
          <div
            className={`px-2 py-1 rounded text-[10px] font-mono border tabular-nums ${
              s.lastExportReport.valid
                ? 'border-[var(--accent-valid)] text-[var(--accent-valid)] bg-[var(--surface-canvas)]'
                : 'border-rose-500/50 text-rose-300 bg-rose-950/30'
            }`}
          >
            {s.lastExportReport.format}: {s.lastExportReport.valid ? 'VALID' : 'ERR'} (
            {(s.lastExportReport.byteSize / 1024).toFixed(1)} kB)
          </div>
        )}

        {/* Basemesh & Pose / Live Ragdoll Test Section (Rig & Clothes) */}
        {(s.workspace === 'rig' || s.workspace === 'garment') && (
          <section className="space-y-2 pb-3 border-b border-[var(--border-hairline)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-signal)]">
                Basemesh (.GLB / .VRM / .FBX)
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onOpenBodyPicker}
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--surface-control)] border border-[var(--border-hairline)] text-[var(--ink-primary)] hover:border-[var(--ink-muted)] cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Load</span>
                </button>
                {s.uploadedBody && (
                  <button
                    type="button"
                    onClick={() => act.setUploadedBody(null)}
                    title="Reset to sample Tripo basemesh"
                    className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Sample</span>
                  </button>
                )}
              </div>
            </div>

            <div className="px-2 py-1.5 rounded bg-[var(--surface-canvas)] border border-[var(--border-hairline)] font-mono text-[11px] flex items-center justify-between gap-2">
              <span className="truncate text-[var(--ink-primary)]">{activeRig?.label ?? 'No character loaded'}</span>
              {activeRig?.triangleCount !== undefined && (
                <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
                  {activeRig.triangleCount.toLocaleString()} tris
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1">
              {KOLMO_CHARACTER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={pill(activeRig?.label === preset.fileName)}
                  onClick={() => void loadKolmoPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5 font-mono tabular-nums text-[11px]">
              <label className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">Scale {scaleMul.toFixed(2)}x</span>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.02}
                  value={scaleMul}
                  onChange={(e) => act.patchAnthropometrics({ scaleMultiplier: parseFloat(e.target.value) })}
                  className="w-36"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">Mass {s.anthro.totalMassKg.toFixed(0)}kg</span>
                <input
                  type="range"
                  min={35}
                  max={150}
                  step={1}
                  value={s.anthro.totalMassKg}
                  onChange={(e) => act.patchAnthropometrics({ totalMassKg: parseFloat(e.target.value) })}
                  className="w-36"
                />
              </label>
            </div>

            {/* Pose & Live KHR Ragdoll Test */}
            <div className="space-y-1 pt-1">
              <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                Pose &amp; Physics Test
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  className={pill(!s.ragdollActive && s.previewClip === 't-pose')}
                  onClick={() => act.setPreviewClip('t-pose')}
                >
                  Bind
                </button>
                {ECCTRL_CLIP_NAMES.slice(0, 3).map((c: EcctrlAnimClipName) => (
                  <button
                    key={c}
                    type="button"
                    className={pill(!s.ragdollActive && s.previewClip === c)}
                    onClick={() => act.setPreviewClip(c)}
                  >
                    {c.replace('_Loop', '').replace('_Fwd', '')}
                  </button>
                ))}
                <button
                  type="button"
                  className={pill(s.ragdollActive)}
                  onClick={() => act.setRagdollActive(!s.ragdollActive)}
                >
                  {s.ragdollActive ? 'Stop Ragdoll' : 'Drop Ragdoll'}
                </button>
                {s.ragdollActive && (
                  <button
                    type="button"
                    className={pill(false)}
                    onClick={act.triggerRagdollNudge}
                  >
                    <Zap className="w-3 h-3 inline mr-0.5" />
                    Impulse
                  </button>
                )}
              </div>
            </div>

            {/* Viewport Overlays */}
            <div className="flex flex-wrap gap-1 pt-0.5">
              <button type="button" className={pill(s.wireframe)} onClick={() => act.toggleFlag('wireframe')}>
                Wire
              </button>
              <button type="button" className={pill(s.showSkeleton)} onClick={() => act.toggleFlag('showSkeleton')}>
                Bones
              </button>
              <button type="button" className={pill(s.showColliders)} onClick={() => act.toggleFlag('showColliders')}>
                Colliders
              </button>
              <button type="button" className={pill(s.showSockets)} onClick={() => act.toggleFlag('showSockets')}>
                Sockets
              </button>
              <button type="button" className={pill(s.turntableSpin)} onClick={() => act.toggleFlag('turntableSpin')}>
                Spin
              </button>
              <button
                type="button"
                className={pill(s.anthro.use2DofGimbals)}
                onClick={() => act.patchAnthropometrics({ use2DofGimbals: !s.anthro.use2DofGimbals })}
                title="Insert 2-DOF shoulder/hip gimbals on KHR ragdoll export"
              >
                2-DOF
              </button>
            </div>

            {activeRig?.expressionTargets && activeRig.expressionTargets.length > 0 && (
              <details className="pt-1">
                <summary className="cursor-pointer text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                  Blendshapes ({activeRig.expressionTargets.length} meshes)
                </summary>
                <div className="flex flex-wrap gap-1 pt-1.5">
                  {EXPRESSION_PRESETS.map(([ep, lbl]) => (
                    <button
                      key={ep}
                      type="button"
                      className={pill(s.expressionPreset === ep)}
                      onClick={() => act.setExpressionPreset(ep)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </section>
        )}

        {(s.workspace === 'rig' || s.workspace === 'garment') && (
          <KolmogorovPeoplePanel />
        )}

        {/* Front-and-center External .GLB Wearable & KHR Tagger */}
        {(s.workspace === 'rig' || s.workspace === 'garment') && (
          <WearableTaggerPanel onOpenWearablePicker={onOpenWearablePicker} activeRig={activeRig} />
        )}

        {/* Secondary Pattern Sculptor in Clothes Workspace */}
        {s.workspace === 'garment' && (
          <details className="pt-2 border-t border-[var(--border-hairline)]">
            <summary className="cursor-pointer text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] hover:text-[var(--ink-primary)]">
              Pattern Mask &amp; Shrinkwrap Sculptor
            </summary>
            <div className="pt-2 space-y-2">
              <div className="flex flex-wrap gap-1">
                <button type="button" className={pill(false)} onClick={() => act.triggerGarmentAction('preset-tank')}>
                  Tank
                </button>
                <button type="button" className={pill(false)} onClick={() => act.triggerGarmentAction('preset-cargo-pants')}>
                  Cargo
                </button>
                <button type="button" className={pill(false)} onClick={() => act.triggerGarmentAction('preset-denim-shorts')}>
                  Shorts
                </button>
                <button type="button" className={pill(false)} onClick={() => act.triggerGarmentAction('preset-crop-jacket')}>
                  Jacket
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {(['spray', 'polygon', 'erase'] as GarmentToolId[]).map((tool) => (
                  <button
                    key={tool}
                    type="button"
                    className={pill(s.garmentTool === tool)}
                    onClick={() => act.setGarmentParams({ garmentTool: tool })}
                  >
                    {tool === 'spray' ? 'Spray' : tool === 'polygon' ? 'Quad Draw' : 'Erase'}
                  </button>
                ))}
                <button
                  type="button"
                  className={pill(s.garmentMirrorX)}
                  onClick={() => act.setGarmentParams({ garmentMirrorX: !s.garmentMirrorX })}
                >
                  X-Mirror
                </button>
                <button type="button" className={pill(false)} onClick={() => act.triggerGarmentAction('extract')}>
                  Extract
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {([0, 1, 2, 3] as GarmentLayerIndex[]).map((l) => (
                  <button
                    key={l}
                    type="button"
                    className={`${pill(s.garmentLayer === l)} font-mono`}
                    onClick={() => act.setGarmentParams({ garmentLayer: l })}
                  >
                    L{l}
                  </button>
                ))}
                {(['spandex', 'cotton', 'denim', 'jacket', 'armor'] as GarmentFabricId[]).map((fab) => (
                  <button
                    key={fab}
                    type="button"
                    className={pill(s.garmentFabric === fab)}
                    onClick={() => act.setGarmentParams({ garmentFabric: fab })}
                  >
                    {fab}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                <input
                  type="color"
                  value={s.garmentColorHex}
                  onChange={(e) => act.setGarmentParams({ garmentColorHex: e.target.value })}
                  className="w-6 h-5 rounded bg-transparent cursor-pointer"
                  title="Garment color"
                />
                <span>+{s.garmentInflateMm}mm</span>
                <input
                  type="range"
                  min={3}
                  max={20}
                  step={1}
                  value={s.garmentInflateMm}
                  onChange={(e) => act.setGarmentParams({ garmentInflateMm: parseFloat(e.target.value) })}
                  className="w-20"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[var(--accent-signal)] text-[var(--surface-canvas)] cursor-pointer"
                  onClick={() => act.triggerGarmentAction('shrink')}
                >
                  Shrinkwrap
                </button>
                <button
                  type="button"
                  className={pill(false)}
                  onClick={() => act.triggerGarmentAction('equip-garment')}
                >
                  Equip
                </button>
                <button type="button" className={pill(false)} onClick={() => act.triggerGarmentAction('bake-hd')}>
                  Save HD
                </button>
                <button type="button" className={pill(false)} onClick={() => act.triggerGarmentAction('decimate-lod')}>
                  LOD
                </button>
                {s.equippedGarments.length > 0 && (
                  <button
                    type="button"
                    className={pill(false)}
                    onClick={() => act.triggerGarmentAction('clear-wardrobe')}
                  >
                    Clear ({s.equippedGarments.length})
                  </button>
                )}
              </div>
              <div className="text-[10px] font-mono text-[var(--ink-muted)]">{s.garmentStatsText}</div>
            </div>
          </details>
        )}

        {/* SpringBone Workspace */}
        {s.workspace === 'jiggly' && (
          <section className="space-y-2.5 font-mono tabular-nums">
            <div className="text-[10px] font-sans font-semibold uppercase tracking-wider text-[var(--accent-signal)]">
              VRMC_springBone 1.0
            </div>
            <div className="flex flex-wrap gap-1 font-sans">
              <button type="button" className={pill(s.springEnabled)} onClick={() => act.toggleFlag('springEnabled')}>
                SpringBone {s.springEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                className={pill(s.showSpringGizmos)}
                onClick={() => act.toggleFlag('showSpringGizmos')}
              >
                Colliders
              </button>
              <button type="button" className={pill(s.turntableSpin)} onClick={() => act.toggleFlag('turntableSpin')}>
                <RotateCw className="w-3 h-3 inline mr-1" />
                Spin
              </button>
              <button type="button" className={pill(false)} onClick={act.triggerShakePulse}>
                <Zap className="w-3 h-3 inline mr-1" />
                Impulse
              </button>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <label className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">Stiffness {s.springStiffnessMul.toFixed(2)}x</span>
                <input
                  type="range"
                  min={0.2}
                  max={2.2}
                  step={0.05}
                  value={s.springStiffnessMul}
                  onChange={(e) => act.setSpringParams({ springStiffnessMul: parseFloat(e.target.value) })}
                  className="w-32"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">Drag {s.springDragMul.toFixed(2)}x</span>
                <input
                  type="range"
                  min={0.2}
                  max={2.0}
                  step={0.05}
                  value={s.springDragMul}
                  onChange={(e) => act.setSpringParams({ springDragMul: parseFloat(e.target.value) })}
                  className="w-32"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">Gravity {s.springGravityMul.toFixed(2)}x</span>
                <input
                  type="range"
                  min={0}
                  max={2.5}
                  step={0.05}
                  value={s.springGravityMul}
                  onChange={(e) => act.setSpringParams({ springGravityMul: parseFloat(e.target.value) })}
                  className="w-32"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">
                  <Wind className="w-3 h-3 inline mr-1" />
                  Wind {s.windStrength.toFixed(2)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={1.8}
                  step={0.05}
                  value={s.windStrength}
                  onChange={(e) => act.setSpringParams({ windStrength: parseFloat(e.target.value) })}
                  className="w-32"
                />
              </label>
            </div>
          </section>
        )}

        {s.workspace === 'ik' && activeRig?.clips.some((clip) => !ECCTRL_CLIP_NAMES.includes(clip.name as EcctrlAnimClipName)) && (
          <section className="space-y-2 pb-3 border-b border-[var(--border-hairline)]">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-signal)]">
              Imported BVH Motion
            </div>
            <div className="flex flex-wrap gap-1">
              {activeRig.clips
                .filter((clip) => !ECCTRL_CLIP_NAMES.includes(clip.name as EcctrlAnimClipName))
                .map((clip) => (
                  <button
                    key={clip.uuid}
                    type="button"
                    className={pill(s.previewClip === clip.name)}
                    onClick={() => act.setPreviewClip(clip.name)}
                  >
                    {clip.name}
                  </button>
                ))}
            </div>
          </section>
        )}

        {/* Two-Bone IK Workspace */}
        {s.workspace === 'ik' && (
          <section className="space-y-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-signal)]">
              Armory Prop &amp; Two-Bone IK
            </div>
            <div className="flex flex-wrap gap-1">
              {WEAPON_PROPS.map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  className={pill(s.weaponProp === id)}
                  onClick={() => act.setWeaponProp(id)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              <button type="button" className={pill(s.ikEnabled)} onClick={() => act.toggleFlag('ikEnabled')}>
                2-Bone IK
              </button>
              <button type="button" className={pill(s.twoHandIk)} onClick={() => act.toggleFlag('twoHandIk')}>
                Forend IK
              </button>
              <button
                type="button"
                className={pill(s.forearmRollEnabled)}
                onClick={() => act.toggleFlag('forearmRollEnabled')}
              >
                Forearm Roll
              </button>
              <button type="button" className={pill(s.adsEyePreview)} onClick={() => act.toggleFlag('adsEyePreview')}>
                <Crosshair className="w-3 h-3 inline mr-1" />
                Eye Cam
              </button>
            </div>
            <label className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span className="text-[var(--ink-muted)]">Trigger {Math.round(s.triggerSqueeze * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={s.triggerSqueeze}
                onChange={(e) => act.setTriggerSqueeze(parseFloat(e.target.value))}
                className="w-36"
              />
            </label>
            <div className="space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">Finger Pose</div>
              <div className="flex flex-wrap gap-1">
                {FINGER_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className={pill(s.fingerPoseTag === tag)}
                    onClick={() => act.setFingerPoseTag(tag)}
                  >
                    {tag.replace(/_/g, ' ')}
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Arena Workspace */}
        {s.workspace === 'arena' && (
          <section className="space-y-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-signal)]">
              Arena Loadout &amp; Ragdoll
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                className={pill(s.arenaPerspective === 'first')}
                onClick={() => act.setArenaPerspective('first')}
              >
                1P [V]
              </button>
              <button
                type="button"
                className={pill(s.arenaPerspective === 'third')}
                onClick={() => act.setArenaPerspective('third')}
              >
                3P [V]
              </button>
              <button
                type="button"
                className={pill(s.ragdollActive)}
                onClick={() => act.setRagdollActive(!s.ragdollActive)}
              >
                {s.ragdollActive ? 'Stand Up [G]' : 'Ragdoll [G]'}
              </button>
              <button type="button" className={pill(false)} onClick={act.resetArenaTargets}>
                Respawn
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {ARENA_WEAPONS.map(([wid, lbl]) => (
                <button
                  key={wid}
                  type="button"
                  className={pill(s.arenaWeapon === wid)}
                  onClick={() => act.setArenaWeapon(wid)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {ARENA_OPTICS.map(([oid, lbl]) => (
                <button
                  key={oid}
                  type="button"
                  className={pill(s.arenaOptic === oid)}
                  onClick={() => act.setArenaOptic(oid)}
                >
                  {lbl}
                </button>
              ))}
              {ARENA_MUZZLES.map(([mid, lbl]) => (
                <button
                  key={mid}
                  type="button"
                  className={pill(s.arenaMuzzle === mid)}
                  onClick={() => act.setArenaMuzzle(mid)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span className="text-[var(--ink-muted)]">Impulse {s.ragdollImpulseN} N·s</span>
              <input
                type="range"
                min={10}
                max={160}
                step={5}
                value={s.ragdollImpulseN}
                onChange={(e) => act.setRagdollImpulseN(parseFloat(e.target.value))}
                className="w-32"
              />
            </label>
            <div className="text-[10px] font-mono text-[var(--ink-muted)]">{s.lastHitReport}</div>
          </section>
        )}
      </div>
    </aside>
  );
};
