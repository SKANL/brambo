# Capacity and the admission decision

## Objective and authorized scope
Add the smallest honest substrate for admission control: a pure decision over numbers, the observation that feeds it, and one command that answers a question. Strict TDD. Scope is `decideAdmission`, `observeDiskCapacity`, their exports, and `brambo workspace capacity`. No scheduling, no queueing, no provider integration, no policy about what the floor should be.

## Problem and classification
The 2026-11 machine reached 4.8 GB free with a 50 GB repository on it. Nothing in brambo could answer "may this start" from the machine's actual state, and the numbers that matter were never separable: free space, bytes already promised to work in flight, what the work will occupy, and what must survive it. Bundling those into one heuristic is how a tool ends up optimistic exactly when the disk is full.

## Constraints and route
Strict TDD: observed RED -> GREEN -> REFACTOR. The decision is PURE and every number is an input, including `reservedBytes`: a function that read shared state would answer differently for two callers in the same tick. Every field is validated, because a negative free space or a non-finite requirement is a measurement bug and admitting on it turns a broken reading into a granted request. `observeDiskCapacity` reads `bavail`, not `bfree`, so root-reserved blocks are not reported as available. The CLI prints the verdict and never acts. Scheduling is explicitly out of scope: it needs a size-estimate policy and a queueing rule that this task does not invent. Initial forecast: 180-240 authored changed lines.

## Tasks
- [x] T1: Observe RED for the decision and the observation.
- [x] T2: GREEN for `decideAdmission`, including the boundary and every invalid input.
- [x] T3: GREEN for `observeDiskCapacity` against a real volume, and for absence.
- [x] T4: GREEN for `brambo workspace capacity`, its three flags and its exit codes.
- [x] T5: Re-run the repository gate, the build, the consumer proof and the docs gate.

## Applicable checks and acceptance
- `pnpm --filter @brambodev/resources test`
- `pnpm --filter @brambodev/cli test`
- `pnpm check`, `pnpm build && pnpm proof:consumer-install`, `pnpm docs:check`

Acceptance: a request is admitted exactly when cost against zero or positive headroom and denied with a positive shortfall when the floor would be eaten; the boundary where headroom equals the floor admits; bytes promised to work in flight move the answer; a negative or non-finite input is a `RangeError`; the observation reports a real positive free-and-total pair for an existing volume and `absent` for one that is not there; the command exits 0 on a computed decision whether admit or deny, 1 when no volume exists, and 2 on an unknown flag or a negative byte count. No skipped tests, no test removals.

## Progress and evidence
- RED observed: `test/capacity.test.ts` failed 7/7 with `TypeError: decideAdmission is not a function`.
- A test I wrote was corrected rather than the code: `observeDiskCapacity` returns a discriminated union so absence is typed, and the assertion now narrows on `kind` instead of reading fields a union does not guarantee. No criterion changed.
- GREEN: `resources` 40 passed, typecheck and lint 0.
- CLI: `workspace-capacity` 5 passed. The first run returned 1 because the project's state directory did not exist yet and the observation answered `absent`; that is the ordinary first-run state of a store nothing has written to, and the question is about the VOLUME, so the command now falls back to the project directory and reports which path it measured.
- Two declared sets had to grow, both because the composition genuinely changed and neither weakened: `session/test/guard.test.ts` now lists `@brambodev/resources` among the packages session composes (that guard checks both directions — declared-and-imported — and the re-export is the import), and the consumer proof's installed-dependency map gained the same entry.
- Consumer proof moved `resources` `runs:5 -> runs:7` for the two new modules. The value was read from the failing proof and re-verified green.
- Not authorised here, and deliberately: scheduling, queueing, priorities, per-agent quotas, and hooking admission into `GitWorktreeWorkspaceProvider.create()`. The last one needs a size-estimate policy for a checkout, which is a product decision rather than a measurement.
- Rollback boundary: delete `capacity.ts`, its exports, the CLI noun and the session re-export; nothing stored changes shape.
