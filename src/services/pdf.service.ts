import React from "react";
import {
  Document,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import bwipjs from "bwip-js";
import QRCode from "qrcode";

export interface BoxStickerGraphic {
  barcode: string;
  qrValue: string;
  code128DataUrl: string;
  qrSvg: string;
}

/**
 * Generates Code 128 PNG data URL (raw immutable Box ID BX-YYYY-NNNNN)
 * and QR SVG encoding the direct app scan URL (${APP_URL}/admin/inventory/scanner?barcode=BX-...).
 * Never encodes mutable quantity inside either scannable code.
 */
export async function generateBoxStickerGraphics(
  barcode: string
): Promise<BoxStickerGraphic> {
  const cleanCode = barcode.trim().toUpperCase();
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    ""
  )
    .trim()
    .replace(/\/$/, "");
  const qrValue = baseUrl
    ? `${baseUrl}/admin/inventory/scanner?barcode=${encodeURIComponent(cleanCode)}`
    : `/admin/inventory/scanner?barcode=${encodeURIComponent(cleanCode)}`;

  const pngBuffer = await bwipjs.toBuffer({
    bcid: "code128",
    text: cleanCode,
    scale: 3,
    height: 10,
    includetext: false,
    backgroundcolor: "ffffff",
    barcolor: "000000",
  });

  const qrSvg = await QRCode.toString(qrValue, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 2,
    width: 112,
    color: {
      dark: "#000000",
      light: "#ffffff",
    },
  });

  return {
    barcode: cleanCode,
    qrValue,
    code128DataUrl: `data:image/png;base64,${pngBuffer.toString("base64")}`,
    qrSvg,
  };
}

export interface GstInvoicePdfInput {
  invoiceNo: string;
  date: string;
  supplierName: string;
  supplierGstin: string;
  supplierAddress: string;
  supplierStateCode: string;
  customerName: string;
  customerGstin: string;
  placeOfSupplyStateCode: string;
  sourceLabel: string;
  lines: Array<{
    description: string;
    hsn: string;
    qty: number;
    uom: string;
    unitPrice: number;
    taxableValue: number;
    gstRate: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    lineTotal: number;
  }>;
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  roundOff: number;
  totalAmount: number;
  paymentTerms?: string | null;
  paidAmount?: number;
  balanceDue?: number;
  templateNotes?: string | null;
}

const styles = StyleSheet.create({
  page: {
    padding: 28,
    fontSize: 9,
    fontFamily: "Helvetica",
    color: "#111827",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 1.5,
    borderBottomColor: "#111827",
    paddingBottom: 10,
    marginBottom: 12,
  },
  title: {
    fontSize: 16,
    fontWeight: "bold",
  },
  subtitle: {
    fontSize: 8.5,
    color: "#4b5563",
    marginTop: 2,
  },
  metaBox: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 14,
    padding: 8,
    borderWidth: 1,
    borderColor: "#d1d5db",
  },
  col: {
    width: "48%",
  },
  label: {
    fontSize: 7.5,
    color: "#6b7280",
    textTransform: "uppercase",
    marginBottom: 2,
  },
  bold: {
    fontWeight: "bold",
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#f3f4f6",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: "#9ca3af",
    paddingVertical: 5,
    paddingHorizontal: 4,
    fontWeight: "bold",
    fontSize: 8,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: "#e5e7eb",
    paddingVertical: 5,
    paddingHorizontal: 4,
  },
  cDesc: { width: "28%" },
  cHsn: { width: "10%" },
  cQty: { width: "8%", textAlign: "right" },
  cRate: { width: "12%", textAlign: "right" },
  cTaxable: { width: "14%", textAlign: "right" },
  cTax: { width: "14%", textAlign: "right" },
  cTotal: { width: "14%", textAlign: "right" },
  totalsWrap: {
    marginTop: 14,
    alignItems: "flex-end",
  },
  totalsBox: {
    width: 220,
    borderWidth: 1,
    borderColor: "#d1d5db",
    padding: 8,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 3,
  },
  grandRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#111827",
    paddingTop: 5,
    marginTop: 4,
    fontWeight: "bold",
    fontSize: 10.5,
  },
  footer: {
    marginTop: 24,
    borderTopWidth: 0.5,
    borderTopColor: "#d1d5db",
    paddingTop: 8,
    fontSize: 7.5,
    color: "#6b7280",
  },
});

