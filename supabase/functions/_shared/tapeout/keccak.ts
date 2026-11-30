/**
 * Minimal Keccak-256 (the pre-NIST padding Ethereum uses).
 *
 * The TapeOut processor exposes `netlist(circuitId)` as raw bytes and nothing
 * that hashes them, so the only way to bind an evaluation to a known circuit is
 * to hash the netlist ourselves and compare. Node has no Keccak in `crypto`
 * (its SHA3-256 uses different padding and gives a different digest), and the
 * edge runtime has no Ethereum library, so a small, dependency-free
 * implementation lives here. It is exercised against published vectors in
 * `keccak.test.ts` and against the live netlist in `live.test.ts`.
 */

const MASK_64 = (1n << 64n) - 1n

/** Round constants for Keccak-f[1600], 24 rounds. */
const ROUND_CONSTANTS: readonly bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
]

/**
 * Rotation offsets, indexed `[x][y]` as in the Keccak reference. Lane (x, y)
 * lives at `state[x + 5 * y]`.
 */
const ROTATIONS: readonly (readonly number[])[] = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
]

/** Bytes absorbed per permutation for a 256-bit output: 1088 bits. */
export const KECCAK_256_RATE_BYTES = 136

/** Keccak's rho step uses a left rotation; the offsets below are its table. */
function rotateLeft(value: bigint, bits: number): bigint {
  if (bits === 0) return value
  const shift = BigInt(bits)
  return ((value << shift) | (value >> (64n - shift))) & MASK_64
}

function permute(state: bigint[]): void {
  const column = new Array<bigint>(5)
  const mixed = new Array<bigint>(25)

  for (let round = 0; round < 24; round += 1) {
    // theta
    for (let x = 0; x < 5; x += 1) {
      column[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20]
    }
    for (let x = 0; x < 5; x += 1) {
      const delta = column[(x + 4) % 5] ^ rotateLeft(column[(x + 1) % 5], 1)
      for (let y = 0; y < 5; y += 1) {
        state[x + 5 * y] ^= delta
      }
    }

    // rho and pi
    for (let x = 0; x < 5; x += 1) {
      for (let y = 0; y < 5; y += 1) {
        const targetX = y
        const targetY = (2 * x + 3 * y) % 5
        mixed[targetX + 5 * targetY] = rotateLeft(state[x + 5 * y], ROTATIONS[x][y])
      }
    }

    // chi
    for (let y = 0; y < 5; y += 1) {
      for (let x = 0; x < 5; x += 1) {
        const next = mixed[((x + 1) % 5) + 5 * y]
        state[x + 5 * y] = mixed[x + 5 * y] ^ (~next & MASK_64 & mixed[((x + 2) % 5) + 5 * y])
      }
    }

    // iota
    state[0] ^= ROUND_CONSTANTS[round]
  }
}

function laneFromBytes(bytes: Uint8Array, offset: number): bigint {
  let lane = 0n
  for (let index = 7; index >= 0; index -= 1) {
    lane = (lane << 8n) | BigInt(bytes[offset + index] ?? 0)
  }
  return lane
}

/** Keccak-256 over arbitrary bytes, returned as a 0x-prefixed 32-byte hex string. */
export function keccak256(bytes: Uint8Array): string {
  const state = new Array<bigint>(25).fill(0n)

  const padded = new Uint8Array(
    Math.ceil((bytes.length + 1) / KECCAK_256_RATE_BYTES) * KECCAK_256_RATE_BYTES,
  )
  padded.set(bytes)
  padded[bytes.length] ^= 0x01
  padded[padded.length - 1] ^= 0x80

  for (let offset = 0; offset < padded.length; offset += KECCAK_256_RATE_BYTES) {
    for (let lane = 0; lane < KECCAK_256_RATE_BYTES / 8; lane += 1) {
      state[lane] ^= laneFromBytes(padded, offset + lane * 8)
    }
    permute(state)
  }

  let hex = ''
  for (let lane = 0; lane < 4; lane += 1) {
    let value = state[lane]
    for (let byte = 0; byte < 8; byte += 1) {
      hex += Number(value & 0xffn).toString(16).padStart(2, '0')
      value >>= 8n
    }
  }

  return `0x${hex}`
}

/** Keccak-256 of a 0x-prefixed hex string. */
export function keccak256Hex(hex: string): string {
  if (!/^0x([0-9a-fA-F]{2})*$/.test(hex)) {
    throw new TypeError('Expected a 0x-prefixed, even-length hex string.')
  }

  const bytes = new Uint8Array((hex.length - 2) / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(2 + index * 2, 4 + index * 2), 16)
  }

  return keccak256(bytes)
}
