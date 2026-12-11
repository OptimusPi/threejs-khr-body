# `threejs-khr-body` — GLB-First Character, Wearable Binding & KHR Physics Pipeline

GLB-first asset pipeline (`Import → Fit/Bind → Tag KHR Physics/FX → Export`) for importing `.glb` / `.vrm` basemeshes and wearables with original PBR materials preserved, binding gear onto 55-bone VRM 1.0 skeletons, tagging `KHR_physics_rigid_bodies` and `@khr3/body` FX emitters, testing in live pose / ragdoll / IK / Arena modes, and exporting validated `.glb`, `.vrm`, and `wardrobe.manifest.json` bundles.

## Pipeline Modules

- **GLB / VRM Character Importer & Auto-Rigger** — [`./src/engine/bodyImporter.ts`](./src/engine/bodyImporter.ts) & [`./src/engine/vrmSkeleton.ts`](./src/engine/vrmSkeleton.ts)
  - Preserves native glTF meter scale (`1.0x` baked to `[1, 1, 1]` node transforms) and original PBR textures across VRM 1.0, VRM 0.x (`-Z` → `+Z`), Mixamo, Rigify (`DEF-*`), VRoid (`J_Bip_*`), MPFB, meshopt `.glb`s, unrigged static `.glb` basemeshes, and the 5 bundled 73-bone rigged Rodin villagers (`Teala`, `Adventurer`, `Blacksmith`, `TurnipWizard`, `BucketGuard`).
- **External Wearable Binding & KHR Tagging** — [`./src/engine/wearableImporter.ts`](./src/engine/wearableImporter.ts) & [`./src/components/WearableTaggerPanel.tsx`](./src/components/WearableTaggerPanel.tsx)
  - Supports `weight-transfer`, `shrinkwrap-skin` (`three-mesh-bvh` XPBD), `socket-rigid` (bone parent), and `surface-pin` (piercings/badges), `KHR_physics_rigid_bodies` (`holster-snap`, `hinge-open-close`, `armor-collider`), `@khr3/body` FX emitters (`smoke`, `sparkles`, `jetpack-exhaust`), standalone tagged `.glb` export, and `wardrobe.manifest.json` import/export.
- **Kinematics, SpringBone & Ragdoll Exporters** — [`./src/engine/ikSolver.ts`](./src/engine/ikSolver.ts), [`./src/engine/fingerPoser.ts`](./src/engine/fingerPoser.ts), [`./src/engine/springBoneSolver.ts`](./src/engine/springBoneSolver.ts), [`./src/engine/skinToRigidRagdoll.ts`](./src/engine/skinToRigidRagdoll.ts), [`./src/engine/bodyExporter.ts`](./src/engine/bodyExporter.ts)
- **Embodied 1P / 3P Arms** — [`./src/engine/embodiedArms.ts`](./src/engine/embodiedArms.ts) & [`./src/components/ArenaGymnasiumScene.tsx`](./src/components/ArenaGymnasiumScene.tsx)
  - One visible rig drives both perspectives. Live launcher palm anchors pose the real arms and fingers with calibrated wrist frames, forearm roll, reachable forend targeting, and a close support-grip fallback.
- **Full-Height Viewport & Collapsible Side Inspector** — [`./src/App.tsx`](./src/App.tsx), [`./src/components/BodyLabDock.tsx`](./src/components/BodyLabDock.tsx), [`./src/components/BodyWorkbenchScene.tsx`](./src/components/BodyWorkbenchScene.tsx), [`./src/components/WearableFxEmitters.tsx`](./src/components/WearableFxEmitters.tsx), [`./src/components/GarmentAtelierScene.tsx`](./src/components/GarmentAtelierScene.tsx), [`./src/components/ArenaGymnasiumScene.tsx`](./src/components/ArenaGymnasiumScene.tsx)

## Scripts

```bash
npm install
npm run dev      # Start workbench on http://localhost:3002
npm run lint     # TypeScript strict check (tsc --noEmit)
npm test         # Run GLB import, wearable binding, KHR physics/FX, IK & VRM tests
npm run build    # Production Vite bundle
```
