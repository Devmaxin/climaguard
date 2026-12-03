import { AlertTriangle, Check, ExternalLink, Loader2, ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { Container } from '@/components/layout/container'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { evaluateCircuit, readReceipt, type RpcResult } from '@/features/receipts/receipt-reader'
import {
  explorerTransactionUrl,
  FIXTURE_NOTICE,
  FIXTURE_RECEIPTS,
  formatTimestamp,
  shortHex,
  storageReadView,
  toDisplay,
  type ReceiptDisplay,
  type ReceiptRecord,
} from '@/features/receipts/receipt-types'

const RPC_URL = (import.meta.env.VITE_CLIMAGUARD_RECEIPT_RPC_URL as string | undefined) ?? 'https://rpc.xlayer.tech'
const RECEIPT_CONTRACT = import.meta.env.VITE_CLIMAGUARD_RECEIPT_CONTRACT as string | undefined
const PROCESSOR = import.meta.env.VITE_CLIMAGUARD_RECEIPT_PROCESSOR as string | undefined

type LiveState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; error: string }
  | { kind: 'loaded'; record: ReceiptRecord; output: RpcResult<number> }

function Field({
  label,
  value,
  mono = true,
  href,
  linkLabel,
}: {
  label: string
  value: string
  mono?: boolean
  href?: string
  linkLabel?: string
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-hairline/60 py-3 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
      <dt className="text-xs uppercase tracking-[0.14em] text-haze">{label}</dt>
      <dd className={mono ? 'break-all font-mono text-sm text-foreground' : 'text-sm text-foreground'}>
        {value}
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            aria-label={linkLabel ?? `View ${label.toLowerCase()} on the X Layer explorer`}
            className="ml-2 inline-flex items-center align-baseline text-cyan-ink hover:underline"
          >
            <ExternalLink aria-hidden className="size-3" />
          </a>
        ) : null}
      </dd>
    </div>
  )
}

function ReceiptCard({ display, tone }: { display: ReceiptDisplay; tone: 'fixture' | 'live' }) {
  const txUrl = tone === 'live' ? explorerTransactionUrl(display.txHash, display.verification) : null

  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={tone === 'fixture' ? 'muted' : 'signal'}>
            {tone === 'fixture' ? 'Fixture — not on chain' : 'Live read'}
          </Badge>
          <Badge variant={display.verification === 'confirmed' ? 'signal' : 'outline'}>
            {display.verification}
          </Badge>
        </div>
        <CardTitle>Policy receipt</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <dl className="text-sm">
          <Field label="Processor" value={display.processor} />
          <Field label="Circuit ID" value={display.circuitId} mono={false} />
          <Field label="Policy" value={`${display.policyId} · v${display.policyVersion}`} />
          <Field
            label="Transaction"
            value={display.txHash}
            href={txUrl ?? undefined}
            linkLabel="View transaction on the X Layer explorer"
          />
          <Field label="Block" value={display.blockNumber} mono={false} />
          <Field label="Inputs" value={display.inputs} />
          <Field label="Circuit output" value={display.decision} mono={false} />
          <Field label="Evidence commitment" value={display.evidenceHash} />
        </dl>
      </CardContent>
    </Card>
  )
}

