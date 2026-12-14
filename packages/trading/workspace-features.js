/** Compatibility exports; workspace use cases do not depend on the trading service. */
export { WorkspaceFeatureService as WorkspaceFeatures } from '../application/src/workspace-features.ts';
export { createWorkspaceFeatures } from '../infrastructure/src/workspace-features-adapters.ts';
