export { generatePerson } from './generatePerson';
export { exportPersonGLB } from './exportPerson';
export { createAnatomicalScaffold } from './anatomicalScaffold';
export { createDreamcastProxy } from './proxyTopology';
export { bindVerticesToScaffold, deformVertices } from './barycentricBind';
export {
  DEFAULT_PERSON_PARAMETERS,
  resolvePersonParameters,
} from './types';
export type {
  BarycentricBinding,
  GeneratedPerson,
  PersonParameters,
} from './types';
