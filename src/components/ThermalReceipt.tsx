import React from 'react';
import { StoreProfile } from '../types';
import {
  buildCleanStoreAddressFromProfile,
  formatNormalizedPaymentMode,
  getPlaceOfSupply,
  normalizeInvoiceForDisplay,
} from '../utils/normalizeInvoiceData';

export interface ThermalReceiptItemInput {
  product_id?: string | null;
  name?: string;
  product_name?: string;
  barcode?: string | null;
  qty?: number | string;
  quantity?: number | string;
  unit?: string;
  price?: number | string;
  unit_price?: number | string;
  rate?: number | string;
  gst_rate?: number | string;
  gst_percent?: number | string;
  tax_rate?: number | string;
  taxable_amount?: number | string | null;
  line_total?: number | string;
  total?: number | string;
  amount?: number | string;
  mrp?: number | string;
  hsn_code?: string | null;
  hsn?: string | null;
}

export interface ProductHsnLookupItem {
  id?: string;
  name?: string;
  barcode?: string | null;
  hsn_code?: string | null;
  hsn?: string | null;
  mrp?: number | string | null;
}

export interface ThermalReceiptInvoiceInput {
  invoice_number: string;
  bill_number?: string;
  bill_date?: string;
  invoice_date?: string;
  created_at?: string;
  tax_mode?: string | null;
  is_tax_inclusive?: boolean | null;
  payment_mode?: string | null;
  payment_method?: string | null;
  payment_type?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_gstin?: string | null;
  buyer_gstin?: string | null;
  gstin?: string | null;
  customer_address?: string | null;
  buyer_address?: string | null;
  address?: string | null;
  vehicle_number?: string | null;
  vehicle_no?: string | null;
  eway_bill_number?: string | null;
  eway_bill_no?: string | null;
  eway_no?: string | null;
  discount_amount?: number | string | null;
  grand_total?: number | string | null;
  subtotal?: number | string | null;
  total_gst?: number | string | null;
  items_json?: any[] | null;
}

export interface ThermalReceiptProps {
  storeProfile: StoreProfile | null;
  invoice: ThermalReceiptInvoiceInput;
  items: ThermalReceiptItemInput[];
  productsLookup?: ProductHsnLookupItem[];
  id?: string;
  className?: string;
}

