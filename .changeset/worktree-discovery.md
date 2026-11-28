---
'@brambodev/workspace-git-worktree': minor
'@brambodev/cli': minor
---

Add `discoverWorktrees`, the verb that sees the machine. It finds git worktrees by structure under caller-supplied roots, attributes each to the repository its `.git` file names through `git rev-parse --git-common-dir`, and reports whether brambo holds an ownership record for it. Measurement is opt-in because a scan costs seconds per tree, and a foreign worktree is reported but never a reclaim candidate: removal without a record is removal without consent.

`brambo workspace discover [--root <path>]... [--max-depth <n>] [--measure]` exposes it. It writes nothing and removes nothing.

This closes a blind spot that was measured, not argued: on the machine that motivated the reclaim work, `~/.brambo` did not exist, no project had a state directory, and the ledger held zero records, while 101 worktrees existed. Every one of them was foreign.
