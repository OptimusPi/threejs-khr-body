import { useState } from 'react';
import { Download, UserRoundPlus } from 'lucide-react';
import {
  DEFAULT_PERSON_PARAMETERS,
  exportPersonGLB,
  generatePerson,
  type PersonParameters,
} from '../engine/people/index';
import { triggerBinaryDownload } from '../engine/bodyExporter';
import { useBodyStore } from '../store/useBodyStore';

const CONTROLS: Array<{
  key: keyof PersonParameters;
  label: string;
  min: number;
  max: number;
  step: number;
}> = [
  { key: 'heightM', label: 'Height', min: 0.8, max: 2.3, step: 0.01 },
  { key: 'shoulderWidth', label: 'Shoulders', min: 0.75, max: 1.35, step: 0.01 },
  { key: 'hipWidth', label: 'Hips', min: 0.75, max: 1.35, step: 0.01 },
  { key: 'armLength', label: 'Arms', min: 0.85, max: 1.15, step: 0.01 },
  { key: 'legLength', label: 'Legs', min: 0.9, max: 1.1, step: 0.01 },
  { key: 'chestDepth', label: 'Chest depth', min: 0.75, max: 1.4, step: 0.01 },
  { key: 'waistDepth', label: 'Waist depth', min: 0.75, max: 1.4, step: 0.01 },
  { key: 'muscle', label: 'Muscle', min: 0.75, max: 1.5, step: 0.01 },
];

export function KolmogorovPeoplePanel() {
  const [parameters, setParameters] = useState<PersonParameters>({ ...DEFAULT_PERSON_PARAMETERS });
  const [busy, setBusy] = useState<'mount' | 'download' | null>(null);

  const build = async (mode: 'mount' | 'download') => {
    if (busy) return;
    setBusy(mode);
    const person = generatePerson(parameters);
    try {
      const buffer = await exportPersonGLB(person);
      const fileName = `KolmogorovPerson_${parameters.heightM.toFixed(2)}m.glb`;
      if (mode === 'mount') {
        useBodyStore.getState().patchAnthropometrics({
          heightM: parameters.heightM,
          shoulderScale: parameters.shoulderWidth,
          limbThickness: parameters.muscle,
        });
        useBodyStore.getState().setUploadedBody({
          name: fileName,
          ext: 'glb',
          buffer,
          uploadedAt: Date.now(),
        });
        useBodyStore.getState().setStatusToast({
          tone: 'ok',
          message: `Generated ${person.triangles.toLocaleString()}-triangle rigged person · ${person.bones} bones.`,
        });
      } else {
        triggerBinaryDownload(buffer, fileName);
        useBodyStore.getState().setStatusToast({ tone: 'ok', message: `Exported ${fileName}.` });
      }
    } catch (error) {
      useBodyStore.getState().setStatusToast({
        tone: 'error',
        message: `People generator failed: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      person.dispose();
      setBusy(null);
    }
  };

  return (
    <section className="space-y-2 pb-3 border-b border-[var(--border-hairline)]">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-signal)]">
        Kolmogorov People · Native TS
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono text-[10px] tabular-nums">
        {CONTROLS.map((control) => (
          <label key={control.key} className="space-y-0.5">
            <span className="flex justify-between gap-1 text-[var(--ink-muted)]">
              <span>{control.label}</span>
              <span>{parameters[control.key].toFixed(2)}{control.key === 'heightM' ? 'm' : '×'}</span>
            </span>
            <input
              type="range"
              min={control.min}
              max={control.max}
              step={control.step}
              value={parameters[control.key]}
              onChange={(event) => setParameters((current) => ({
                ...current,
                [control.key]: Number.parseFloat(event.target.value),
              }))}
              className="w-full"
            />
          </label>
        ))}
      </div>
      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void build('mount')}
          className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-[var(--accent-signal)] text-[var(--surface-canvas)] disabled:opacity-50 cursor-pointer"
        >
          <UserRoundPlus className="w-3.5 h-3.5" />
          {busy === 'mount' ? 'Generating…' : 'Generate + Mount'}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void build('download')}
          title="Generate and download rigged GLB"
          className="px-2 py-1 rounded bg-[var(--surface-control)] border border-[var(--border-hairline)] text-[var(--ink-primary)] disabled:opacity-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="text-[9px] font-mono text-[var(--ink-muted)]">
        Invisible scaffold → barycentric Dreamcast++ proxy → rigged GLB → existing importer
      </div>
    </section>
  );
}
