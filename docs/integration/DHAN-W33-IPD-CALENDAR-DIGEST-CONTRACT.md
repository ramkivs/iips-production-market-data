# W-33: IPD calendar fingerprint for personal quote assessments

IPD's D01 `GET /v1/freshness` response may include the additive `calendarDigest` field.
It identifies the **validated, detached calendar snapshot loaded by the running service**,
not a filename, mutable version label, or a later reread of the file. The service computes
it once at construction and emits it when a quote freshness evaluation has covered calendar
information and the reported calendar version matches that snapshot. A cold cache, missing
calendar, or unavailable calendar evaluation does not manufacture a digest. D02 is unchanged.
A digest is evidence of the snapshot, not by itself a claim that the quote is usable or that a
session is open; consumers must still enforce their freshness, identity and eligibility rules.

The field is `sha256:` followed by 64 lowercase hexadecimal digits. Its input matches IRR
PR #747's `w33TradingCalendarDigest`: SHA-256 of compact UTF-8 JSON with top-level keys
`schemaVersion`, `id`, `version`, `reviewedBy`, `days`, in that order; days sorted by
`exchange` then `date` using JavaScript `localeCompare`; day keys `exchange`, `date`,
`status`, `sessions`, `source`; session keys `opensAt`, `closesAt` in validated session order.
This canonical contract digest is **not** the raw calendar-file digest used to bind the
separate quote-risk policy. Whitespace and input object key order are not significant.

The IPD client validator preserves a well-formed digest and rejects malformed or contradictory
claims; old payloads with no digest remain valid. IRR must continue to withhold quote-backed
valuation if the digest is missing, malformed, or different from its independently loaded
calendar. Deploying or pinning the new IPD package and integration testing in IRR are separate
steps; this change alone does not enable quote-backed valuation in IRR. Offline tests use only
synthetic observations and do not contact a vendor.
