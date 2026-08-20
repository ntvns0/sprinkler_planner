import './styles.css';
import { normalizePlan, seedPlan } from './plan-state.js';
import {
  animate,
  fitPropertyInView,
  resize,
  setCameraPreset
} from './scene-manager.js';
import { initIcons, updateCoverageOutputs } from './ui-bindings.js';
import { initEventListeners, runRenderPlan } from './interaction-controller.js';

initIcons();
initEventListeners();
seedPlan();
normalizePlan();
resize();
runRenderPlan();
updateCoverageOutputs();
setCameraPreset('right', false);
fitPropertyInView();
animate(0);
