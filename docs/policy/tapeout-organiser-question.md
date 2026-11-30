# Draft question for the X Layer / TapeOut organisers

Not sent. For the submission form or the event Q&A channel.

> **Subject: eligibility of an app that calls an existing third-party circuit
> read-only**
>
> ClimaGuard is a climate-risk Daily Brief app built on X Layer. For the wind
> alert it calls an **existing** TapeOut circuit — Atropyle's processor
> `0x523db7bacD35a6EFc384367D66AEC1CBA07a4A05`, circuit ID `2` — through live,
> read-only `eval()` calls (`eth_call`, pinned to a block number, no
> transaction, no mint, no new deployment). The circuit computes the threshold
> comparison that drives the app's wind-alert decision, and the app displays the
> processor address, circuit ID and evaluated block next to the result.
>
> Does building on an existing third-party circuit in this way — disclosing the
> processor address and circuit ID, without deploying or minting anything —
> satisfy the X Layer usage requirement for the app category? And if we submit
> it as a circuit entry rather than an app entry, is reusing another team's
> deployed circuit acceptable as the circuit evidence?
