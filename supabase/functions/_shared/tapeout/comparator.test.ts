import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import {
  ATROPYLE_CIRCUIT_ID,
  ATROPYLE_PROCESSOR,
  DEFAULT_DEADLINE_MS,
  DEFAULT_RETRIES,
  EXPECTED_CIRCUIT_INFO,
  EXPECTED_NETLIST_HASH,
  SELECTORS,
  decodeComparatorOutput,
  evaluateComparator,
  resetTapeoutIdentityCache,
  type TapeoutTransport,
} from './comparator.ts'

const NETLIST =
  '000000020000020000000a000006000000070000070000000300000c000000030000030000000c' +
  '00000c0000000e00000f0000000b0000100000000d000011000000080000080000000400001300' +
  '000004000004000000130000130000001500001600000012000017000000140000180000000900' +
  '00090000000500001a000000050000050000001a00001a0000001c00001d0000001900001e0000' +
  '001b00001f0000002000002000000021000021'

const BLOCK = 1234

const word = (value: number | bigint): string => BigInt(value).toString(16).padStart(64, '0')

/** Canonical ABI encoding of a dynamic `bytes` return. */
function bytesReturn(body: string): string {
  const padded = body.padEnd(Math.ceil(body.length / 64) * 64, '0')
  return `0x${word(32)}${word(body.length / 2)}${padded}`
}

const CIRCUIT_INFO = `0x${word(EXPECTED_CIRCUIT_INFO.nIn)}${word(EXPECTED_CIRCUIT_INFO.nOut)}${word(
  EXPECTED_CIRCUIT_INFO.nState,
)}${word(EXPECTED_CIRCUIT_INFO.gateCount)}`

/** Mirrors the deployed circuit: `(low nibble) >= (high nibble)`. */
function circuitAnswer(inputByte: string): string {
  const byte = Number.parseInt(inputByte, 16)
  return bytesReturn((byte & 0x0f) >= byte >> 4 ? '01' : '00')
}

type Call = { method: string; params: unknown[] }

type FakeRpcOptions = {
  /** Block returned by eth_blockNumber; a function lets a test advance it. */
  blockNumber?: string | (() => string)
  nextId?: string
  circuitInfo?: string
  netlist?: string
  evalResult?: (inputByte: string) => string
  status?: number
  nonJson?: boolean
  errorBody?: boolean
  /** Delay added to every response. */
  delayMs?: number
  /** Never resolves unless aborted, and honours the abort signal. */
  hang?: boolean
  /** Ignores the abort and resolves after this long, like a stuck socket. */
  overrunMs?: number
}

function fakeTransport(options: FakeRpcOptions = {}): { transport: TapeoutTransport; calls: Call[] } {
  const calls: Call[] = []
  let blockIndex = 0

  const transport: TapeoutTransport = async (_url, init) => {
    const body = JSON.parse(init.body) as { method: string; params: unknown[] }
    calls.push({ method: body.method, params: body.params })

    if (options.hang) {
      await new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')))
      })
    }

    const delay = options.overrunMs ?? options.delayMs ?? 0
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))

    if (options.nonJson) {
      return { ok: true, status: 200, text: async () => '<html>not a node</html>' }
    }
    if (options.errorBody) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'boom' } }),
      }
    }
    if (options.status && options.status !== 200) {
      return { ok: false, status: options.status, text: async () => '' }
    }

    let result: string
    if (body.method === 'eth_blockNumber') {
      if (typeof options.blockNumber === 'function') result = options.blockNumber()
      else {
        blockIndex += 1
        result = options.blockNumber ?? `0x${(BLOCK + blockIndex - 1).toString(16)}`
      }
    } else {
      const data = (body.params[0] as { data: string }).data
      const selector = data.slice(0, 10)

      switch (selector) {
        case SELECTORS.nextId:
          result = `0x${options.nextId ?? word(3)}`
          break
        case SELECTORS.circuitInfo:
          result = options.circuitInfo ?? CIRCUIT_INFO
          break
        case SELECTORS.netlist:
          result = options.netlist ?? bytesReturn(NETLIST)
          break
        case SELECTORS.eval: {
          // sel + id + offset + length + one data word
          const inputByte = data.slice(2 + 64 * 3 + 8, 2 + 64 * 3 + 10)
          result = (options.evalResult ?? circuitAnswer)(inputByte)
          break
        }
        default:
          throw new Error(`unexpected selector ${selector}`)
      }
    }

    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result }),
    }
  }

  return { transport, calls }
}

