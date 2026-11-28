# Reclaim a lapsed lease

## Objective and authorized scope
Turn the audit into a decision. `reclaimExpired` removes every worktree whose lease lapsed and whose git state is safe, and `brambo workspace reclaim [--ttl-hours <n>] [--apply]` exposes it. Strict TDD. Nothing is forced, nothing is scheduled, and no capacity policy is invented here.

## Problem and classification
The audit could report and the lease could lapse, but the pair produced no action: a machine could accumulate exactly the 101 worktrees the 2026-11 pass found while every tool said "needs review". A verb that names one id at a time would not help either, because the failure is that nobody enumerates them by hand.

## Constraints and route
Strict TDD: observed RED -> GREEN -> REFACTOR. Two independent gates, and neither is removed by the other: eligibility comes from the plan (lapsed lease plus `classifyWorktree` reclaimable), and the removal itself goes through `removeWorktree`, which re-reads git at removal time and refuses a dirty tree or an unreachable commit. Dry-run is the default and `--apply` the only way to act, matching `brambo remediate`. A directory that is gone is never eligible: absence cannot prove where a commit went. Initial forecast: 200-260 authored changed lines.

## Tasks
- [x] T1: Observe RED for the reclaim pass.
- [x] T2: GREEN for `reclaimExpired`, dry-run and applied.
- [x] T3: GREEN for the refusal cases: dirty, held lease, absent directory, mixed set.
- [x] T4: GREEN for `brambo workspace reclaim`, its two flags and its exit code.
- [x] T5: Re-run the repository gate, the build, the consumer proof and the docs gate.

## Applicable checks and acceptance
- `pnpm --filter @brambodev/workspace-git-worktree test`
- `pnpm --filter @brambodev/cli test`
- `pnpm check`, `pnpm build && pnpm proof:consumer-install`, `pnpm docs:check`

Acceptance: without `apply` nothing on disk or in the ledger changes and every eligible entry is reported `would-remove`; with `apply` an eligible tree is removed and its record retired; a dirty tree, a held lease and an absent directory are never removed even when applied; a mixed set reclaims only the eligible member; the CLI exits 2 on an unknown flag and 1 when any removal refused. No skipped tests, no test removals.

## Progress and evidence
- RED observed: `test/reclaim.test.ts` failed 6/6 with `TypeError: reclaimExpired is not a function`.
- A first GREEN attempt failed four assertions, and the cause was the TEST, not the code: `git worktree list` prints forward slashes on Windows while the fixture's `path` carries backslashes. Fixed by comparing normalized listings from `--porcelain`, which is the same shape the provider already parses.
- GREEN: reclaim 6/6 with a real bare remote, a real repository and real detached checkouts. Dry run leaves the tree registered and the record intact; `apply` removes it; a dirty tree, a held lease and a missing directory are each left alone; a mixed set reclaims only the eligible member.
- CLI: `workspace-reclaim` 3/3 — dry run reports `would-remove` and leaves the tree registered, `--apply` removes it, `--force` is rejected with exit 2 because the verb has no force.
- One real CI-shape defect surfaced in the repository gate: under full parallel load the new CLI test exceeded vitest's 5s default while passing alone. The package that already drives real git carries `testTimeout: 60_000` for exactly this reason; the CLI package did not. The same setting was added there rather than raising one test's clock, because the CLI now has several verbs that shell out to git.
- Consumer proof moved `workspace-git-worktree` `runs:14 -> runs:15` for the new module; the value was read from the failing proof and re-verified green.
- Not authorised here: scheduling and admission control. Nothing in this pass looks at capacity, priority or concurrency.
- Rollback boundary: delete `reclaim.ts`, its export and its test, the CLI noun, and the two entry adds; no stored record changes shape.
