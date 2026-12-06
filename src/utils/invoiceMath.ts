import { Invoice } from '../types';

export interface InvoiceLineCalcResult {
  taxable_amount: number;
  gst_amount: number;
  line_total: number;
}

/**
 * Pure helper to compute GST taxable amount, tax amount, and line total
 * in either 'inclusive' or 'exclusive' mode matching PosBilling.
 */
export const calculateInvoiceLineValues = (
  price: number,
  qty: number,
  gstRate: number,
  mode: 'inclusive' | 'exclusive'
): InvoiceLineCalcResult => {
  const safePrice = Number(price) || 0;
  const safeQty = Number(qty) || 0;
  const safeGst = Number(gstRate) || 0;

  if (mode === 'inclusive') {
    const lineTotal = safePrice * safeQty;
    const taxable = safeGst > 0 ? lineTotal / (1 + safeGst / 100) : lineTotal;
    const gst = lineTotal - taxable;
    return {
      taxable_amount: Math.round(taxable * 100) / 100,
      gst_amount: Math.round(gst * 100) / 100,
      line_total: Math.round(lineTotal * 100) / 100,
    };
  }

  const taxable = safePrice * safeQty;
  const gst = (taxable * safeGst) / 100;
  const lineTotal = taxable + gst;
  return {
    taxable_amount: Math.round(taxable * 100) / 100,
    gst_amount: Math.round(gst * 100) / 100,
    line_total: Math.round(lineTotal * 100) / 100,
  };
};

/**
 * Auto-increments a sequential invoice number (e.g. INV-2026-0001 -> INV-2026-0002).
 */
export const getNextInvoiceNumber = (currentNum: string): string => {
  const match = currentNum.match(/^(.*?)(\d+)$/);
  if (match) {
    const prefix = match[1];
    const num = parseInt(match[2], 10) + 1;
    const padded = String(num).padStart(match[2].length, '0');
    return `${prefix}${padded}`;
  }
  const currentYear = new Date().getFullYear();
  return `INV-${currentYear}-${Date.now().toString().slice(-4)}`;
};

/**
 * Returns today's local calendar date as YYYY-MM-DD.
 */
export const getTodayLocalDateStr = (): string => {
  const d = new Date();
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 10);
};

/**
 * Generates formatted WhatsApp invoice share text matching Counter POS bills.
 */
export const buildInvoiceWhatsAppText = (
  inv: Invoice,
  items: Array<{ name: string; qty: number; unit: string; line_total: number }>,
  businessName: string
): string => {
  const itemsList = items
    .map((i) => `• ${i.name} (${i.qty} ${i.unit || 'pcs'}) = ₹${i.line_total}`)
    .join('\n');

  return (
    `🧾 *TAX INVOICE - ${businessName}*\n` +
    `Bill #: ${inv.invoice_number}\n` +
    `Date: ${new Date(inv.created_at).toLocaleString('en-IN')}\n` +
    `Customer: ${inv.customer_name}\n` +
    (inv.customer_gstin ? `Buyer GSTIN: ${inv.customer_gstin}\n` : '') +
    (inv.customer_address ? `Buyer Address: ${inv.customer_address}\n` : '') +
    `--------------------------------\n` +
    `${itemsList}\n` +
    `--------------------------------\n` +
    `Subtotal: ₹${inv.subtotal.toFixed(2)}\n` +
    (inv.discount_amount > 0 ? `Discount: -₹${inv.discount_amount.toFixed(2)}\n` : '') +
    `GST (CGST+SGST): ₹${inv.total_gst.toFixed(2)}\n` +
    `*GRAND TOTAL: ₹${inv.grand_total.toLocaleString('en-IN')}*\n` +
    `Payment Mode: ${inv.payment_mode}${inv.bank_account_label ? ` (${inv.bank_account_label})` : ''}\n\n` +
    `Thank you for shopping with ${businessName}!\n` +
    `Powered by nivopos.in`
  );
};
