import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { runBrambo } from '../src/run.ts'
import type { RunCommandOptions } from '../src/run.ts'

const projects: string[] = []
afterAll(async () => {
  for (const project of projects) await rm(project, { recursive: true, force: true })
})

function capture(): RunCommandOptions & { out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  return { stdout: (line) => out.push(line), stderr: (line) => err.push(line), out, err }
}

async function project(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'brambo-cli-ws-capacity-'))
  projects.push(dir)
  return dir
}

describe('brambo workspace capacity', () => {
  it('reports the volume the project state lives on', async () => {
    const dir = await project()
    const io = capture()
    const code = await runBrambo(['workspace', 'capacity'], { cwd: dir, ...io })

    expect(code).toBe(0)
    const report = JSON.parse(io.out.join('\n')) as {
      capacity: { kind: string; freeBytes: number; totalBytes: number }
      decision?: unknown
    }
    expect(report.capacity.kind).toBe('measured')
    expect(report.capacity.freeBytes).toBeGreaterThan(0)
    expect(report.decision).toBeUndefined()
  })

  it('admits a request that leaves the floor intact', async () => {
    const dir = await project()
    const io = capture()
    const code = await runBrambo(
      ['workspace', 'capacity', '--need-bytes', '1', '--reserve-floor-bytes', '0'],
      { cwd: dir, ...io },
    )

    expect(code).toBe(0)
    const report = JSON.parse(io.out.join('\n')) as { decision: { kind: string; headroomBytes: number } }
    expect(report.decision.kind).toBe('admit')
    expect(report.decision.headroomBytes).toBeGreaterThanOrEqual(0)
  })

  it('denies an impossible request and still exits 0, because a denial is an answer', async () => {
    const dir = await project()
    const io = capture()
    const code = await runBrambo(
      ['workspace', 'capacity', '--need-bytes', '9223372036854775807', '--reserve-floor-bytes', '1'],
      { cwd: dir, ...io },
    )

    expect(code).toBe(0)
    const report = JSON.parse(io.out.join('\n')) as {
      decision: { kind: string; reason: string; shortfallBytes: number }
    }
    expect(report.decision.kind).toBe('deny')
    expect(report.decision.reason).toBe('insufficient-headroom')
    expect(report.decision.shortfallBytes).toBeGreaterThan(0)
  })

  it('counts bytes already promised to work in flight', async () => {
    const dir = await project()
    const io = capture()
    const code = await runBrambo(
      ['workspace', 'capacity', '--need-bytes', '1', '--reserved-bytes', '9223372036854775807'],
      { cwd: dir, ...io },
    )

    expect(code).toBe(0)
    const report = JSON.parse(io.out.join('\n')) as { decision: { kind: string } }
    expect(report.decision.kind).toBe('deny')
  })

  it('rejects an unknown flag and a negative byte count with exit 2', async () => {
    const dir = await project()
    for (const argv of [
      ['workspace', 'capacity', '--nope'],
      ['workspace', 'capacity', '--need-bytes', '-1'],
    ]) {
      const io = capture()
      expect(await runBrambo(argv, { cwd: dir, ...io })).toBe(2)
    }
  })
})
