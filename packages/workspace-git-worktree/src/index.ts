export {
  GitWorktreeWorkspaceProvider,
  inspectWorktrees,
  removeWorktree,
  type ClaimedWorktree,
  type GitWorktreeWorkspaceProviderOptions,
  type InterruptedRemoval,
  type UnclaimedDirectory,
  type WorktreeInspection,
  type WorktreeOutcome,
  type WorktreeOutcomeKind,
} from './git-worktree-provider.ts'
export { WorktreeLedger, type WorktreeRecord, type WorktreeRemovalIntent } from './ledger.ts'
export {
  expiredWorktrees,
  expiryOf,
  type ExpiryOptions,
  type ExpiryVerdict,
} from './expiry.ts'
export {
  auditWorktrees,
  observeWorktree,
  ownedWorktreePaths,
  planVerdict,
  type ObservedWorktree,
  type WorktreeAudit,
  type WorktreeAuditEntry,
  type WorktreeObservation,
} from './audit.ts'
export {
  reclaimExpired,
  type ReclaimDecision,
  type ReclaimOptions,
  type ReclaimOutcome,
  type ReclaimReport,
} from './reclaim.ts'
export {
  discoverWorktrees,
  type DiscoveredWorktree,
  type DiscoverOptions,
  type DiscoveryResult,
} from './discover.ts'
export {
  WORKSPACE_CONFIG_KEY,
  WORKSPACE_PLUGIN_ID,
  WORKSPACE_CONFIG_WARNING_EVENT,
  WORKSPACE_SERVICE,
  createGitWorktreeWorkspacePlugin,
  type GitWorktreeWorkspacePluginOptions,
  type WorkspaceConfigWarning,
  type WorkspacePlugin,
} from './plugin.ts'
