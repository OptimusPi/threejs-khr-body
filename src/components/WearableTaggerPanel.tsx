import React, { useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  KhrFxTagKind,
  KhrPhysicsTagKind,
  VrmHumanoidBoneName,
  WearableBindingMode,
} from '../types/bodySchema';
import { useBodyStore } from '../store/useBodyStore';
import { triggerBinaryDownload } from '../engine/bodyExporter';
import { exportTaggedWearableGlb, serializeWardrobeManifest } from '../engine/wearableImporter';
import { loadSampleWearablePreset, SAMPLE_WEARABLE_PRESETS } from '../engine/sampleAssets';
import {
  clampJewelrySides,
  JEWELRY_SIDES_MAX,
  JEWELRY_SIDES_MIN,
  JewelryKind,
} from '../engine/nipplePiercing';
import { BuiltBodyRig } from '../types/bodySchema';

const BINDING_MODES: Array<[WearableBindingMode, string]> = [
  ['weight-transfer', 'Weight Transfer (Volume)'],
  ['shrinkwrap-skin', 'Shrinkwrap (BVH XPBD)'],
  ['socket-rigid', 'Socket Rigid (Bone)'],
  ['surface-pin', 'Surface Pin (Piercing)'],
];

const TARGET_BONES: VrmHumanoidBoneName[] = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
];

const KHR_PHYSICS_KINDS: Array<[KhrPhysicsTagKind, string]> = [
  ['none', 'None'],
  ['holster-snap', 'holster-snap (Breakaway)'],
  ['hinge-open-close', 'hinge-open-close (Revolute)'],
  ['armor-collider', 'armor-collider (Kinematic)'],
];

const KHR_FX_KINDS: Array<[KhrFxTagKind, string]> = [
  ['none', 'None'],
  ['smoke', 'smoke'],
  ['sparkles', 'sparkles'],
  ['jetpack-exhaust', 'jetpack-exhaust'],
];

const selectCls =
  'w-full bg-[var(--surface-control)] border border-[var(--border-hairline)] rounded px-1.5 py-1 text-[11px] text-[var(--ink-primary)] hover:border-[var(--ink-muted)] focus-visible:outline-1 focus-visible:outline-[var(--accent-signal)] cursor-pointer';

