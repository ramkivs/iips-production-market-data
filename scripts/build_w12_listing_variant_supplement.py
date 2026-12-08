#!/usr/bin/env python3
"""Deterministic generator for the W12 IRR listing-variant supplement.

Derives `evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_listing_variant_supplement_v1.json`
strictly from the existing, unmodified governed authority artifacts:
  - `evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json`
  - `evidence/integration/w12-governed-overlay-2026-12-06/pa_decisions_w12_supplement.json`
  - `docs/integration/W12-ODR-GROUP1-2026-12-06.md`

Does NOT modify the governed overlay, `manifest.json`, PA supplement, existing supplements, or ODR.
Does NOT embed an ambiguous top-level `"sha256"` field (upstream digests are named explicitly).

Usage:
  python3 scripts/build_w12_listing_variant_supplement.py          # write supplement
  python3 scripts/build_w12_listing_variant_supplement.py --check  # verify byte-identical
"""

from __future__ import annotations

import hashlib
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OVERLAY_PATH = ROOT / "evidence/integration/w12-governed-overlay-2026-12-06/w12_governed_overlay_65.json"
PA_SUPP_PATH = ROOT / "evidence/integration/w12-governed-overlay-2026-12-06/pa_decisions_w12_supplement.json"
ODR_PATH = ROOT / "docs/integration/W12-ODR-GROUP1-2026-12-06.md"
OUT_PATH = ROOT / "evidence/integration/w12-governed-overlay-2026-12-06/w12_irr_listing_variant_supplement_v1.json"

