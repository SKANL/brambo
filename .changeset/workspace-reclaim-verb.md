---
'@brambodev/workspace-git-worktree': minor
'@brambodev/cli': minor
---

Add automatic reclamation of a lapsed lease. `reclaimExpired` audits, selects only the worktrees whose lease lapsed AND whose git state is safe, and either describes them or removes them through `removeWorktree`, which re-reads git at removal time and refuses a tree that changed since the audit. Nothing is forced and a refusal is returned as a value so one worktree cannot abandon the rest of the pass.

`brambo workspace reclaim [--ttl-hours <n>] [--apply]` exposes it: dry-run by default, the same way `brambo remediate` is, and a pass that reports any refusal exits 1 rather than hiding it behind a zero.
