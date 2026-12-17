# IPD NSE BE mapping draft

This is an offline implementation candidate, not a running-service update. The owner's earlier private `candidate.json` contains two Dhan master comparisons; no personal identifiers are committed here.

`operator-scripts/Build-IipsNseBeDraftManifest.mjs` uses that existing private candidate directory. It re-reads the private inputs, checks the previously recorded baseline and master hashes and verifies both proposals. It creates a new `p7-be-draft.json` without overwriting existing files. It does not modify the historical manifest, a daemon, holdings or settings; it makes no network or price request.

The draft changes only the two proposed NSE records and associated registry/series counts. Historical verification timestamps and source line numbers are removed from the changed rows rather than being attributed to the new mapping. The draft identifies itself as unverified and identifies the original and detailed-master hashes. Historical source metadata still describes the baseline, as the draft explicitly notes.

## Important BSE safeguard

The P7 loader currently derives BSE canonical aliases from the NSE series. Merely changing NSE EQ to BE would therefore change BSE identity resolution for the same ISIN, even though this task is about NSE. The accompanying offline IPD loader change preserves the existing BSE EQ alias for each exact BSE mapping captured from the baseline. It verifies each preservation entry against the draft's exact NSE and BSE rows and rejects inconsistent metadata. Ordinary manifests retain the existing behavior.

**Do not load or install this draft using the current running daemon.** The current daemon does not have this accompanying loader change, and a Dhan master alone is not independent confirmation of the current exchange listing. The daemon's actual loaded mapping and provider request IDs are also unverified. A later installation/restart or valuation requires a separate decision; old holdings and observations are not rewritten.

## Offline tests

On an isolated copy of IPD main `af45c8d09187054f7e5b4046428ec0684319d1f4`, TypeScript compilation and the Dhan package build passed. Focused synthetic tests covered the candidate-to-draft transformation, actual in-process P7 loader, exact NSE BE versus EQ resolution, preservation of BSE EQ and native series, corrupted alias refusal, persistent EQ-cache separation from BE, freshness and existing BSE aliases: **80 passed**. No live daemon or provider was used.