EXPECTED_OVERLAY_SHA256 = "3621fead221e395899efd3dbe6c61caad4a3354441f77883ec1f80d660685346"
EXPECTED_PA_SUPP_SHA256 = "b4de7ca2824f954057d2bf556a4faa49cbbc41780b6318bb95653cb2abd55431"
EXPECTED_ODR_SHA256 = "aced990cbbd0526c006a7eccaf7be5843e6e66c48a1c42fca3a1363391fab11f"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def build_supplement_bytes() -> bytes:
    overlay_bytes = OVERLAY_PATH.read_bytes()
    pa_bytes = PA_SUPP_PATH.read_bytes()
    odr_bytes = ODR_PATH.read_bytes()

    overlay_sha = sha256_bytes(overlay_bytes)
    pa_sha = sha256_bytes(pa_bytes)
    odr_sha = sha256_bytes(odr_bytes)

    if overlay_sha != EXPECTED_OVERLAY_SHA256:
        raise SystemExit(f"Overlay SHA-256 mismatch: got {overlay_sha}, expected {EXPECTED_OVERLAY_SHA256}")
    if pa_sha != EXPECTED_PA_SUPP_SHA256:
        raise SystemExit(f"PA supplement SHA-256 mismatch: got {pa_sha}, expected {EXPECTED_PA_SUPP_SHA256}")
    if odr_sha != EXPECTED_ODR_SHA256:
        raise SystemExit(f"ODR SHA-256 mismatch: got {odr_sha}, expected {EXPECTED_ODR_SHA256}")

    overlay = json.loads(overlay_bytes.decode("utf-8"))
    pa_supp = json.loads(pa_bytes.decode("utf-8"))

    pa_by_isin = {row["isin"]: row for row in pa_supp.get("governedSeriesOverrideIsins", [])}
    entries: list[dict[str, object]] = []

    for rec in overlay["records"]:
        special = rec.get("specialIssuerTreatment")
        if not special or "preserveRawBrokerSeries" not in special:
            continue
        isin = rec["isin"]
        sym = rec["nseSymbol"]
        variant = special["preserveRawBrokerSeries"]
        raw_id = special["rawBrokerSecurityId"]
        listing_id = special["authoritativeListingId"]
        decision_ref = special["ownerDecisionRef"]
        treatment_code = special["code"]

        if special.get("authoritativeExchange") != "NSE" or special.get("authoritativeSeries") != "EQ":
            raise SystemExit(f"{sym} ({isin}): expected NSE EQ authoritative listing")
        if listing_id != f"IN:NSE:{sym}:EQ:EQUITY":
            raise SystemExit(f"{sym} ({isin}): listingId mismatch: {listing_id}")
        if raw_id != f"ISIN:{isin}:{variant}":
            raise SystemExit(f"{sym} ({isin}): rawBrokerSecurityId mismatch: {raw_id}")

        pa_row = pa_by_isin.get(isin)
        if pa_row is None:
            raise SystemExit(f"{sym} ({isin}): missing matching entry in pa_decisions_w12_supplement.json")
        if (
            pa_row.get("symbol") != sym
            or pa_row.get("decisionRef") != decision_ref
            or pa_row.get("authoritativeListing") != listing_id
            or pa_row.get("preservedRawBrokerSeries") != variant
            or pa_row.get("rawBrokerSecurityId") != raw_id
        ):
            raise SystemExit(f"{sym} ({isin}): pa_decisions_w12_supplement.json disagrees with overlay")

        entries.append(
            {
                "isin": isin,
                "listingId": listing_id,
                "seriesVariants": [variant],
                "rawBrokerSecurityIds": [raw_id],
                "ownerDecisionRef": f"W12-ODR-GROUP1-2026-12-06 {decision_ref}",
                "discrepancyCode": f"BROKER_SERIES_{variant}_VS_GOVERNED_EQ",
                "treatmentCode": treatment_code,
                "sourceRef": (
                    f"docs/integration/W12-ODR-GROUP1-2026-12-06.md#{decision_ref.lower()} | "
                    f"w12_governed_overlay_65.json specialIssuerTreatment.{treatment_code} | "
                    f"odr sha256:{odr_sha}"
                ),
            }
        )

    entries.sort(key=lambda e: str(e["isin"]))
    if {e["isin"] for e in entries} != set(pa_by_isin.keys()):
        raise SystemExit("Overlay series-variant records disagree with pa_decisions_w12_supplement.json")

    doc = {
        "schemaVersion": "IPD_IRR_LISTING_VARIANT_SUPPLEMENT_V1",
        "sourceLabel": (
            "W12-OVERLAY-2026-12-06-V1 + W12-ODR-GROUP1-2026-12-06 v1.0 D5 "
            "(owner-declared broker-observation seriesVariants and canonical D114 broker lineage; "
            "no inference; authoritative listing remains NSE EQ)"
        ),
        "generatedDate": "2026-12-06",
        "sourceOverlaySha256": overlay_sha,
        "paSupplementSha256": pa_sha,
        "controllingOdrSha256": odr_sha,
        "governanceNote": (
            "Standalone additive supplement derived strictly from existing immutable D5 / W12 overlay authority. "
            "Upstream files (w12_governed_overlay_65.json, pa_decisions_w12_supplement.json, manifest.json, "
            "and W12-ODR-GROUP1-2026-12-06.md) are preserved byte-identical."
        ),
        "entries": entries,
    }
    assert "sha256" not in doc, "must not embed ambiguous top-level sha256 field"
    return (json.dumps(doc, indent=2) + "\n").encode("utf-8")


def main(argv: list[str]) -> int:
    check_only = "--check" in argv
    if any(a not in ("--check",) for a in argv):
        sys.stderr.write("usage: build_w12_listing_variant_supplement.py [--check]\n")
        return 64

    rendered = build_supplement_bytes()
    digest = sha256_bytes(rendered)
    if check_only:
        if not OUT_PATH.exists():
            sys.stderr.write(f"MISSING: {OUT_PATH}\n")
            return 1
        actual = OUT_PATH.read_bytes()
        if actual != rendered:
            sys.stderr.write(f"DRIFT: {OUT_PATH} does not match deterministic output (expected sha256 {digest})\n")
            return 1
        print(f"OK: {OUT_PATH.relative_to(ROOT)} matches deterministic generator output byte-for-byte ({len(rendered)} B, sha256 {digest}).")
        return 0

    OUT_PATH.write_bytes(rendered)
    print(f"WROTE: {OUT_PATH.relative_to(ROOT)} ({len(rendered)} B, sha256 {digest}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
