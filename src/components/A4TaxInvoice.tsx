import React from 'react';
import { StoreProfile } from '../types';
import {
  ThermalReceiptItemInput,
  ThermalReceiptInvoiceInput,
  ProductHsnLookupItem,
} from './ThermalReceipt';

export interface A4TaxInvoiceProps {
  storeProfile: StoreProfile | null;
  invoice: ThermalReceiptInvoiceInput & {
    bill_number?: string;
    bill_date?: string;
    status?: string;
    bank_account_label?: string | null;
  };
  items: ThermalReceiptItemInput[];
  productsLookup?: ProductHsnLookupItem[];
  id?: string;
  className?: string;
}

/**
 * Returns Indian GST Place of Supply (e.g. '09-UP') derived from the first two digits
 * of GSTIN, state name, or city.
 */
const getPlaceOfSupply = (gstin?: string, stateOrCity?: string): string => {
  if (gstin && gstin.trim().length >= 2) {
    const code = gstin.trim().slice(0, 2);
    const STATE_CODES: Record<string, string> = {
      '01': '01-JK',
      '02': '02-HP',
      '03': '03-PB',
      '04': '04-CH',
      '05': '05-UK',
      '06': '06-HR',
      '07': '07-DL',
      '08': '08-RJ',
      '09': '09-UP',
      '10': '10-BR',
      '11': '11-SK',
      '12': '12-AR',
      '13': '13-NL',
      '14': '14-MN',
      '15': '15-MZ',
      '16': '16-TR',
      '17': '17-ML',
      '18': '18-AS',
      '19': '19-WB',
      '20': '20-JH',
      '21': '21-OR',
      '22': '22-CG',
      '23': '23-MP',
      '24': '24-GJ',
      '26': '26-DD',
      '27': '27-MH',
      '28': '28-AP',
      '29': '29-KA',
      '30': '30-GA',
      '31': '31-LD',
      '32': '32-KL',
      '33': '33-TN',
      '34': '34-PY',
      '35': '35-AN',
      '36': '36-TG',
      '37': '37-AD',
      '38': '38-LA',
    };
    if (STATE_CODES[code]) {
      return STATE_CODES[code];
    }
  }
  if (stateOrCity && stateOrCity.trim()) {
    const raw = stateOrCity.trim().toUpperCase();
    if (raw.includes('UP') || raw.includes('UTTAR PRADESH')) return '09-UP';
    if (raw.includes('MH') || raw.includes('MAHARASHTRA')) return '27-MH';
    if (raw.includes('DL') || raw.includes('DELHI')) return '07-DL';
    if (raw.includes('HR') || raw.includes('HARYANA')) return '06-HR';
    if (raw.includes('RJ') || raw.includes('RAJASTHAN')) return '08-RJ';
    if (raw.includes('GJ') || raw.includes('GUJARAT')) return '24-GJ';
    if (raw.includes('MP') || raw.includes('MADHYA PRADESH')) return '23-MP';
    if (raw.includes('KA') || raw.includes('KARNATAKA')) return '29-KA';
    if (raw.includes('TN') || raw.includes('TAMIL NADU')) return '33-TN';
    if (raw.includes('WB') || raw.includes('WEST BENGAL')) return '19-WB';
  }
  return '09-UP';
};

/**
 * Converts numbers into Indian currency words
 */
function numberToWordsIndian(num: number): string {
  if (isNaN(num) || num < 0) return '';
  if (num === 0) return 'Zero Rupees Only';

  const a = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const b = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  function convertTwoDigits(n: number): string {
    if (n < 20) return a[n];
    const tens = b[Math.floor(n / 10)];
    const units = a[n % 10];
    return units ? `${tens} ${units}` : tens;
  }

  function convertThreeDigits(n: number): string {
    const hundred = Math.floor(n / 100);
    const rest = n % 100;
    if (hundred === 0) return convertTwoDigits(rest);
    const hundredStr = `${a[hundred]} Hundred`;
    if (rest === 0) return hundredStr;
    return `${hundredStr} ${convertTwoDigits(rest)}`;
  }

  const integerPart = Math.floor(num);
  const decimalPart = Math.round((num - integerPart) * 100);

  let str = '';
  const crore = Math.floor(integerPart / 10000000);
  const lakh = Math.floor((integerPart % 10000000) / 100000);
  const thousand = Math.floor((integerPart % 100000) / 1000);
  const remainder = integerPart % 1000;

  if (crore > 0) {
    str += `${convertThreeDigits(crore)} Crore `;
  }
  if (lakh > 0) {
    str += `${convertTwoDigits(lakh)} Lakh `;
  }
  if (thousand > 0) {
    str += `${convertTwoDigits(thousand)} Thousand `;
  }
  if (remainder > 0) {
    str += `${convertThreeDigits(remainder)} `;
  }

  str = str.trim() + ' Rupees';

  if (decimalPart > 0) {
    str += ` and ${convertTwoDigits(decimalPart)} Paise`;
  }

  return str + ' Only';
}

