import { defaultExclude, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // ponytail: one setting. `setupFiles` runs before every test file in this
    // package and points the OS home directory at an empty temp directory, so no
    // assertion here can be decided by the `~/.brambo` of whoever ran the suite.
    setupFiles: ['./test/isolate-home.ts'],
    // vitest 4 dropped `**/dist/**` from `defaultExclude` (2 and 3 carried it).
    // Nothing under `src/` is a test file today, so this changes nothing now —
    // it stops the first colocated `*.test.ts` anyone adds from being collected
    // twice on every machine that has run the build.
    exclude: [...defaultExclude, '**/dist/**'],
    // The workspace verbs that drive real `git` (`workspace-reclaim`,
    // `worktree-*`) spawn `git init`, `commit`, `push`, `fetch` and
    // `worktree add`, and under `pnpm check` every package runs at once. The same
    // suite passes comfortably alone and measured past the 5s default there,
    // which is the shape of a clock that is too tight rather than a test that is
    // too slow. `@brambodev/workspace-git-worktree` carries the identical setting
    // for the identical reason.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
  // `@brambodev/*` resolves to SOURCE inside this repository through one custom
  // export condition, the same name `tsconfig.base.json` sets. Without it vitest
  // reads each manifest's `default` — `dist/` — and the whole suite would demand
  // a build before it could run.
  //
  // Under `ssr`, not `resolve`: vitest 4 drives the node environment through the
  // SSR pipeline, and `resolve.conditions` alone was measured not to reach it
  // (it still failed with "Failed to resolve entry for package @brambodev/kernel").
  ssr: { resolve: { conditions: ['brambo-source'] } },
})
