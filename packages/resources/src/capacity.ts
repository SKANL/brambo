import { statfs } from 'node:fs/promises'

/** What the volume offers right now, and what is already promised to work in flight. */
export interface CapacitySnapshot {
  /** Bytes available to this user on the volume. */
  readonly freeBytes: number
  /** Bytes already promised to work that has not materialised yet. */
  readonly reservedBytes: number
}

export interface AdmissionRequest {
  /** Bytes the work is expected to occupy. */
  readonly requiredBytes: number
  /** Headroom that must remain AFTER the request is granted. */
  readonly reserveFloorBytes: number
}

export type AdmissionDecision =
  | { readonly kind: 'admit'; readonly headroomBytes: number }
  | {
      readonly kind: 'deny'
      readonly reason: 'insufficient-headroom'
      /** What would remain if the request were granted. Negative is possible. */
      readonly headroomBytes: number
      /** How much more room the request would have needed. */
      readonly shortfallBytes: number
    }

/**
 * Whether a piece of work may start, decided from numbers, not from a guess.
 *
 * The floor is the part that matters: admitting because there is "enough for
 * this" is how a machine ends up at 4.8 GB free with a 50 GB repository on it.
 * The request has to leave `reserveFloorBytes` behind, so the answer is about
 * what survives the work rather than what it consumes.
 *
 * `reservedBytes` is an INPUT rather than something this function discovers:
 * reservations belong to whoever is coordinating, and a decision function that
 * read shared state would answer differently for two callers in the same tick.
 *
 * Every number is validated. A negative free space or a non-finite requirement is
 * a measurement bug, and admitting on it would turn a broken reading into a
 * granted request.
 */
export function decideAdmission(
  snapshot: CapacitySnapshot,
  request: AdmissionRequest,
): AdmissionDecision {
  assertBytes(snapshot.freeBytes, 'freeBytes')
  assertBytes(snapshot.reservedBytes, 'reservedBytes')
  assertBytes(request.requiredBytes, 'requiredBytes')
  assertBytes(request.reserveFloorBytes, 'reserveFloorBytes')

  const headroomBytes = snapshot.freeBytes - snapshot.reservedBytes - request.requiredBytes
  if (headroomBytes >= request.reserveFloorBytes) {
    return { kind: 'admit', headroomBytes }
  }
  return {
    kind: 'deny',
    reason: 'insufficient-headroom',
    headroomBytes,
    shortfallBytes: request.reserveFloorBytes - headroomBytes,
  }
}

export type DiskCapacity =
  | { readonly kind: 'measured'; readonly freeBytes: number; readonly totalBytes: number }
  | { readonly kind: 'absent' }

/**
 * Free and total bytes of the volume that holds `path`.
 *
 * `bavail`, not `bfree`: the blocks reserved for root are not space this work can
 * use, and reporting them as available is how an admission decision becomes
 * optimistic exactly when the disk is full.
 */
export async function observeDiskCapacity(path: string): Promise<DiskCapacity> {
  try {
    const stats = await statfs(path)
    const blockSize = Number(stats.bsize)
    return {
      kind: 'measured',
      freeBytes: Number(stats.bavail) * blockSize,
      totalBytes: Number(stats.blocks) * blockSize,
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'absent' }
    throw error
  }
}

function assertBytes(value: number, field: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`capacity field '${field}' must be finite and non-negative, received ${value}`)
  }
}