export const A4TaxInvoice: React.FC<A4TaxInvoiceProps> = ({
  storeProfile,
  invoice,
  items,
  productsLookup = [],
  id,
  className = '',
}) => {
  // 1. Store Header Info
  const storeName =
    storeProfile?.business_name?.trim() ||
    storeProfile?.store_name?.trim() ||
    storeProfile?.full_name?.trim() ||
    'NIVO RETAIL STORE';

  const addressParts = [
    storeProfile?.store_address?.trim(),
    storeProfile?.city?.trim(),
  ].filter(Boolean);
  const registeredAddress = addressParts.join(', ');

  const storeGstin = storeProfile?.gstin?.trim() || '';
  const storePhone = storeProfile?.phone?.trim() || '';
  const storeEmail = storeProfile?.email?.trim() || '';

  // Store Bank Accounts (prefer bank selected on invoice if saved, else default/first)
  const bankAccountLabel = (invoice as any)?.bank_account_label;
  const defaultBank =
    (bankAccountLabel &&
      storeProfile?.bank_accounts?.find(
        (b) => `${b.bank_name} - ••••${b.account_number.slice(-4)}` === bankAccountLabel
      )) ||
    storeProfile?.bank_accounts?.find((b) => b.is_default) ||
    storeProfile?.bank_accounts?.[0] ||
    null;

  // 2. Invoice Metadata
  const invoiceNum = invoice.invoice_number || invoice.bill_number || 'INV-000000';
  const customerGstin = (invoice.customer_gstin || invoice.buyer_gstin || invoice.gstin || '').trim();
  const hasBuyerGstin = Boolean(customerGstin && customerGstin.length > 0);

  const rawDateStr = invoice.bill_date || invoice.invoice_date || invoice.created_at;
  let invoiceDate = new Date();
  if (rawDateStr) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDateStr)) {
      const [y, m, d] = rawDateStr.split('-').map(Number);
      invoiceDate = new Date(y, m - 1, d);
    } else {
      invoiceDate = new Date(rawDateStr);
    }
  }
  const formattedDate = invoiceDate
    .toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
    .replace(/ /g, '-');

  const storePlaceOfSupply = getPlaceOfSupply(storeGstin, storeProfile?.city);

  // 3. Buyer & Transport / Dispatch Details
  const customerName = invoice.customer_name?.trim() || 'Counter Customer';
  const customerPhone = invoice.customer_phone?.trim() || '';
  const customerAddress = (invoice.customer_address || invoice.buyer_address || invoice.address || '').trim();
  const vehicleNumber = (invoice.vehicle_number || '').trim().toUpperCase();
  const ewayBillNumber = (invoice.eway_bill_number || '').trim();
  const buyerPlaceOfSupply = hasBuyerGstin
    ? getPlaceOfSupply(customerGstin)
    : storePlaceOfSupply;

  // Inter-state check (First two digits of GSTIN compare)
  const storeStateCode = storeGstin.slice(0, 2);
  const buyerStateCode = customerGstin.slice(0, 2);
  const isInterState =
    hasBuyerGstin &&
    storeStateCode.length === 2 &&
    buyerStateCode.length === 2 &&
    storeStateCode !== buyerStateCode;

  // 4. Line Items Normalization
  const normalizedItems = items.map((it, idx) => {
    const name = it.name || it.product_name || `Item ${idx + 1}`;
    const qty = parseFloat(String(it.qty ?? it.quantity ?? 1)) || 1;
    const unit = (it.unit || 'pcs').trim();
    const price = parseFloat(String(it.price ?? it.unit_price ?? 0)) || 0;
    const mrp = it.mrp ? parseFloat(String(it.mrp)) : price;
    let resolvedHsn = (it.hsn_code || (it as any).hsn || '').trim();
    if (!resolvedHsn && productsLookup && productsLookup.length > 0) {
      const productMatch = productsLookup.find(
        (p) =>
          (it.product_id && p.id === it.product_id) ||
          (it.barcode && p.barcode && p.barcode.trim().toLowerCase() === String(it.barcode).trim().toLowerCase()) ||
          (name && p.name && p.name.trim().toLowerCase() === name.trim().toLowerCase())
      );
      resolvedHsn = (productMatch?.hsn_code || productMatch?.hsn || '').trim();
    }
    const hsn = resolvedHsn || '-';
    const gstRate = parseFloat(String(it.gst_rate ?? 0)) || 0;

    const lineTotal =
      it.line_total !== undefined && it.line_total !== null
        ? parseFloat(String(it.line_total)) || 0
        : Math.round(qty * price * 100) / 100;

    // Backward calculation for tax-inclusive rate & taxable
    const taxableAmount =
      gstRate > 0
        ? Math.round((lineTotal / (1 + gstRate / 100)) * 100) / 100
        : lineTotal;
    const gstAmount = Math.round((lineTotal - taxableAmount) * 100) / 100;
    const unitRate = qty > 0 ? Math.round((taxableAmount / qty) * 100) / 100 : price;

    return {
      index: idx + 1,
      name,
      hsn,
      qty,
      unit,
      mrp,
      unitRate,
      gstRate,
      taxableAmount,
      gstAmount,
      lineTotal,
    };
  });

  const totalQty = normalizedItems.reduce((acc, it) => acc + it.qty, 0);
  const totalTaxable = Math.round(
    normalizedItems.reduce((acc, it) => acc + it.taxableAmount, 0) * 100
  ) / 100;

  // 5. Slab-wise GST Breakdown
  const slabMap = new Map<number, { rate: number; taxable: number; taxAmount: number }>();
  normalizedItems.forEach((it) => {
    const existing = slabMap.get(it.gstRate) || {
      rate: it.gstRate,
      taxable: 0,
      taxAmount: 0,
    };
    existing.taxable += it.taxableAmount;
    existing.taxAmount += it.gstAmount;
    slabMap.set(it.gstRate, existing);
  });

  const sortedSlabs = Array.from(slabMap.values()).sort((a, b) => a.rate - b.rate);
  const totalGstAmount = Math.round(
    sortedSlabs.reduce((acc, s) => acc + s.taxAmount, 0) * 100
  ) / 100;

  const discount = parseFloat(String(invoice.discount_amount ?? 0)) || 0;
  const rawGrandTotal =
    parseFloat(String(invoice.grand_total ?? 0)) ||
    Math.max(0, Math.round((totalTaxable + totalGstAmount - discount) * 100) / 100);

  const roundedGrandTotal = Math.round(rawGrandTotal);
  const roundOff = Math.round((roundedGrandTotal - rawGrandTotal) * 100) / 100;
  const finalGrandTotal = roundedGrandTotal;

  const amountInWords = numberToWordsIndian(finalGrandTotal);

  return (
    <div
      id={id}
      className={`a4-print-wrapper bg-white text-black leading-snug font-sans select-text border border-slate-300 p-5 max-w-[210mm] mx-auto shadow-sm ${className}`}
      style={{
        color: '#000000',
        backgroundColor: '#FFFFFF',
        fontSize: '11px',
        boxSizing: 'border-box',
        fontFamily: "'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      }}
    >
      {/* 1. Header: Store Branding & Tax Invoice Header */}
      <div className="border-b-2 border-slate-900 pb-3 flex justify-between items-start gap-4">
        <div>
          <span className="inline-block px-2 py-0.5 text-[10px] font-bold tracking-widest bg-[#0F172A] text-white uppercase rounded-xs mb-1">
            TAX INVOICE
          </span>
          <h1 className="text-xl font-black uppercase text-slate-900 tracking-tight leading-none">
            {storeName}
          </h1>
          {registeredAddress && (
            <p className="text-[11px] text-slate-700 mt-1 max-w-md">{registeredAddress}</p>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] font-semibold text-slate-800 mt-1">
            {storeGstin && <span>GSTIN: <strong>{storeGstin}</strong></span>}
            {storePhone && <span>Phone: {storePhone}</span>}
            {storeEmail && <span>Email: {storeEmail}</span>}
          </div>
        </div>

        {/* Invoice Metadata Pill */}
        <div className="text-right shrink-0">
          <div className="border border-slate-300 rounded-lg p-2.5 bg-slate-50 min-w-[200px] text-[11px] space-y-1">
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-slate-600 font-semibold uppercase text-[10px]">Invoice No:</span>
              <span className="font-mono font-black text-slate-900 text-xs">{invoiceNum}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-slate-600 font-semibold uppercase text-[10px]">Date:</span>
              <span className="font-mono font-bold text-slate-900">{formattedDate}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-slate-600 font-semibold uppercase text-[10px]">Place of Supply:</span>
              <span className="font-mono text-slate-800 font-bold">{buyerPlaceOfSupply}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Buyer (B2B / B2C) Details Box */}
      <div className="my-3 border border-slate-300 rounded-lg overflow-hidden grid grid-cols-2 text-[11px]">
        <div className="p-2.5 bg-slate-50/70 border-r border-slate-300 space-y-1">
          <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            Bill To (Buyer / Recipient)
          </span>
          <div className="font-bold text-xs text-slate-900">{customerName}</div>
          {customerAddress && <div className="text-slate-700 leading-snug">{customerAddress}</div>}
          {customerPhone && <div className="text-slate-700">Phone: {customerPhone}</div>}
        </div>

        <div className="p-2.5 bg-slate-50/70 space-y-1">
          <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            Tax Registration & Dispatch
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-slate-600">Buyer GSTIN:</span>
            <span className="font-mono font-bold text-slate-900">
              {customerGstin || 'URP (Unregistered Person)'}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-slate-600">State Code:</span>
            <span className="font-mono text-slate-900">{buyerPlaceOfSupply}</span>
          </div>
          {(vehicleNumber || ewayBillNumber) && (
            <div className="pt-1 mt-1 border-t border-slate-200 space-y-0.5">
              <span className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                Transport / Dispatch Details
              </span>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5">
                {vehicleNumber && (
                  <span>
                    <span className="text-slate-600">Vehicle No.: </span>
                    <strong className="font-mono text-slate-900">{vehicleNumber}</strong>
                  </span>
                )}
                {ewayBillNumber && (
                  <span>
                    <span className="text-slate-600">E-Way Bill No.: </span>
                    <strong className="font-mono text-slate-900">{ewayBillNumber}</strong>
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. Full-width Itemized Table */}
      <div className="border border-slate-300 rounded-lg overflow-hidden my-2.5">
        <table className="w-full text-[11px] border-collapse text-left">
          <thead className="bg-slate-100 text-[10px] uppercase font-bold text-slate-800 border-b border-slate-300">
            <tr>
              <th className="py-1 px-1.5 text-center w-8 border-r border-slate-200">#</th>
              <th className="py-1 px-1.5 border-r border-slate-200">Item Description</th>
              <th className="py-1 px-1.5 text-center border-r border-slate-200 w-16">HSN/SAC</th>
              <th className="py-1 px-1.5 text-center border-r border-slate-200 w-12">Qty</th>
              <th className="py-1 px-1.5 text-center border-r border-slate-200 w-12">Unit</th>
              <th className="py-1 px-1.5 text-right border-r border-slate-200 w-16">MRP (₹)</th>
              <th className="py-1 px-1.5 text-right border-r border-slate-200 w-16">Rate (₹)</th>
              <th className="py-1 px-1.5 text-center border-r border-slate-200 w-12">GST</th>
              <th className="py-1 px-1.5 text-right border-r border-slate-200 w-20">Taxable (₹)</th>
              <th className="py-1 px-1.5 text-right w-20">Total (₹)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {normalizedItems.map((it) => (
              <tr key={it.index} className="hover:bg-slate-50/50">
                <td className="py-1 px-1.5 text-center font-mono text-slate-500 border-r border-slate-200">
                  {it.index}
                </td>
                <td className="py-1 px-1.5 font-bold text-slate-900 border-r border-slate-200">
                  {it.name}
                </td>
                <td className="py-1 px-1.5 text-center font-mono text-slate-600 border-r border-slate-200">
                  {it.hsn}
                </td>
                <td className="py-1 px-1.5 text-center font-mono font-bold text-slate-900 border-r border-slate-200">
                  {it.qty}
                </td>
                <td className="py-1 px-1.5 text-center text-slate-600 border-r border-slate-200">
                  {it.unit}
                </td>
                <td className="py-1 px-1.5 text-right font-mono text-slate-600 border-r border-slate-200">
                  {it.mrp.toFixed(2)}
                </td>
                <td className="py-1 px-1.5 text-right font-mono text-slate-800 border-r border-slate-200">
                  {it.unitRate.toFixed(2)}
                </td>
                <td className="py-1 px-1.5 text-center font-mono font-semibold text-slate-700 border-r border-slate-200">
                  {it.gstRate}%
                </td>
                <td className="py-1 px-1.5 text-right font-mono text-slate-800 border-r border-slate-200">
                  {it.taxableAmount.toFixed(2)}
                </td>
                <td className="py-1 px-1.5 text-right font-mono font-bold text-slate-900">
                  {it.lineTotal.toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-slate-100/80 font-bold border-t-2 border-slate-300 text-[11px]">
            <tr>
              <td colSpan={3} className="py-1.5 px-1.5 text-right uppercase border-r border-slate-200">
                Total Units & Subtotal:
              </td>
              <td className="py-1.5 px-1.5 text-center font-mono border-r border-slate-200">{totalQty}</td>
              <td colSpan={4} className="border-r border-slate-200" />
              <td className="py-1.5 px-1.5 text-right font-mono border-r border-slate-200">
                ₹{totalTaxable.toFixed(2)}
              </td>
              <td className="py-1.5 px-1.5 text-right font-mono">
                ₹{(totalTaxable + totalGstAmount).toFixed(2)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* 4. Slab-wise GST Summary & Grand Total Split */}
      <div className="a4-summary-block grid grid-cols-12 gap-3 my-2 break-inside-avoid items-stretch">
        {/* Left 7 cols: Slab-wise Tax Summary */}
        <div className="col-span-7 flex flex-col">
          <div className="border border-slate-300 rounded-lg overflow-hidden flex-1">
            <div className="bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-700 uppercase border-b border-slate-300">
              GST Slab-wise Tax Summary ({isInterState ? 'Inter-State IGST' : 'Intra-State CGST + SGST'})
            </div>
            <table className="w-full text-[10px] border-collapse text-left font-mono">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-1 px-2 border-r border-slate-200">Rate</th>
                  <th className="py-1 px-2 text-right border-r border-slate-200">Taxable</th>
                  {!isInterState ? (
                    <>
                      <th className="py-1 px-2 text-right border-r border-slate-200">CGST</th>
                      <th className="py-1 px-2 text-right border-r border-slate-200">SGST</th>
                    </>
                  ) : (
                    <th className="py-1 px-2 text-right border-r border-slate-200">IGST</th>
                  )}
                  <th className="py-1 px-2 text-right">Total Tax</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedSlabs.map((s) => {
                  const halfTax = Math.round((s.taxAmount / 2) * 100) / 100;
                  const sgstTax = Math.round((s.taxAmount - halfTax) * 100) / 100;
                  return (
                    <tr key={s.rate}>
                      <td className="py-1 px-2 font-bold border-r border-slate-200">{s.rate}%</td>
                      <td className="py-1 px-2 text-right border-r border-slate-200">₹{s.taxable.toFixed(2)}</td>
                      {!isInterState ? (
                        <>
                          <td className="py-1 px-2 text-right border-r border-slate-200">₹{halfTax.toFixed(2)}</td>
                          <td className="py-1 px-2 text-right border-r border-slate-200">₹{sgstTax.toFixed(2)}</td>
                        </>
                      ) : (
                        <td className="py-1 px-2 text-right border-r border-slate-200">₹{s.taxAmount.toFixed(2)}</td>
                      )}
                      <td className="py-1 px-2 text-right font-bold">₹{s.taxAmount.toFixed(2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right 5 cols: Invoice Total Summary */}
        <div className="col-span-5 flex flex-col">
          <div className="border border-slate-300 rounded-lg p-2.5 bg-slate-50 space-y-1 text-xs flex-1 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex justify-between items-center text-slate-600">
                <span>Total Taxable Value:</span>
                <span className="font-mono font-bold text-slate-900">₹{totalTaxable.toFixed(2)}</span>
              </div>

              {!isInterState ? (
                <>
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Central GST (CGST):</span>
                    <span className="font-mono font-bold text-slate-900">
                      ₹{(Math.round((totalGstAmount / 2) * 100) / 100).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600">
                    <span>State GST (SGST):</span>
                    <span className="font-mono font-bold text-slate-900">
                      ₹{(Math.round((totalGstAmount - Math.round((totalGstAmount / 2) * 100) / 100) * 100) / 100).toFixed(2)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between items-center text-slate-600">
                  <span>Integrated GST (IGST):</span>
                  <span className="font-mono font-bold text-slate-900">₹{totalGstAmount.toFixed(2)}</span>
                </div>
              )}

              {discount > 0 && (
                <div className="flex justify-between items-center text-slate-600">
                  <span>Special Discount:</span>
                  <span className="font-mono font-bold text-rose-600">-₹{discount.toFixed(2)}</span>
                </div>
              )}

              {roundOff !== 0 && (
                <div className="flex justify-between items-center text-slate-600">
                  <span>Round Off:</span>
                  <span className="font-mono font-bold text-slate-800">
                    {roundOff > 0 ? `+₹${roundOff.toFixed(2)}` : `-₹${Math.abs(roundOff).toFixed(2)}`}
                  </span>
                </div>
              )}
            </div>

            <div className="pt-1.5 border-t-2 border-slate-900 flex justify-between items-baseline">
              <span className="font-black text-sm uppercase text-slate-900">Grand Total:</span>
              <span className="font-mono font-black text-lg text-slate-900">
                ₹{finalGrandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Amount in Words */}
      <div className="px-2.5 py-1.5 mb-2 rounded-md border border-slate-300 bg-slate-50 text-[11px] flex flex-wrap items-baseline gap-1.5">
        <span className="text-[10px] uppercase font-bold text-slate-600">Amount in Words:</span>
        <span className="font-bold text-slate-900 italic">{amountInWords}</span>
      </div>

      {/* Organised 2-Column Bank Details & Signatory Footer Grid */}
      <div className="a4-footer-block grid grid-cols-12 border border-slate-300 rounded-md overflow-hidden break-inside-avoid">
        {defaultBank && (
          <div className="col-span-7 p-2.5 border-r border-slate-300 bg-white">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              BANK DETAILS FOR SETTLEMENT
            </div>
            <div className="grid grid-cols-[88px_1fr] gap-y-0.5 text-[11px] text-slate-800">
              <span className="text-slate-600">Bank Name:</span>
              <span className="font-bold text-slate-900">{defaultBank.bank_name || '—'}</span>
              <span className="text-slate-600">A/C Number:</span>
              <span className="font-mono font-bold text-slate-900">{defaultBank.account_number || '—'}</span>
              <span className="text-slate-600">IFSC Code:</span>
              <span className="font-mono font-bold text-slate-900">{defaultBank.ifsc_code || '—'}</span>
              <span className="text-slate-600">Branch:</span>
              <span className="font-semibold text-slate-900">{defaultBank.branch || '—'}</span>
            </div>
          </div>
        )}

        <div
          className={`${
            defaultBank ? 'col-span-5' : 'col-span-12'
          } p-2.5 flex flex-col justify-between text-right bg-white`}
        >
          <div className="text-[10px] font-bold uppercase text-slate-700">
            For {storeName}
          </div>
          <div className="text-[11px] font-semibold text-slate-800 pt-8 border-t border-dashed border-slate-300 mt-auto">
            Authorised Signatory
          </div>
        </div>
      </div>

      {/* 5. Terms & Declarations Footer */}
      <div className="a4-footer-block mt-2 pt-1.5 border-t border-dashed border-slate-300 flex justify-between items-center text-[10px] text-slate-500 break-inside-avoid">
        <div>
          <strong>Declaration:</strong> We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.
        </div>
        <div className="shrink-0 italic font-medium">
          This is a computer generated invoice.
        </div>
      </div>
    </div>
  );
};

export default A4TaxInvoice;
