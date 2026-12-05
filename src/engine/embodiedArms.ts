import * as THREE from 'three';
import type { BuiltBodyRig, FingerPoseTag } from '../types/bodySchema';
import type { BodyFingerPoser } from './fingerPoser';
import { applyForearmRollConstraint, solveTwoBoneIk } from './ikSolver';

export interface EmbodiedRollBones {
  readonly left?: THREE.Bone;
  readonly right?: THREE.Bone;
  readonly axis: 'X' | 'Y' | 'Z';
}

export type EmbodiedArmPose = (
  primaryAnchor: THREE.Object3D | null,
  supportAnchor: THREE.Object3D | null,
  twoHanded: boolean,
  poleRightWorld: THREE.Vector3,
  poleLeftWorld: THREE.Vector3,
  poseTag: FingerPoseTag,
  triggerSqueeze: number
) => void;

const _supportOffset = new THREE.Vector3();
const _primaryPosition = new THREE.Vector3();
const _supportPosition = new THREE.Vector3();
const _primaryQuaternion = new THREE.Quaternion();
const _supportQuaternion = new THREE.Quaternion();
const _parentQuaternion = new THREE.Quaternion();
const _targetQuaternion = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _rightGripOffset = new THREE.Quaternion()
  .setFromAxisAngle(_axisZ, Math.PI * 0.5)
  .multiply(new THREE.Quaternion().setFromAxisAngle(_axisY, -Math.PI * 0.5));
const _leftGripOffset = new THREE.Quaternion()
  .setFromAxisAngle(_axisZ, -Math.PI * 0.5)
  .multiply(new THREE.Quaternion().setFromAxisAngle(_axisY, Math.PI * 0.5));

export function resolveGripQuaternion(
  anchorWorld: THREE.Quaternion,
  side: 'left' | 'right',
  out: THREE.Quaternion
): THREE.Quaternion {
  return out.copy(anchorWorld).multiply(side === 'right' ? _rightGripOffset : _leftGripOffset).normalize();
}

export function resolveSupportPalmPosition(
  primaryWorld: THREE.Vector3,
  primaryQuaternion: THREE.Quaternion,
  twoHanded: boolean,
  out: THREE.Vector3
): THREE.Vector3 {
  _supportOffset.set(
    twoHanded ? 0.04 : 0.07,
    twoHanded ? -0.02 : -0.025,
    twoHanded ? 0.04 : 0.025
  );
  return out.copy(_supportOffset).applyQuaternion(primaryQuaternion).add(primaryWorld);
}

function poseArm(
  upperArm: THREE.Bone | undefined,
  lowerArm: THREE.Bone | undefined,
  hand: THREE.Bone | undefined,
  targetPosition: THREE.Vector3,
  targetQuaternion: THREE.Quaternion,
  side: 'left' | 'right',
  poleWorld: THREE.Vector3,
  rollBone: THREE.Bone | undefined,
  rollAxis: 'X' | 'Y' | 'Z'
): number {
  if (!upperArm || !lowerArm || !hand) return 0;
  const reachError = solveTwoBoneIk(upperArm, lowerArm, hand, targetPosition, poleWorld, 1);
  if (hand.parent) {
    resolveGripQuaternion(targetQuaternion, side, _targetQuaternion);
    hand.parent.getWorldQuaternion(_parentQuaternion);
    _targetQuaternion.premultiply(_parentQuaternion.invert()).normalize();
    hand.quaternion.copy(_targetQuaternion);
    hand.updateMatrixWorld(true);
  }
  if (rollBone) applyForearmRollConstraint(rollBone, hand, rollAxis, 0.5);
  return reachError;
}

/** Creates a reusable, allocation-free weapon-grip poser for one real character rig. */
export function createEmbodiedArmPoser(
  rig: BuiltBodyRig,
  fingerPoser: BodyFingerPoser,
  rollBones: EmbodiedRollBones
): EmbodiedArmPose {
  const bones = rig.bones;
  return (
    primaryAnchor,
    supportAnchor,
    twoHanded,
    poleRightWorld,
    poleLeftWorld,
    poseTag,
    triggerSqueeze
  ) => {
    if (!primaryAnchor) return;
    primaryAnchor.getWorldPosition(_primaryPosition);
    primaryAnchor.getWorldQuaternion(_primaryQuaternion);

    if (supportAnchor) {
      supportAnchor.getWorldPosition(_supportPosition);
      supportAnchor.getWorldQuaternion(_supportQuaternion);
    } else {
      resolveSupportPalmPosition(_primaryPosition, _primaryQuaternion, twoHanded, _supportPosition);
      _supportQuaternion.copy(_primaryQuaternion);
    }

    poseArm(
      bones.rightUpperArm,
      bones.rightLowerArm,
      bones.rightHand,
      _primaryPosition,
      _primaryQuaternion,
      'right',
      poleRightWorld,
      rollBones.right,
      rollBones.axis
    );
    const supportReachError = poseArm(
      bones.leftUpperArm,
      bones.leftLowerArm,
      bones.leftHand,
      _supportPosition,
      _supportQuaternion,
      'left',
      poleLeftWorld,
      rollBones.left,
      rollBones.axis
    );
    if (supportReachError > 0.025) {
      resolveSupportPalmPosition(_primaryPosition, _primaryQuaternion, twoHanded, _supportPosition);
      _supportQuaternion.copy(_primaryQuaternion);
      poseArm(
        bones.leftUpperArm,
        bones.leftLowerArm,
        bones.leftHand,
        _supportPosition,
        _supportQuaternion,
        'left',
        poleLeftWorld,
        rollBones.left,
        rollBones.axis
      );
    }
    fingerPoser.apply(poseTag, triggerSqueeze, 1);
  };
}
