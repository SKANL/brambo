import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { decideAdmission, observeDiskCapacity } from '../src/index.ts'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'brambo-capacity-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const GB = 1024 * 1024 * 1024

describe('decideAdmission', () => {
  it('admits when the request leaves the floor intact', () => {
    const decision = decideAdmission(
      { freeBytes: 100 * GB, reservedBytes: 10 * GB },
      { requiredBytes: 20 * GB, reserveFloorBytes: 5 * GB },
    )
    expect(decision).toEqual({ kind: 'admit', headroomBytes: 70 * GB })
  })

  it('admits exactly when the headroom lands on the floor', () => {
    const decision = decideAdmission(
      { freeBytes: 30 * GB, reservedBytes: 0 },
      { requiredBytes: 20 * GB, reserveFloorBytes: 10 * GB },
    )
    expect(decision).toEqual({ kind: 'admit', headroomBytes: 10 * GB })
  })

  it('denies and names the shortfall when the floor would be eaten', () => {
    const decision = decideAdmission(
      { freeBytes: 30 * GB, reservedBytes: 0 },
      { requiredBytes: 25 * GB, reserveFloorBytes: 10 * GB },
    )
    expect(decision).toEqual({
      kind: 'deny',
      reason: 'insufficient-headroom',
      headroomBytes: 5 * GB,
      shortfallBytes: 5 * GB,
    })
  })

  it('counts bytes already promised to work in flight', () => {
    const decision = decideAdmission(
      { freeBytes: 50 * GB, reservedBytes: 50 * GB },
      { requiredBytes: 1, reserveFloorBytes: 0 },
    )
    expect(decision.kind).toBe('deny')
  })

  it('refuses an impossible measurement instead of admitting on it', () => {
    expect(() =>
      decideAdmission(
        { freeBytes: -1, reservedBytes: 0 },
        { requiredBytes: 0, reserveFloorBytes: 0 },
      ),
    ).toThrow(RangeError)
    expect(() =>
      decideAdmission(
        { freeBytes: 0, reservedBytes: 0 },
        { requiredBytes: Number.NaN, reserveFloorBytes: 0 },
      ),
    ).toThrow(RangeError)
    expect(() =>
      decideAdmission(
        { freeBytes: 0, reservedBytes: 0 },
        { requiredBytes: 0, reserveFloorBytes: -5 },
      ),
    ).toThrow(RangeError)
  })
})

describe('observeDiskCapacity', () => {
  it('reports real free and total bytes for an existing volume', async () => {
    const capacity = await observeDiskCapacity(root)
    expect(capacity.kind).toBe('measured')
    if (capacity.kind !== 'measured') return
    expect(capacity.totalBytes).toBeGreaterThan(0)
    expect(capacity.freeBytes).toBeGreaterThan(0)
    expect(capacity.freeBytes).toBeLessThanOrEqual(capacity.totalBytes)
  })

  it('answers absence for a path that is not there', async () => {
    expect(await observeDiskCapacity(join(root, 'nope'))).toEqual({ kind: 'absent' })
  })
})
