# Discover worktrees brambo does not own

## Objective and authorized scope
Make the audit able to see the machine. Add `discoverWorktrees`, which finds git worktrees by structure under caller-supplied roots, attributes each to the repository its `.git` file names, and reports whether brambo holds an ownership record for it. Strict TDD. Report only: discovery never removes, never adopts and never writes. No new noun beyond `brambo workspace discover`.

## Problem and classification
The remediation this repository shipped is blind to the disease it was written for. Verified on the machine that motivated it: `~/.brambo` does not exist, no project has a `.brambo` state directory, and the worktree ledger holds **zero** records. Every one of the 101 worktrees reclaimed in 2026-11 was created by something else — a Codex CLI worktree, an ad-hoc `*-worktrees` farm, a hand command. `auditWorktrees`, `expiredWorktrees` and `reclaimExpired` therefore answer "nothing to report" on that machine, correctly and uselessly.

The earlier audit under-reported for a second reason worth recording: it scanned `C:\code` to depth 3, while brambo's own store sits at `<project>/.brambo/workspaces/trees/w-N`, which is depth 5. Discovery must take depth as an input rather than assume one.

The cause is not a missing lease. It is that every owning tool creates worktrees in its own place, and no one enumerates them. Leases govern a population brambo controls; discovery is what lets brambo see the population it does not.

## Constraints and route
Strict TDD: observed RED -> GREEN -> REFACTOR. Attribution comes from git itself (`rev-parse --git-common-dir`), not from a directory naming convention: a name is not evidence of who made a tree. Discovery STOPS descending at a worktree root, so a checkout's own subdirectories are never reported as further worktrees. Reparse points are not followed, matching the scanner's rule. Measurement is OFF by default and opt-in: measuring every worktree costs seconds each (measured ~4s for 110k files), and an audit that takes ten minutes is one nobody runs. Ownership is decided by a `knownPaths` set the caller supplies from its own ledger, so this module never reads brambo's state layout. Initial forecast: 220-280 authored changed lines.

## Tasks
- [x] T1: Observe RED for discovery with attribution and ownership.
- [x] T2: GREEN for discovery: two roots, ownership split, no descent into a worktree.
- [x] T3: GREEN for depth, missing roots, reparse safety and opt-in measurement.
- [x] T4: GREEN for `brambo workspace discover`.
- [x] T5: Re-run the repository gate, build, consumer proof and docs.

## Applicable checks and acceptance
- `pnpm --filter @brambodev/workspace-git-worktree test`
- `pnpm --filter @brambodev/cli test`
- `pnpm check`, `pnpm build && pnpm proof:consumer-install`, `pnpm docs:check`

Acceptance: every worktree under the roots is reported with the repository path its `.git` file names; a path in `knownPaths` is `brambo` and every other is `foreign`; the walk does not report a checkout's own subdirectories; `maxDepth` bounds the walk; a missing root contributes nothing and does not fail the pass; a junction is not followed; without `measure` no tree is scanned and with it the measurement carries unique bytes. No skipped tests, no test removals.

## Progress and evidence
- The premise correction that produced this task: verified `TOTAL records Brambo: 0` across every `.brambo` under `C:\code` and `~/.brambo` absent, against 101 reclaimed worktrees. Recorded because the earlier task files assume brambo-owned population and that assumption is false on the machine in question.
- RED observed: `test/discover.test.ts` failed 8/8 with `TypeError: discoverWorktrees is not a function`.
- GREEN: discovery 8/8 against a real bare remote, a real repository and real `git worktree add --detach` checkouts. Attribution resolves `repositoryPath` to the repository the `.git` file names; `knownPaths` splits ownership without reading brambo's state layout; a checkout's own nested `src/nested` is not reported; `maxDepth: 1` finds nothing at `deep/deeper/wt` while `maxDepth: 4` finds it; a missing root contributes nothing and does not fail; a junction loop at the root yields exactly the one real worktree; measurement is absent unless asked and carries unique bytes when it is.
- CLI: `workspace-discover` 4/4 — a foreign worktree is reported with its repository and no measurement, a ledger record flips the same path to `brambo`, `--measure` opts in, an unknown flag exits 2.
- Consumer proof moved `workspace-git-worktree` `runs:15 -> runs:17`; the value was read from the failing proof and re-verified green. `docs:check` exit 0.
- Repository gate green: 29 package suites, 0 failures.
- Deliberately not done: ADOPTING a foreign worktree. Writing a record that claims ownership of a tree brambo did not create would hand the reclaim verb power over somebody else's checkout, and the safe answer for those is that a human decides.
- Rollback boundary: delete `discover.ts`, its export and its test, the CLI noun, and `ownedWorktreePaths`; no stored state changes shape.