export const WearableTaggerPanel: React.FC<{
  onOpenWearablePicker?: () => void;
  activeRig?: BuiltBodyRig | null;
}> = ({ onOpenWearablePicker, activeRig = null }) => {
  const [exportingGlb, setExportingGlb] = useState(false);
  const [loadingPresetId, setLoadingPresetId] = useState<string | null>(null);
  const { wearables, selectedId, pierceKind, pierceSides } = useBodyStore(
    useShallow((s) => ({
      wearables: s.wearableAttachments,
      selectedId: s.selectedWearableId,
      pierceKind: s.pierceKind,
      pierceSides: s.pierceSides,
    }))
  );
  const {
    setPierceKind,
    setPierceSides,
    addWearableAttachment,
    updateWearableTag,
    removeWearableAttachment,
    clearWearableAttachments,
    setSelectedWearableId,
    setStatusToast,
  } = useBodyStore.getState();

  const selected = wearables.find((w) => w.id === selectedId) ?? wearables[0] ?? null;

  const handleAddSamplePreset = async (presetId: string) => {
    const preset = SAMPLE_WEARABLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setLoadingPresetId(presetId);
    try {
      const parsed = await loadSampleWearablePreset(preset);
      addWearableAttachment(parsed);
      setStatusToast({ tone: 'ok', message: `Attached sample ${preset.label} (${preset.tag.bindingMode}).` });
    } catch (err) {
      setStatusToast({
        tone: 'error',
        message: `Sample load failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setLoadingPresetId(null);
    }
  };

  const handleExportManifest = () => {
    const json = serializeWardrobeManifest(wearables);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wardrobe.manifest.json';
    a.click();
    URL.revokeObjectURL(url);
    setStatusToast({ tone: 'ok', message: `Exported wardrobe.manifest.json (${wearables.length} wearables).` });
  };

  const handleExportSelectedGlb = async () => {
    if (!selected) return;
    setExportingGlb(true);
    try {
      const { buffer, valid, errors } = await exportTaggedWearableGlb(selected);
      if (!valid) {
        setStatusToast({ tone: 'error', message: `KHR Wearable validation failed: ${errors[0]}` });
        return;
      }
      triggerBinaryDownload(buffer, `${selected.name}_khr_tagged.glb`);
      setStatusToast({
        tone: 'ok',
        message: `Exported ${selected.name}_khr_tagged.glb (${(buffer.byteLength / 1024).toFixed(1)} kB).`,
      });
    } finally {
      setExportingGlb(false);
    }
  };

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-gizmo)]">
          Wearables &amp; KHR Tagging ({wearables.length})
        </span>
        <div className="flex items-center gap-1">
          {onOpenWearablePicker && (
            <button
              type="button"
              onClick={onOpenWearablePicker}
              className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--surface-control)] border border-[var(--accent-gizmo)] text-[var(--accent-gizmo)] hover:opacity-90 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Import .GLB</span>
            </button>
          )}
          {wearables.length > 0 && (
            <button
              type="button"
              onClick={clearWearableAttachments}
              title="Clear all wearables"
              className="p-1 rounded bg-[var(--surface-control)] border border-rose-500/40 text-rose-300 hover:bg-rose-950/50 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <label className="flex items-center justify-between text-[10px] font-mono text-[var(--ink-muted)]">
          <span>Jewelry N-gon</span>
          <span>
            {pierceSides}-gon {pierceSides <= 8 ? 'SD' : pierceSides >= 20 ? 'HD' : 'MD'}
          </span>
        </label>
        <input
          type="range"
          min={JEWELRY_SIDES_MIN}
          max={JEWELRY_SIDES_MAX}
          step={1}
          value={pierceSides}
          onChange={(e) => setPierceSides(clampJewelrySides(Number(e.target.value)))}
          className="w-full accent-[var(--accent-gizmo)]"
        />
        <p className="text-[10px] font-mono text-[var(--ink-muted)]">
          {pierceKind ? 'Next body click places one. Click the kind again to stop.' : 'Pick a kind, then click the body.'}
        </p>
        <div className="flex flex-wrap gap-1">
          {(
            [
              ['barbell', 'Barbell'],
              ['ring', 'Ring'],
              ['ear-stud', 'Stud'],
            ] as Array<[JewelryKind, string]>
          ).map(([kind, label]) => {
            const on = pierceKind === kind;
            return (
              <button
                key={kind}
                type="button"
                disabled={!activeRig}
                title={activeRig ? label : 'Load a body first'}
                onClick={() => {
                  if (!activeRig) return;
                  setPierceKind(on ? null : kind);
                }}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  on
                    ? 'bg-[var(--surface-control)] border-[var(--accent-valid)] text-[var(--accent-valid)]'
                    : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {on ? `✓ ${label}` : label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick sample Tripo gear chips */}
      <div className="flex flex-wrap gap-1">
        {SAMPLE_WEARABLE_PRESETS.map((preset) => {
          const alreadyMounted = wearables.some((w) => w.fileName === preset.fileName);
          return (
            <button
              key={preset.id}
              type="button"
              disabled={loadingPresetId !== null}
              onClick={() => {
                if (alreadyMounted) {
                  const hit = wearables.find((w) => w.fileName === preset.fileName);
                  if (hit) removeWearableAttachment(hit.id);
                } else {
                  void handleAddSamplePreset(preset.id);
                }
              }}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors ${
                alreadyMounted
                  ? 'bg-[var(--surface-control)] border-[var(--accent-valid)] text-[var(--accent-valid)]'
                  : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {alreadyMounted ? `✓ ${preset.label}` : `+ ${preset.label}`}
            </button>
          );
        })}
      </div>

      {wearables.length === 0 ? (
        <div className="p-2.5 rounded border border-dashed border-[var(--border-hairline)] text-[11px] text-[var(--ink-muted)] font-mono">
          Drop external <span className="text-[var(--ink-primary)]">.glb</span> wearables onto the viewport or click{' '}
          <span className="text-[var(--ink-primary)]">+ Wearable</span> above.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1">
            {wearables.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setSelectedWearableId(w.id)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer truncate max-w-[9.5rem] ${
                  selected?.id === w.id
                    ? 'bg-[var(--surface-control)] border-[var(--accent-signal)] text-[var(--accent-signal)]'
                    : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] text-[var(--ink-primary)]'
                }`}
              >
                {w.name}
              </button>
            ))}
          </div>

          {selected && (
            <div className="p-2 rounded bg-[var(--surface-canvas)] border border-[var(--border-hairline)] space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5">
                  <span className="block text-[10px] uppercase text-[var(--ink-muted)]">Binding Mode</span>
                  <select
                    className={selectCls}
                    value={selected.tag.bindingMode}
                    onChange={(e) =>
                      updateWearableTag(selected.id, { bindingMode: e.target.value as WearableBindingMode })
                    }
                  >
                    {BINDING_MODES.map(([val, lbl]) => (
                      <option key={val} value={val}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-0.5">
                  <span className="block text-[10px] uppercase text-[var(--ink-muted)]">Target Bone</span>
                  <select
                    className={selectCls}
                    value={selected.tag.targetBone}
                    onChange={(e) =>
                      updateWearableTag(selected.id, { targetBone: e.target.value as VrmHumanoidBoneName })
                    }
                  >
                    {TARGET_BONES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Scale & Y-Offset front-and-center */}
              <div className="space-y-1.5 font-mono tabular-nums text-[11px]">
                <label className="flex items-center justify-between gap-2">
                  <span className="text-[var(--ink-muted)]">Scale {selected.tag.scale.toFixed(2)}x</span>
                  <input
                    type="range"
                    min={0.1}
                    max={3.0}
                    step={0.02}
                    value={selected.tag.scale}
                    onChange={(e) => updateWearableTag(selected.id, { scale: Number(e.target.value) })}
                    className="w-36"
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="text-[var(--ink-muted)]">Y Offset {selected.tag.offset[1].toFixed(2)}m</span>
                  <input
                    type="range"
                    min={-1.5}
                    max={1.5}
                    step={0.005}
                    value={selected.tag.offset[1]}
                    onChange={(e) =>
                      updateWearableTag(selected.id, {
                        offset: [selected.tag.offset[0], Number(e.target.value), selected.tag.offset[2]],
                      })
                    }
                    className="w-36"
                  />
                </label>
                {selected.tag.bindingMode === 'shrinkwrap-skin' && (
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ink-muted)]">Clearance {selected.tag.clearanceMm}mm</span>
                    <input
                      type="range"
                      min={1}
                      max={18}
                      step={1}
                      value={selected.tag.clearanceMm}
                      onChange={(e) => updateWearableTag(selected.id, { clearanceMm: Number(e.target.value) })}
                      className="w-36"
                    />
                  </label>
                )}
              </div>

              <details className="text-[11px]">
                <summary className="cursor-pointer text-[10px] uppercase tracking-wider text-[var(--ink-muted)] hover:text-[var(--ink-primary)]">
                  Fine X / Z &amp; Rotation
                </summary>
                <div className="pt-1.5 space-y-1 font-mono tabular-nums">
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ink-muted)]">X {selected.tag.offset[0].toFixed(2)}m</span>
                    <input
                      type="range"
                      min={-1.0}
                      max={1.0}
                      step={0.005}
                      value={selected.tag.offset[0]}
                      onChange={(e) =>
                        updateWearableTag(selected.id, {
                          offset: [Number(e.target.value), selected.tag.offset[1], selected.tag.offset[2]],
                        })
                      }
                      className="w-36"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ink-muted)]">Z {selected.tag.offset[2].toFixed(2)}m</span>
                    <input
                      type="range"
                      min={-1.0}
                      max={1.0}
                      step={0.005}
                      value={selected.tag.offset[2]}
                      onChange={(e) =>
                        updateWearableTag(selected.id, {
                          offset: [selected.tag.offset[0], selected.tag.offset[1], Number(e.target.value)],
                        })
                      }
                      className="w-36"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ink-muted)]">Yaw {selected.tag.rotationDeg[1].toFixed(0)}°</span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={5}
                      value={selected.tag.rotationDeg[1]}
                      onChange={(e) =>
                        updateWearableTag(selected.id, {
                          rotationDeg: [
                            selected.tag.rotationDeg[0],
                            Number(e.target.value),
                            selected.tag.rotationDeg[2],
                          ],
                        })
                      }
                      className="w-36"
                    />
                  </label>
                </div>
              </details>

              {/* KHR_physics_rigid_bodies & @khr3/body FX Tagging */}
              <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
                <label className="space-y-0.5">
                  <span className="block text-[10px] uppercase text-[var(--ink-muted)]">KHR Physics</span>
                  <select
                    className={selectCls}
                    value={selected.tag.khrPhysics.kind}
                    onChange={(e) =>
                      updateWearableTag(selected.id, {
                        khrPhysics: { ...selected.tag.khrPhysics, kind: e.target.value as KhrPhysicsTagKind },
                      })
                    }
                  >
                    {KHR_PHYSICS_KINDS.map(([val, lbl]) => (
                      <option key={val} value={val}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-0.5">
                  <span className="block text-[10px] uppercase text-[var(--ink-muted)]">@khr3/body FX</span>
                  <select
                    className={selectCls}
                    value={selected.tag.khrFx.kind}
                    onChange={(e) =>
                      updateWearableTag(selected.id, {
                        khrFx: { ...selected.tag.khrFx, kind: e.target.value as KhrFxTagKind },
                      })
                    }
                  >
                    {KHR_FX_KINDS.map(([val, lbl]) => (
                      <option key={val} value={val}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {selected.tag.khrPhysics.kind !== 'none' && (
                <div className="space-y-1 font-mono tabular-nums text-[11px]">
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ink-muted)]">Mass {selected.tag.khrPhysics.massKg.toFixed(2)}kg</span>
                    <input
                      type="range"
                      min={0.05}
                      max={10}
                      step={0.05}
                      value={selected.tag.khrPhysics.massKg}
                      onChange={(e) =>
                        updateWearableTag(selected.id, {
                          khrPhysics: { ...selected.tag.khrPhysics, massKg: Number(e.target.value) },
                        })
                      }
                      className="w-36"
                    />
                  </label>
                </div>
              )}

              {selected.tag.khrFx.kind !== 'none' && (
                <div className="space-y-1 font-mono tabular-nums text-[11px]">
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-[var(--ink-muted)]">FX Rate {selected.tag.khrFx.rate.toFixed(1)}x</span>
                    <input
                      type="range"
                      min={0.2}
                      max={3.0}
                      step={0.1}
                      value={selected.tag.khrFx.rate}
                      onChange={(e) =>
                        updateWearableTag(selected.id, {
                          khrFx: { ...selected.tag.khrFx, rate: Number(e.target.value) },
                        })
                      }
                      className="w-36"
                    />
                  </label>
                </div>
              )}

              <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-[var(--border-hairline)]">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={exportingGlb}
                    onClick={() => void handleExportSelectedGlb()}
                    className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--surface-control)] border border-[var(--accent-valid)] text-[var(--accent-valid)] hover:bg-[var(--accent-valid)] hover:text-[var(--surface-canvas)] cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>{exportingGlb ? '…' : 'Tagged .GLB'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportManifest}
                    className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--surface-control)] border border-[var(--border-hairline)] text-[var(--ink-primary)] hover:border-[var(--ink-muted)] cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Manifest .JSON</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => removeWearableAttachment(selected.id)}
                  className="px-1.5 py-0.5 rounded text-[10px] border border-rose-500/40 text-rose-300 hover:bg-rose-950/40 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
