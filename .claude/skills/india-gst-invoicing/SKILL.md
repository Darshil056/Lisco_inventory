---
name: india-gst-invoicing
description: Use when implementing or reviewing GST invoices, tax calculation, HSN codes, CGST/SGST/IGST, place of supply, invoice numbering, credit notes for returns, or GST sales reports for India. Triggers on "GST", "invoice", "CGST", "SGST", "IGST", "HSN", "tax", "credit note", "place of supply", "GSTIN".
---

# India GST Invoicing Rules

> Tax law changes. Rates, thresholds and e-invoicing rules below are the baseline as of the
> setup date (Dec 2026) - **verify current CBIC notifications and confirm with the company's
> CA before shipping**, and record the confirmed answers in CLAUDE.md open questions.
> Build the rates/HSN table as configuration, not hard-coded constants.

## 1. Tax calculation

- **Intra-state** (supplier state code == place of supply state code): CGST + SGST, each = `rate / 2` on the taxable value.
- **Inter-state**: IGST = full `rate` on the taxable value.
- Goods are usually priced tax-exclusive; support inclusive prices by back-calculating `taxable = total / (1 + rate)`.
- Compute per line: `taxable = qty * rate - discount`; `cgst = taxable * cgst_rate`, etc. Round line taxes to 2 decimals; sum; round invoice total to nearest rupee (Section 170 CGST) and show "Round off".
- Rates for printer/ink/spare parts commonly fall in 18% / 28% bands - **do not assume**; store `gst_rate` and `hsn` per product and have admin verify.
- Never use floats for money: store paise/numeric(14,2) and use a decimal library.

## 2. HSN codes

- Every product carries an `hsn` code (4, 6 or 8 digits depending on turnover and B2B/B2C rules - confirm with CA).
- Store HSN on product / custom part; print on invoice line; include in GSTR-1 reports grouped by HSN with UOM and qty.
- Common starting points to **verify**: printers (e.g. 8443 31/32...), ink/toner cartridges, spare parts. Do not copy HSN from here into production without CA sign-off.

## 3. Tax invoice mandatory fields (Rule 46 CGST Rules)

- Supplier: name, address, GSTIN, state code; invoice number + date.
- Invoice number: **consecutive serial number, max 16 characters**, one or multiple series, unique per financial year. Format suggestion: `INV/26-27/0001` (FY 2026-27), per series (e.g. by branch/warehouse if needed).
- Customer: name, address, GSTIN (if registered), shipping address, place of supply (state).
- Lines: description, HSN/SAC, qty, UOM, rate, discount, taxable value, GST rate, CGST/SGST/IGST amounts per line, total.
- Totals: taxable value, CGST, SGST, IGST, round off, grand total, amount in words.
- Whether tax is payable on **reverse charge** (Yes/No).
- Signature (digital/electronic) and "Whether tax invoice or bill of supply" depending on scheme.
- Note the customer's GSTIN on B2B invoices; B2C invoices use place of supply = delivery state (or supplier state for inter-state B2C rules - confirm with CA for e-invoicing/IRN).

## 4. Documents & lifecycle

| Event | Document | Stock effect |
|---|---|---|
| Dispatch to customer | Tax invoice (issued) | reservation -> **SOLD** (ledger `sale`, ref invoice id) |
| Mechanic billing approved | Tax invoice to customer/job | used_pending -> **SOLD** (ledger `sale`, ref invoice id) |
| Return / price revision | **Credit note** referencing original invoice no. & date | return_to_stock + reverse ledger; invoice stays, never edited/deleted |
| Cancellation before issue | Draft discarded (no number consumed) or voided with audit | reservation released |

- **Golden rule:** invoice issuance is the only trigger for SOLD. No invoice = no SOLD.
- An issued invoice is immutable. Corrections = credit note (and a fresh invoice if needed).
- Cancellation of an e-invoice (IRN) requires reporting within 24h on the IRP - out of scope unless e-invoicing applies.
- Invoice PDF is generated once and stored (versioned); re-download returns the stored copy. PDF shows CGST/SGST columns or IGST column depending on tax type.

## 5. E-invoicing & returns (verify current thresholds)

- E-invoicing (IRN via IRP) applies to taxpayers above the notified turnover threshold (currently ₹5 crore AATO - **verify**). If applicable, capture IRN/ack number/QR on the invoice; if not, mark `irn_status = not_applicable`.
- GST returns are filed by the CA from accounting data; provide exports: GSTR-1 summary (B2B invoice-wise, B2C summary, HSN summary) and a sales register CSV from issued invoices only (drafts excluded, credit notes negative).
- Do not build the return filing itself; build a clean, auditable export.

## 6. GSTIN & validation

- GSTIN = 15 chars: 2-digit state code, 10-char PAN, entity code, check digit. Validate with checksum on entry; store state code separately (first 2 digits) to drive CGST/SGST vs IGST.
- Place of supply: for goods = delivery address state; for services = recipient location. Confirm on B2B where the delivery state differs from the buyer's GSTIN state.
- Check: supplier state code == place of supply → CGST/SGST; else IGST.

## 7. Test cases to write (must pass)

- Intra-state 18%: CGST 9% + SGST 9%. Inter-state 18%: IGST 18%. Rounding of 0.005 paise cases.
- Invoice series increments per FY and never skips or duplicates under concurrency (use DB sequence/row lock).
- Credit note references original invoice, reduces taxable & tax correctly, returns stock only for goods actually returned.
- Draft invoice does not affect stock; issued invoice flips reservations to SOLD exactly once.
- GSTIN checksum rejected for wrong check digit; HSN required on every line (block issue without it).
- PDF shows the correct tax columns and amount in words; export matches invoice totals to the paisa.