export async function generateGstInvoicePdfBuffer(
  data: GstInvoicePdfInput
): Promise<Buffer> {
  const isIntraState = data.supplierStateCode === data.placeOfSupplyStateCode;

  const doc = React.createElement(
    Document,
    null,
    React.createElement(
      Page,
      { size: "A4", style: styles.page },
      React.createElement(
        View,
        { style: styles.headerRow },
        React.createElement(
          View,
          null,
          React.createElement(Text, { style: styles.title }, "TAX INVOICE"),
          React.createElement(
            Text,
            { style: styles.subtitle },
            `${data.supplierName} • GSTIN: ${data.supplierGstin}`
          ),
          React.createElement(Text, { style: styles.subtitle }, data.supplierAddress)
        ),
        React.createElement(
          View,
          { style: { alignItems: "flex-end" } },
          React.createElement(Text, { style: styles.bold }, `Invoice No: ${data.invoiceNo}`),
          React.createElement(Text, null, `Date: ${data.date}`),
          React.createElement(Text, null, `Ref: ${data.sourceLabel}`),
          React.createElement(Text, null, "Reverse Charge: No")
        )
      ),
      React.createElement(
        View,
        { style: styles.metaBox },
        React.createElement(
          View,
          { style: styles.col },
          React.createElement(Text, { style: styles.label }, "Billed To"),
          React.createElement(Text, { style: styles.bold }, data.customerName),
          React.createElement(Text, null, `GSTIN: ${data.customerGstin}`)
        ),
        React.createElement(
          View,
          { style: styles.col },
          React.createElement(Text, { style: styles.label }, "Place of Supply"),
          React.createElement(
            Text,
            { style: styles.bold },
            `State Code: ${data.placeOfSupplyStateCode} (${
              isIntraState ? "Intra-State CGST+SGST" : "Inter-State IGST"
            })`
          )
        )
      ),
      React.createElement(
        View,
        { style: styles.tableHeader },
        React.createElement(Text, { style: styles.cDesc }, "Item / Description"),
        React.createElement(Text, { style: styles.cHsn }, "HSN"),
        React.createElement(Text, { style: styles.cQty }, "Qty"),
        React.createElement(Text, { style: styles.cRate }, "Rate (INR)"),
        React.createElement(Text, { style: styles.cTaxable }, "Taxable"),
        React.createElement(
          Text,
          { style: styles.cTax },
          isIntraState ? "CGST+SGST" : "IGST"
        ),
        React.createElement(Text, { style: styles.cTotal }, "Line Total")
      ),
      ...data.lines.map((line, idx) =>
        React.createElement(
          View,
          { key: String(idx), style: styles.tableRow },
          React.createElement(Text, { style: styles.cDesc }, line.description),
          React.createElement(Text, { style: styles.cHsn }, line.hsn),
          React.createElement(
            Text,
            { style: styles.cQty },
            `${line.qty} ${line.uom}`
          ),
          React.createElement(
            Text,
            { style: styles.cRate },
            line.unitPrice.toFixed(2)
          ),
          React.createElement(
            Text,
            { style: styles.cTaxable },
            line.taxableValue.toFixed(2)
          ),
          React.createElement(
            Text,
            { style: styles.cTax },
            isIntraState
              ? `${(line.cgstAmount + line.sgstAmount).toFixed(2)} (${line.gstRate}%)`
              : `${line.igstAmount.toFixed(2)} (${line.gstRate}%)`
          ),
          React.createElement(
            Text,
            { style: styles.cTotal },
            line.lineTotal.toFixed(2)
          )
        )
      ),
      React.createElement(
        View,
        { style: styles.totalsWrap },
        React.createElement(
          View,
          { style: styles.totalsBox },
          React.createElement(
            View,
            { style: styles.totalRow },
            React.createElement(Text, null, "Taxable Subtotal"),
            React.createElement(Text, null, `INR ${data.subtotal.toFixed(2)}`)
          ),
          isIntraState
            ? React.createElement(
                React.Fragment,
                null,
                React.createElement(
                  View,
                  { style: styles.totalRow },
                  React.createElement(Text, null, "CGST"),
                  React.createElement(Text, null, `INR ${data.cgstAmount.toFixed(2)}`)
                ),
                React.createElement(
                  View,
                  { style: styles.totalRow },
                  React.createElement(Text, null, "SGST"),
                  React.createElement(Text, null, `INR ${data.sgstAmount.toFixed(2)}`)
                )
              )
            : React.createElement(
                View,
                { style: styles.totalRow },
                React.createElement(Text, null, "IGST"),
                React.createElement(Text, null, `INR ${data.igstAmount.toFixed(2)}`)
              ),
          React.createElement(
            View,
            { style: styles.totalRow },
            React.createElement(Text, null, "Round Off"),
            React.createElement(Text, null, `INR ${data.roundOff.toFixed(2)}`)
          ),
          React.createElement(
            View,
            { style: styles.grandRow },
            React.createElement(Text, null, "Grand Total"),
            React.createElement(Text, null, `INR ${data.totalAmount.toFixed(2)}`)
          ),
          data.paidAmount !== undefined
            ? React.createElement(
                View,
                { style: styles.totalRow },
                React.createElement(Text, null, "Amount Paid"),
                React.createElement(Text, null, `INR ${data.paidAmount.toFixed(2)}`)
              )
            : null,
          data.balanceDue !== undefined
            ? React.createElement(
                View,
                { style: styles.totalRow },
                React.createElement(Text, null, "Balance Due"),
                React.createElement(
                  Text,
                  null,
                  `INR ${data.balanceDue.toFixed(2)}`
                )
              )
            : null
        )
      ),
      data.paymentTerms || data.templateNotes
        ? React.createElement(
            View,
            {
              style: {
                marginTop: 10,
                padding: 8,
                borderWidth: 1,
                borderColor: "#e5e7eb",
                backgroundColor: "#f9fafb",
              },
            },
            data.paymentTerms
              ? React.createElement(
                  Text,
                  { style: { fontSize: 9, fontWeight: "bold", color: "#111827" } },
                  `Payment Terms: ${data.paymentTerms}`
                )
              : null,
            data.templateNotes
              ? React.createElement(
                  Text,
                  { style: { fontSize: 8, color: "#4b5563", marginTop: 3 } },
                  data.templateNotes
                )
              : null
          )
        : null,
      React.createElement(
        View,
        { style: styles.footer },
        React.createElement(
          Text,
          null,
          "Generated by Lisco Inventory & Custody CRM • Private Tax Document • Authorized Signatory"
        )
      )
    )
  );

  return renderToBuffer(doc);
}