function ReceiptViewerPage() {
  useDocumentTitle('Receipts')
  const [receiptId, setReceiptId] = useState('1')
  const [live, setLive] = useState<LiveState>({ kind: 'idle' })

  const contractConfigured = Boolean(RECEIPT_CONTRACT && PROCESSOR)

  async function handleRead() {
    if (!RECEIPT_CONTRACT || !PROCESSOR) return

    const id = Number.parseInt(receiptId, 10)
    if (!Number.isInteger(id) || id <= 0) {
      setLive({ kind: 'error', error: 'invalid_receipt_id' })
      return
    }

    setLive({ kind: 'loading' })

    const result = await readReceipt({
      rpcUrl: RPC_URL,
      contract: RECEIPT_CONTRACT,
      receiptId: BigInt(id),
    })

    if (!result.ok) {
      setLive({ kind: 'error', error: result.error })
      return
    }

    // Re-evaluate the stored input against the processor. This is a read: the
    // viewer never signs, and the receipt contract's own evaluation is what the
    // protocol actually trusts.
    const output = await evaluateCircuit({
      rpcUrl: RPC_URL,
      processor: result.value.processor,
      circuitId: result.value.circuitId,
      inputs: result.value.inputs,
    })

    setLive({ kind: 'loaded', record: result.value, output })
  }

  return (
    <div className="pb-24 pt-28">
      <Container className="flex flex-col gap-10">
        <header className="flex max-w-3xl flex-col gap-4">
          <Badge variant="heat">Phase 1.2 preview</Badge>
          <h1 className="font-display text-4xl font-medium tracking-tight text-foreground sm:text-5xl">
            Verify a ClimaGuard receipt
          </h1>
          <p className="text-base leading-relaxed text-fog">
            Every recorded decision is a ClimaGuard policy input evaluated by a TapeOut circuit on X
            Layer, committed with an evidence hash. The view below shows exactly what a receipt
            contains — and says plainly when it is only a fixture.
          </p>
          <p className="flex items-start gap-2 rounded-xl border border-heat/30 bg-heat/10 p-4 text-sm text-heat-ink">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              No ClimaGuard circuit or receipt contract has been deployed. {FIXTURE_NOTICE}
            </span>
          </p>
        </header>

        <section className="grid gap-4 md:grid-cols-3">
          {[
            {
              title: '1 · Signed input',
              body: 'The Daily Brief derives a 3-byte policy input from a complete storm assessment and signs it with a server-held HMAC key.',
            },
            {
              title: '2 · Circuit evaluation',
              body: 'The receipt contract reads the circuit from the TapeOut processor and evaluates it itself. The caller never supplies a verdict.',
            },
            {
              title: '3 · Committed evidence',
              body: 'The transaction stores the input, the circuit output and the keccak evidence commitment, and emits one ReceiptRecorded event.',
            },
          ].map((step) => (
            <Card key={step.title}>
              <CardHeader className="gap-2">
                <CardTitle className="text-base">{step.title}</CardTitle>
                <p className="text-sm leading-relaxed text-fog">{step.body}</p>
              </CardHeader>
            </Card>
          ))}
        </section>

        <section className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <ShieldCheck aria-hidden className="size-4 text-lime-ink" />
            <h2 className="font-display text-xl font-medium tracking-tight">Fixture receipts</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {FIXTURE_RECEIPTS.map((fixture) => (
              <div key={fixture.id} className="flex flex-col gap-2">
                <p className="text-sm text-fog">{fixture.description}</p>
                <ReceiptCard display={toDisplay(fixture.view, 'fixture')} tone="fixture" />
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="font-display text-xl font-medium tracking-tight">Read a live receipt</h2>

          {contractConfigured ? (
            <Card>
              <CardHeader className="gap-4">
                <CardTitle className="text-base">Read-only lookup</CardTitle>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex flex-col gap-1 text-sm text-fog">
                    Receipt ID
                    <Input
                      value={receiptId}
                      onChange={(event) => setReceiptId(event.target.value)}
                      inputMode="numeric"
                      className="w-32"
                    />
                  </label>
                  <Button onClick={handleRead} disabled={live.kind === 'loading'}>
                    {live.kind === 'loading' ? (
                      <>
                        <Loader2 aria-hidden className="size-4 animate-spin" /> Reading
                      </>
                    ) : (
                      'Read from X Layer'
                    )}
                  </Button>
                </div>
                <p className="text-xs text-haze">
                  eth_call only to {shortHex(RPC_URL, 16, 6)} — no wallet, no transaction.
                </p>
              </CardHeader>
              {live.kind === 'error' ? (
                <CardContent className="pt-0">
                  <p className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger-ink">
                    Could not read that receipt: {live.error}
                  </p>
                </CardContent>
              ) : null}
              {live.kind === 'loaded' ? (
                <CardContent className="pt-0">
                  <ReceiptCard
                    display={toDisplay(storageReadView(live.record), 'live')}
                    tone="live"
                  />
                  <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-fog">Re-evaluated circuit output:</span>
                    {live.output.ok ? (
                      <Badge variant={live.output.value === 1 ? 'signal' : 'outline'}>
                        <Check aria-hidden className="size-3" />
                        {live.output.value === 1 ? '1 — alert' : '0 — no alert'}
                      </Badge>
                    ) : (
                      <Badge variant="danger">{live.output.error}</Badge>
                    )}
                    <span className="text-haze">
                      {live.output.ok && Number(live.output.value) === (live.record.decision ? 1 : 0)
                        ? 'matches the recorded decision'
                        : live.output.ok
                          ? 'does not match the recorded decision'
                          : 'could not be re-evaluated'}
                    </span>
                  </div>
                  <p className="mt-3 text-xs text-haze">
                    Read from contract storage with <code className="font-mono">eth_call</code>. This
                    proves a receipt exists, not that a transaction was verified — the badge reads{' '}
                    <span className="text-heat-ink">unverified</span> until its hash is checked against
                    the receipt status, destination and event. Recorded at{' '}
                    {formatTimestamp(live.record.recordedAt)}.
                  </p>
                </CardContent>
              ) : null}
            </Card>
          ) : (
            <Card>
              <CardHeader className="gap-2">
                <CardTitle className="text-base">Not configured</CardTitle>
                <p className="text-sm leading-relaxed text-fog">
                  Set <code className="font-mono text-xs">VITE_CLIMAGUARD_RECEIPT_CONTRACT</code> and{' '}
                  <code className="font-mono text-xs">VITE_CLIMAGUARD_RECEIPT_PROCESSOR</code> after a
                  contract exists to enable read-only lookups. Until then this page shows fixtures only.
                </p>
              </CardHeader>
            </Card>
          )}

          <p className="text-xs text-haze">
            Explorer links appear only when a live receipt includes a transaction hash. Fixture
            rows and storage reads have no transaction to link to.
          </p>
        </section>
      </Container>
    </div>
  )
}

export { ReceiptViewerPage }
