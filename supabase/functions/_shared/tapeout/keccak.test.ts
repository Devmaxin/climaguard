import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { EXPECTED_NETLIST_HASH } from './comparator.ts'
import { keccak256, keccak256Hex } from './keccak.ts'

/**
 * The exact 175-byte netlist Atropyle's processor reports for circuit 2, read
 * from X Layer. Hashing it here proves the hash path offline; `live.test.ts`
 * proves the bytes still match what the chain returns.
 */
const ATROPYLE_CIRCUIT_2_NETLIST =
  '0x000000020000020000000a000006000000070000070000000300000c000000030000030000000c' +
  '00000c0000000e00000f0000000b0000100000000d000011000000080000080000000400001300' +
  '000004000004000000130000130000001500001600000012000017000000140000180000000900' +
  '00090000000500001a000000050000050000001a00001a0000001c00001d0000001900001e0000' +
  '001b00001f0000002000002000000021000021'

describe('keccak256', () => {
  it('matches the published Keccak-256 vectors', () => {
    assert.equal(
      keccak256(new Uint8Array()),
      '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470',
    )
    assert.equal(
      keccak256Hex('0x616263'),
      '0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45',
    )
  })

  it('handles the rate boundary and multi-block inputs', () => {
    const exactlyOneBlock = new Uint8Array(136).fill(0x61)
    const oneMore = new Uint8Array(137).fill(0x61)

    assert.equal(
      keccak256(exactlyOneBlock),
      keccak256Hex(`0x${'61'.repeat(136)}`),
    )
    assert.notEqual(keccak256(exactlyOneBlock), keccak256(oneMore))
    assert.equal(keccak256(oneMore).length, 66)
  })

  it('rejects malformed hex', () => {
    assert.throws(() => keccak256Hex('0xabc'), TypeError)
    assert.throws(() => keccak256Hex('abc'), TypeError)
  })

  it('hashes the deployed circuit netlist to the expected value', () => {
    assert.equal((ATROPYLE_CIRCUIT_2_NETLIST.length - 2) / 2, 175)
    assert.equal(keccak256Hex(ATROPYLE_CIRCUIT_2_NETLIST), EXPECTED_NETLIST_HASH)
  })
})