function dataSelectors(calls: Call[]): string[] {
  return calls
    .filter((call) => call.method === 'eth_call')
    .map((call) => (call.params[0] as { data: string }).data.slice(0, 10))
}

const IDENTITY_SELECTORS = [SELECTORS.nextId, SELECTORS.circuitInfo, SELECTORS.netlist]

function identityCalls(calls: Call[]): number {
  return dataSelectors(calls).filter((selector) => IDENTITY_SELECTORS.includes(selector as never)).length
}

beforeEach(() => {
  resetTapeoutIdentityCache()
})

describe('TapeOut comparator client', () => {
  it('reports agreement when the circuit returns the local decision', async () => {
    const { transport, calls } = fakeTransport()
    const evidence = await evaluateComparator(
      { encodedInput: '0x66', localDecision: true, windLevel: 6, alertLevel: 6 },
      { transport, identityTtlMs: 0 },
    )

    assert.equal(evidence.status, 'match')
    assert.equal(evidence.circuitOutput, 1)
    assert.equal(evidence.localDecision, true)
    assert.equal(evidence.blockNumber, BLOCK)
    assert.equal(evidence.identityBlock, BLOCK)
    assert.equal(evidence.chainId, 196)
    assert.equal(evidence.processor, ATROPYLE_PROCESSOR)
    assert.equal(evidence.circuitId, ATROPYLE_CIRCUIT_ID)
    assert.equal(evidence.netlistHash, EXPECTED_NETLIST_HASH)
    assert.equal(evidence.verification, 'metadata-and-netlist-confirmed')
    assert.equal(evidence.policyId, 'climaguard.wind_alert.v1')
    assert.equal(evidence.policyVersion, 1)
    assert.equal(evidence.encodedInput, '0x66')
    assert.equal(evidence.reason, undefined)
    assert.ok(dataSelectors(calls).includes(SELECTORS.eval))
  })

  it('reports a disagreement without changing the local decision', async () => {
    const { transport } = fakeTransport()
    const evidence = await evaluateComparator(
      { encodedInput: '0x65', localDecision: true, windLevel: 5, alertLevel: 6 },
      { transport, identityTtlMs: 0 },
    )

    assert.equal(evidence.status, 'disagreement')
    assert.equal(evidence.circuitOutput, 0)
    assert.equal(evidence.localDecision, true)
  })

  it('pins every call to one block number', async () => {
    const { transport, calls } = fakeTransport()
    await evaluateComparator(
      { encodedInput: '0x6c', localDecision: true },
      { transport, identityTtlMs: 0 },
    )

    const blockTags = calls
      .filter((call) => call.method === 'eth_call')
      .map((call) => call.params[1])

    assert.ok(blockTags.length >= 4)
    assert.deepEqual([...new Set(blockTags)], [`0x${BLOCK.toString(16)}`])
  })

  describe('strict output decoding', () => {
    it('rejects output that is not exactly one byte', async () => {
      const { transport } = fakeTransport({ evalResult: () => bytesReturn('0100') })
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 0 },
      )

      assert.equal(evidence.status, 'unavailable')
      assert.equal(evidence.reason, 'invalid-response')
    })

    it('rejects a byte that is neither 0x00 nor 0x01', async () => {
      const { transport } = fakeTransport({ evalResult: () => bytesReturn('02') })
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 0 },
      )

      assert.equal(evidence.status, 'unavailable')
      assert.equal(evidence.reason, 'invalid-response')
    })

    it('rejects a left-padded integer masquerading as bytes', async () => {
      const { transport } = fakeTransport({
        evalResult: () => `0x${word(64)}${word(1)}${'01'.padEnd(64, '0')}`,
      })
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 0 },
      )

      assert.equal(evidence.status, 'unavailable')
      assert.equal(evidence.reason, 'invalid-response')
    })

    it('rejects dirty padding', async () => {
      const { transport } = fakeTransport({
        evalResult: () => `0x${word(32)}${word(1)}${'01'.padEnd(63, '0')}f`,
      })
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 0 },
      )

      assert.equal(evidence.status, 'unavailable')
      assert.equal(evidence.reason, 'invalid-response')
    })

    it('decodes only 0x00 and 0x01', () => {
      assert.equal(decodeComparatorOutput(bytesReturn('00')), 0)
      assert.equal(decodeComparatorOutput(bytesReturn('01')), 1)
      assert.throws(() => decodeComparatorOutput(bytesReturn('02')))
      assert.throws(() => decodeComparatorOutput('0x'))
    })
  })

  it('fails closed when the circuit metadata does not match', async () => {
    const { transport, calls } = fakeTransport({
      circuitInfo: `0x${word(9)}${word(1)}${word(0)}${word(25)}`,
    })
    const evidence = await evaluateComparator(
      { encodedInput: '0x66', localDecision: true },
      { transport, identityTtlMs: 0 },
    )

    assert.equal(evidence.status, 'unavailable')
    assert.equal(evidence.reason, 'metadata-mismatch')
    assert.equal(evidence.netlistHash, null)
    assert.ok(!dataSelectors(calls).includes(SELECTORS.eval), 'must not evaluate a mismatched circuit')
  })

  it('fails closed when the circuit id is not minted', async () => {
    const { transport } = fakeTransport({ nextId: word(2) })
    const evidence = await evaluateComparator(
      { encodedInput: '0x66', localDecision: true },
      { transport, identityTtlMs: 0 },
    )

    assert.equal(evidence.status, 'unavailable')
    assert.equal(evidence.reason, 'metadata-mismatch')
  })

  it('fails closed when the netlist hash does not match', async () => {
    const tampered = `${NETLIST.slice(0, 100)}${NETLIST[100] === '0' ? '1' : '0'}${NETLIST.slice(101)}`
    const { transport, calls } = fakeTransport({ netlist: bytesReturn(tampered) })
    const evidence = await evaluateComparator(
      { encodedInput: '0x66', localDecision: true },
      { transport, identityTtlMs: 0 },
    )

    assert.equal(evidence.status, 'unavailable')
    assert.equal(evidence.reason, 'netlist-mismatch')
    assert.ok(!dataSelectors(calls).includes(SELECTORS.eval), 'must not evaluate an unexpected circuit')
  })

  describe('latency budget', () => {
    it('never retries a transport failure', async () => {
      const { transport, calls } = fakeTransport({ errorBody: true })
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 0 },
      )

      assert.equal(DEFAULT_RETRIES, 0)
      assert.equal(evidence.status, 'unavailable')
      assert.equal(evidence.reason, 'rpc-unavailable')
      assert.equal(calls.length, 1, 'one attempt, no retry')
    })

    it('never retries a 5xx either', async () => {
      const { transport, calls } = fakeTransport({ status: 503 })
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 0 },
      )

      assert.equal(evidence.status, 'unavailable')
      assert.equal(calls.length, 1)
    })

    it('keeps the whole check inside the deadline even with sequential calls', async () => {
      const { transport } = fakeTransport({ delayMs: 60 })
      const started = Date.now()
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, deadlineMs: 150, identityTtlMs: 0 },
      )
      const elapsed = Date.now() - started

      assert.equal(evidence.status, 'unavailable')
      assert.equal(evidence.reason, 'timeout')
      // Five calls at 60 ms each would be ~300 ms without a shared budget.
      assert.ok(elapsed < 150 + 250, `elapsed ${elapsed} ms exceeded deadline tolerance`)
    })

    it('starts the budget before the first RPC operation', async () => {
      const { transport, calls } = fakeTransport({ delayMs: 60 })
      const started = Date.now()
      await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, deadlineMs: 100, identityTtlMs: 0 },
      )

      assert.ok(Date.now() - started < 100 + 250)
      assert.ok(calls.length >= 1)
    })

    it('aborts a hanging request at the deadline', async () => {
      const { transport } = fakeTransport({ hang: true })
      const started = Date.now()
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, deadlineMs: 80, identityTtlMs: 0 },
      )
      const elapsed = Date.now() - started

      assert.equal(evidence.status, 'unavailable')
      assert.equal(evidence.reason, 'timeout')
      assert.ok(elapsed < 80 + 250, `elapsed ${elapsed} ms`)
    })

    it('ignores a response that arrives after the deadline', async () => {
      // The socket ignores the abort and answers late, with a perfectly valid
      // payload. The result must stay a timeout rather than becoming a match.
      const { transport } = fakeTransport({ overrunMs: 200 })
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, deadlineMs: 60, identityTtlMs: 0 },
      )

      assert.equal(evidence.status, 'unavailable')
      assert.equal(evidence.reason, 'timeout')
      assert.equal(evidence.circuitOutput, null)
      assert.equal(evidence.blockNumber, null)
    })

    it('defaults to the three second budget', () => {
      assert.equal(DEFAULT_DEADLINE_MS, 3000)
    })
  })

  describe('identity cache', () => {
    const clock = { value: 1_000_000 }

    it('reuses a verified identity inside its window without re-checking it', async () => {
      const { transport, calls } = fakeTransport()

      const first = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 60_000, now: () => clock.value },
      )
      const callsAfterFirst = calls.length

      clock.value += 1000
      const second = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 60_000, now: () => clock.value },
      )

      assert.equal(first.status, 'match')
      assert.equal(second.status, 'match')
      assert.equal(identityCalls(calls.slice(callsAfterFirst)), 0, 'no identity re-read inside the window')
      assert.equal(second.identityBlock, first.identityBlock)
    })

    it('reports the block identity was checked at, not the evaluation block', async () => {
      let block = BLOCK
      const { transport } = fakeTransport({ blockNumber: () => `0x${block.toString(16)}` })

      const first = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 60_000, now: () => clock.value },
      )

      block = BLOCK + 25
      const second = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 60_000, now: () => clock.value },
      )

      assert.equal(first.identityBlock, BLOCK)
      assert.equal(second.blockNumber, BLOCK + 25)
      assert.equal(second.identityBlock, BLOCK, 'cached identity must not look freshly checked')
    })

    it('re-checks the identity once the window expires', async () => {
      const { transport, calls } = fakeTransport()

      await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 60_000, now: () => clock.value },
      )
      const afterFirst = calls.length

      clock.value += 61_000
      const second = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 60_000, now: () => clock.value },
      )

      assert.equal(identityCalls(calls.slice(afterFirst)), 3, 'identity re-read after expiry')
      assert.equal(second.identityBlock, second.blockNumber)
    })

    it('does not cache an identity it could not verify', async () => {
      const broken = fakeTransport({ netlist: bytesReturn(`00${NETLIST.slice(2)}`) })
      await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport: broken.transport, now: () => clock.value },
      )

      const good = fakeTransport()
      const evidence = await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport: good.transport, now: () => clock.value },
      )

      assert.equal(evidence.status, 'match')
    })

    it('re-reads the identity when the cache is disabled', async () => {
      const { transport, calls } = fakeTransport()

      await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 0 },
      )
      await evaluateComparator(
        { encodedInput: '0x66', localDecision: true },
        { transport, identityTtlMs: 0 },
      )

      assert.equal(identityCalls(calls), 6)
    })
  })
})