export const ThermalReceipt: React.FC<ThermalReceiptProps> = ({
  storeProfile,
  invoice,
  items,
  productsLookup = [],
  id,
  className = '',
}) => {
  // 1. Header Information
  const storeName =
    storeProfile?.business_name?.trim() ||
    storeProfile?.store_name?.trim() ||
    storeProfile?.full_name?.trim() ||
    'NIVO STORE';

  const registeredAddress = buildCleanStoreAddressFromProfile(
    storeProfile?.store_address,
    storeProfile?.city,
    (storeProfile as any)?.state
  );

  const gstin = storeProfile?.gstin?.trim() || '';
  const phone = storeProfile?.phone?.trim() || '';

  // 2. Normalized Invoice & Line Items (backward-compatible with historical Supabase bills)
  const normalized = normalizeInvoiceForDisplay(invoice, items, productsLookup);
  const normalizedItems = normalized.items;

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
  const timeSourceDate = invoice.created_at ? new Date(invoice.created_at) : invoiceDate;
  const formattedDate = invoiceDate
    .toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
    .replace(/ /g, '-');
  const formattedTime = timeSourceDate.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const paymentMode = formatNormalizedPaymentMode(normalized.paymentMode);
  const storePlaceOfSupply = getPlaceOfSupply(gstin, storeProfile?.city);
  const placeOfSupply = hasBuyerGstin ? getPlaceOfSupply(customerGstin) : storePlaceOfSupply;

  const storeStateCode = gstin.slice(0, 2);
  const buyerStateCode = customerGstin.slice(0, 2);
  const isInterState =
    hasBuyerGstin &&
    storeStateCode.length === 2 &&
    buyerStateCode.length === 2 &&
    storeStateCode !== buyerStateCode;

  const customerName = invoice.customer_name?.trim() || '';
  const customerPhone = invoice.customer_phone?.trim() || '';
  const customerAddress = (invoice.customer_address || invoice.buyer_address || invoice.address || '').trim();
  const vehicleNumber = normalized.vehicleNumber.toUpperCase();
  const ewayBillNumber = normalized.ewayBillNumber;
  const hasCustomer =
    customerName &&
    customerName.toLowerCase() !== 'counter customer' &&
    customerName.toLowerCase() !== 'walk-in customer';

  // 3. Totals & Slab-wise GST Breakdown (unified with A4TaxInvoice)
  const totalItems = normalizedItems.length;
  const totalQty = Math.round(normalizedItems.reduce((sum, it) => sum + it.qty, 0) * 100) / 100;

  const slabMap = new Map<number, { rate: number; taxable: number; taxAmount: number }>();
  normalizedItems.forEach((it) => {
    const gstAmount = Math.round((it.lineTotal - it.taxableAmount) * 100) / 100;
    const existing = slabMap.get(it.gstRate) || {
      rate: it.gstRate,
      taxable: 0,
      taxAmount: 0,
    };
    existing.taxable += it.taxableAmount;
    existing.taxAmount += gstAmount;
    slabMap.set(it.gstRate, existing);
  });

  const sortedSlabs = Array.from(slabMap.values()).sort((a, b) => a.rate - b.rate);

  const gstBreakdown = sortedSlabs.map((s) => {
    const taxable = Math.round(s.taxable * 100) / 100;
    const taxAmount = Math.round(s.taxAmount * 100) / 100;
    const cgst = Math.round((taxAmount / 2) * 100) / 100;
    const sgst = Math.round((taxAmount - cgst) * 100) / 100;
    return {
      rate: s.rate,
      taxable,
      cgst,
      sgst,
      totalTax: taxAmount,
    };
  });

  const totalTaxable = Math.round(gstBreakdown.reduce((sum, s) => sum + s.taxable, 0) * 100) / 100;
  const totalCgst = Math.round(gstBreakdown.reduce((sum, s) => sum + s.cgst, 0) * 100) / 100;
  const totalSgst = Math.round(gstBreakdown.reduce((sum, s) => sum + s.sgst, 0) * 100) / 100;
  const totalTaxAmount = Math.round(gstBreakdown.reduce((sum, s) => sum + s.totalTax, 0) * 100) / 100;

  const discount = parseFloat(String(invoice.discount_amount ?? 0)) || 0;
  const rawGrandTotal =
    parseFloat(String(invoice.grand_total ?? 0)) ||
    Math.max(0, Math.round((totalTaxable + totalTaxAmount - discount) * 100) / 100);
  const finalGrandTotal = Math.round(rawGrandTotal);
  const roundOff = Math.round((finalGrandTotal - rawGrandTotal) * 100) / 100;

  return (
    <div
      id={id}
      className={`thermal-print-wrapper bg-white text-black font-mono text-[11px] leading-tight select-text ${className}`}
      style={{
        color: '#000000',
        backgroundColor: '#FFFFFF',
        boxSizing: 'border-box',
        fontFamily: "'Courier New', Courier, monospace",
      }}
    >
      {/* 1. Header (Centered) */}
      <div className="text-center pb-2 border-b border-dashed border-black">
        <div className="font-black text-xs uppercase tracking-wider text-black">TAX INVOICE</div>
        <div className="font-black text-sm uppercase mt-0.5 tracking-tight text-black">
          {storeName}
        </div>
        {registeredAddress && (
          <div className="text-[10px] leading-tight mt-0.5 text-black">{registeredAddress}</div>
        )}
        {gstin && (
          <div className="text-[10px] font-bold mt-0.5 text-black tracking-wide">
            GSTIN: {gstin}
          </div>
        )}
        {phone && <div className="text-[10px] mt-0.5 text-black">Ph: {phone}</div>}
      </div>

      {/* 2. Invoice Metadata */}
      <div className="text-[10px] space-y-0.5 py-1.5 border-b border-dashed border-black">
        <div className="flex justify-between">
          <span>Invoice #:</span>
          <span className="font-bold">{invoiceNum}</span>
        </div>
        <div className="flex justify-between">
          <span>{hasBuyerGstin ? 'Date:' : 'Date & Time:'}</span>
          <span className="font-semibold">
            {hasBuyerGstin ? formattedDate : `${formattedDate} ${formattedTime}`}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Payment Mode:</span>
          <span className="font-bold">{paymentMode}</span>
        </div>
        <div className="flex justify-between">
          <span>Place of Supply:</span>
          <span className="font-semibold">{placeOfSupply}</span>
        </div>
        {hasCustomer && !customerGstin && (
          <>
            <div className="flex justify-between items-baseline">
              <span>Customer:</span>
              <span className="font-bold text-right truncate max-w-[150px]">
                {customerName}
                {customerPhone ? ` (${customerPhone})` : ''}
              </span>
            </div>
            {customerAddress && (
              <div className="flex justify-between items-baseline">
                <span>Address:</span>
                <span className="text-right truncate max-w-[160px]">{customerAddress}</span>
              </div>
            )}
          </>
        )}
        {!customerGstin && (vehicleNumber || ewayBillNumber) && (
          <>
            {vehicleNumber && (
              <div className="flex justify-between items-baseline">
                <span>Vehicle No.:</span>
                <span className="font-bold text-right">{vehicleNumber}</span>
              </div>
            )}
            {ewayBillNumber && (
              <div className="flex justify-between items-baseline">
                <span>E-Way Bill:</span>
                <span className="font-bold text-right">{ewayBillNumber}</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Buyer Details (B2B Tax Invoice block) */}
      {customerGstin && (
        <div className="text-[10px] space-y-0.5 py-1.5 border-b border-dashed border-black">
          <div className="font-bold text-[9px] uppercase tracking-wider text-black">
            -- BUYER DETAILS (B2B) --
          </div>
          {customerName && (
            <div className="flex justify-between items-baseline">
              <span>Name:</span>
              <span className="font-bold text-right truncate max-w-[170px]">{customerName}</span>
            </div>
          )}
          {customerAddress && (
            <div className="flex justify-between items-baseline">
              <span>Address:</span>
              <span className="text-right truncate max-w-[170px]">{customerAddress}</span>
            </div>
          )}
          <div className="flex justify-between items-baseline">
            <span>Buyer GSTIN:</span>
            <span className="font-bold text-right tracking-wide">{customerGstin}</span>
          </div>
          {customerPhone && (
            <div className="flex justify-between items-baseline">
              <span>Phone:</span>
              <span className="text-right">{customerPhone}</span>
            </div>
          )}
          {vehicleNumber && (
            <div className="flex justify-between items-baseline">
              <span>Vehicle No.:</span>
              <span className="font-bold text-right">{vehicleNumber}</span>
            </div>
          )}
          {ewayBillNumber && (
            <div className="flex justify-between items-baseline">
              <span>E-Way Bill:</span>
              <span className="font-bold text-right">{ewayBillNumber}</span>
            </div>
          )}
        </div>
      )}

      {/* 3. Items Section */}
      <div className="py-1.5 border-b border-dashed border-black space-y-1.5">
        <div className="flex justify-between text-[9px] font-bold uppercase border-b border-black pb-0.5">
          <span>Item Description</span>
          <span>Amount</span>
        </div>
        {normalizedItems.map((item, idx) => (
          <div key={idx} className="text-[10px] leading-tight">
            <div className="font-bold text-black break-words">
              {item.name}
              {item.hsn && item.hsn !== '-' ? (
                <span className="font-normal text-[9px] ml-1">(HSN: {item.hsn})</span>
              ) : null}
            </div>
            <div className="flex justify-between items-baseline text-black mt-0.5">
              <span>
                {item.qty} {item.unit} × ₹{item.displayRate.toFixed(2)} [{item.gstRate}%]
              </span>
              <span className="font-bold text-black shrink-0">
                ₹{item.lineTotal.toFixed(2)}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Totals Summary */}
      <div className="py-1.5 border-b border-dashed border-black text-[10px] space-y-0.5">
        <div className="flex justify-between">
          <span>Total Items:</span>
          <span className="font-bold">{totalItems}</span>
        </div>
        <div className="flex justify-between">
          <span>Total Qty:</span>
          <span className="font-bold">{totalQty}</span>
        </div>
        {discount > 0 && (
          <div className="flex justify-between text-black">
            <span>Flat Discount:</span>
            <span className="font-bold">-₹{discount.toFixed(2)}</span>
          </div>
        )}
        {roundOff !== 0 && (
          <div className="flex justify-between text-black">
            <span>Round Off:</span>
            <span className="font-bold">
              {roundOff > 0 ? `+₹${roundOff.toFixed(2)}` : `-₹${Math.abs(roundOff).toFixed(2)}`}
            </span>
          </div>
        )}
        <div className="pt-1 mt-1 border-t border-black">
          <div className="flex justify-between items-baseline">
            <span className="text-xs font-black">GRAND TOTAL:</span>
            <span className="text-sm font-black">₹{finalGrandTotal.toFixed(2)}</span>
          </div>
          <div className="text-[9px] text-center font-normal italic mt-0.5 text-black">
            {normalized.isTaxInclusive ? '(Inclusive of all taxes)' : '(Tax Exclusive + GST)'}
          </div>
        </div>
      </div>

      {/* 4. Bottom GST Summary Table (Slab-wise Breakdown per GST Rule 46) */}
      <div className="py-1.5 border-b border-dashed border-black text-[9px]">
        <div className="font-bold uppercase text-center mb-1 tracking-wider text-black">
          -- GST TAX SUMMARY --
        </div>
        <table className="w-full text-right border-collapse">
          <thead>
            <tr className="border-b border-black text-[9px] font-bold uppercase text-black">
              <th className="text-left pb-0.5">GST%</th>
              <th className="pb-0.5">Taxable</th>
              {!isInterState ? (
                <>
                  <th className="pb-0.5">CGST</th>
                  <th className="pb-0.5">SGST</th>
                </>
              ) : (
                <th className="pb-0.5">IGST</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-dashed divide-slate-400">
            {gstBreakdown.map((slab) => (
              <tr key={slab.rate} className="text-black">
                <td className="text-left py-0.5 font-medium">{slab.rate}%</td>
                <td className="py-0.5">₹{slab.taxable.toFixed(2)}</td>
                {!isInterState ? (
                  <>
                    <td className="py-0.5">₹{slab.cgst.toFixed(2)}</td>
                    <td className="py-0.5">₹{slab.sgst.toFixed(2)}</td>
                  </>
                ) : (
                  <td className="py-0.5">₹{slab.totalTax.toFixed(2)}</td>
                )}
              </tr>
            ))}
            <tr className="border-t border-black font-bold text-[9px] text-black">
              <td className="text-left pt-1">TOTAL</td>
              <td className="pt-1">₹{totalTaxable.toFixed(2)}</td>
              {!isInterState ? (
                <>
                  <td className="pt-1">₹{totalCgst.toFixed(2)}</td>
                  <td className="pt-1">₹{totalSgst.toFixed(2)}</td>
                </>
              ) : (
                <td className="pt-1">₹{totalTaxAmount.toFixed(2)}</td>
              )}
            </tr>
          </tbody>
        </table>
        <div className="mt-1 pt-0.5 flex justify-between text-[8px] text-black">
          <span>Total Tax: ₹{totalTaxAmount.toFixed(2)}</span>
          <span>Taxable: ₹{totalTaxable.toFixed(2)}</span>
        </div>
      </div>

      {/* Footer */}
      <div className="text-center pt-2 text-[9px] space-y-0.5 text-black">
        <p className="font-medium">Thank you for shopping with us!</p>
        <p className="text-[8px] text-slate-600 font-sans">Powered by nivopos.in</p>
      </div>
    </div>
  );
};

export default ThermalReceipt;
