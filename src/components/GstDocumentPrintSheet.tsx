import React from 'react';
import { StoreProfile } from '../types';
import {
  getPlaceOfSupply,
  numberToWordsIndian,
  formatDisplayDate,
} from '../utils/gstDocumentHelpers';

export interface GstDocPrintItem {
  name: string;
  hsn_code?: string | null;
  unit?: string;
  qty: number;
  unit_price: number;
  gst_rate: number;
  taxable_amount: number;
  gst_amount: number;
  line_total: number;
}

export interface GstDocumentPrintSheetProps {
  docType: 'credit-note' | 'delivery-challan';
  format: 'a4' | 'thermal';
  storeProfile: StoreProfile | null;
  docNumber: string;
  docDate: string;
  customerName: string;
  customerPhone?: string | null;
  customerGstin?: string | null;
  customerAddress?: string | null;
  items: GstDocPrintItem[];
  subtotal: number;
  totalGst: number;
  grandTotal: number;
  // Credit Note specifics
  originalInvoiceNumber?: string | null;
  originalInvoiceDate?: string | null;
  reason?: string | null;
  settlementMode?: string | null;
  restockItems?: boolean;
  // Delivery Challan specifics
  purpose?: string | null;
  vehicleNumber?: string | null;
  ewayBillNumber?: string | null;
  transporterName?: string | null;
  challanStatus?: string | null;
  convertedInvoiceNumber?: string | null;
}

export const GstDocumentPrintSheet: React.FC<GstDocumentPrintSheetProps> = ({
  docType,
  format,
  storeProfile,
  docNumber,
  docDate,
  customerName,
  customerPhone,
  customerGstin,
  customerAddress,
  items,
  subtotal,
  totalGst,
  grandTotal,
  originalInvoiceNumber,
  originalInvoiceDate,
  reason,
  settlementMode,
  restockItems,
  purpose,
  vehicleNumber,
  ewayBillNumber,
  transporterName,
  challanStatus,
  convertedInvoiceNumber,
}) => {
  const storeName =
    storeProfile?.business_name?.trim() ||
    storeProfile?.store_name?.trim() ||
    storeProfile?.full_name?.trim() ||
    'NIVO RETAIL STORE';
  const registeredAddress = [storeProfile?.store_address?.trim(), storeProfile?.city?.trim()]
    .filter(Boolean)
    .join(', ');
  const storeGstin = storeProfile?.gstin?.trim() || '';
  const storePhone = storeProfile?.phone?.trim() || '';

  const buyerGstin = (customerGstin || '').trim().toUpperCase();
  const storePlaceOfSupply = getPlaceOfSupply(storeGstin, storeProfile?.city);
  const buyerPlaceOfSupply = buyerGstin ? getPlaceOfSupply(buyerGstin) : storePlaceOfSupply;
  const isInterState =
    Boolean(buyerGstin) &&
    storeGstin.length >= 2 &&
    buyerGstin.length >= 2 &&
    storeGstin.slice(0, 2) !== buyerGstin.slice(0, 2);

  const formattedDocDate = formatDisplayDate(docDate);
  const formattedOrigDate = originalInvoiceDate ? formatDisplayDate(originalInvoiceDate) : '';
  const titleBadge = docType === 'credit-note' ? 'GST CREDIT NOTE' : 'DELIVERY CHALLAN';

  // Slab-wise GST breakdown
  const slabMap = new Map<number, { rate: number; taxable: number; taxAmount: number }>();
  for (const item of items) {
    const rate = Number(item.gst_rate) || 0;
    const existing = slabMap.get(rate) || { rate, taxable: 0, taxAmount: 0 };
    existing.taxable += Number(item.taxable_amount) || 0;
    existing.taxAmount += Number(item.gst_amount) || 0;
    slabMap.set(rate, existing);
  }
  const sortedSlabs = Array.from(slabMap.values()).sort((a, b) => a.rate - b.rate);
  const totalQty = items.reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
  const amountInWords = numberToWordsIndian(Math.round(grandTotal));

  if (format === 'thermal') {
    return (
      <div
        className="thermal-print-wrapper bg-white text-black font-mono text-[11px] leading-tight p-2 max-w-[58mm] mx-auto"
        style={{ color: '#000000', backgroundColor: '#FFFFFF' }}
      >
        <div className="text-center border-b border-dashed border-black pb-1.5 mb-1.5">
          <div className="font-bold text-xs uppercase">{storeName}</div>
          {registeredAddress && <div className="text-[10px]">{registeredAddress}</div>}
          {storeGstin && <div className="text-[10px] font-bold">GSTIN: {storeGstin}</div>}
          {storePhone && <div className="text-[10px]">Ph: {storePhone}</div>}
          <div className="mt-1 font-bold text-xs border border-black inline-block px-2 py-0.5 uppercase">
            {titleBadge}
          </div>
        </div>

        <div className="text-[10px] space-y-0.5 border-b border-dashed border-black pb-1.5 mb-1.5">
          <div className="flex justify-between">
            <span>{docType === 'credit-note' ? 'CN #:' : 'Challan #:'}</span>
            <span className="font-bold">{docNumber}</span>
          </div>
          <div className="flex justify-between">
            <span>Date:</span>
            <span className="font-bold">{formattedDocDate}</span>
          </div>
          <div>Party: {customerName || 'Customer'}</div>
          {buyerGstin && <div>GSTIN: {buyerGstin}</div>}
          {docType === 'credit-note' && originalInvoiceNumber && (
            <div>Orig Inv: {originalInvoiceNumber}</div>
          )}
          {docType === 'credit-note' && reason && <div>Reason: {reason}</div>}
          {docType === 'delivery-challan' && purpose && <div>Purpose: {purpose}</div>}
          {vehicleNumber && <div>Vehicle: {vehicleNumber}</div>}
          {ewayBillNumber && <div>E-Way: {ewayBillNumber}</div>}
        </div>

        <table className="w-full text-[10px] border-b border-dashed border-black mb-1.5">
          <thead>
            <tr className="border-b border-black text-left">
              <th className="py-0.5">Item</th>
              <th className="py-0.5 text-center">Qty</th>
              <th className="py-0.5 text-right">Amt</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => (
              <tr key={idx}>
                <td className="py-0.5 pr-1">
                  <div className="font-bold">{it.name}</div>
                  <div className="text-[9px]">
                    {it.hsn_code ? `HSN:${it.hsn_code} ` : ''}@{it.unit_price.toFixed(2)} ({it.gst_rate}%)
                  </div>
                </td>
                <td className="py-0.5 text-center align-top">{it.qty}</td>
                <td className="py-0.5 text-right align-top font-bold">{it.line_total.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="text-[10px] space-y-0.5 border-b border-dashed border-black pb-1.5 mb-1.5">
          <div className="flex justify-between">
            <span>Taxable:</span>
            <span>₹{subtotal.toFixed(2)}</span>
          </div>
          <div className="flex justify-between">
            <span>{isInterState ? 'IGST:' : 'CGST+SGST:'}</span>
            <span>₹{totalGst.toFixed(2)}</span>
          </div>
          <div className="flex justify-between font-bold text-xs pt-0.5 border-t border-black">
            <span>{docType === 'credit-note' ? 'CREDITED:' : 'TOTAL:'}</span>
            <span>₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        </div>

        <div className="text-center text-[10px]">
          {docType === 'credit-note' && settlementMode && (
            <div className="font-bold">Settlement: {settlementMode}</div>
          )}
          <div>Authorised Signatory</div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="a4-print-wrapper bg-white text-black leading-snug font-sans select-text border border-slate-300 p-5 max-w-[210mm] mx-auto shadow-sm"
      style={{
        color: '#000000',
        backgroundColor: '#FFFFFF',
        fontSize: '11px',
        boxSizing: 'border-box',
        fontFamily: "'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      }}
    >
      {/* 1. Store Branding & Document Title Header */}
      <div className="border-b-2 border-[#0F172A] pb-3 flex justify-between items-start gap-4">
        <div>
          <span className="inline-block px-2 py-0.5 text-[10px] font-bold tracking-widest bg-[#0F172A] text-white uppercase rounded-xs mb-1">
            {titleBadge}
          </span>
          <h1 className="text-xl font-black uppercase text-[#0F172A] tracking-tight leading-none">
            {storeName}
          </h1>
          {registeredAddress && (
            <p className="text-[11px] text-slate-700 mt-1 max-w-md">{registeredAddress}</p>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] font-semibold text-slate-800 mt-1">
            {storeGstin && (
              <span>
                GSTIN: <strong>{storeGstin}</strong>
              </span>
            )}
            {storePhone && <span>Phone: {storePhone}</span>}
          </div>
        </div>

        {/* Document Metadata Pill */}
        <div className="text-right shrink-0">
          <div className="border border-slate-300 rounded-lg p-2.5 bg-slate-50 min-w-[225px] text-[11px] space-y-1">
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-slate-600 font-semibold uppercase text-[10px]">
                {docType === 'credit-note' ? 'Credit Note #:' : 'Challan #:'}
              </span>
              <span className="font-mono font-black text-[#0F172A] text-xs">{docNumber}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-slate-600 font-semibold uppercase text-[10px]">Date:</span>
              <span className="font-mono font-bold text-[#0F172A]">{formattedDocDate}</span>
            </div>
            {docType === 'credit-note' ? (
              <>
                {originalInvoiceNumber && (
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="text-slate-600 font-semibold uppercase text-[10px]">
                      Orig. Invoice #:
                    </span>
                    <span className="font-mono font-bold text-[#0F172A]">{originalInvoiceNumber}</span>
                  </div>
                )}
                {formattedOrigDate && (
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="text-slate-600 font-semibold uppercase text-[10px]">
                      Orig. Date:
                    </span>
                    <span className="font-mono text-slate-800">{formattedOrigDate}</span>
                  </div>
                )}
              </>
            ) : (
              <>
                {purpose && (
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="text-slate-600 font-semibold uppercase text-[10px]">
                      Purpose:
                    </span>
                    <span className="font-bold text-slate-800">{purpose}</span>
                  </div>
                )}
                {challanStatus && (
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="text-slate-600 font-semibold uppercase text-[10px]">Status:</span>
                    <span className="font-bold text-slate-800">
                      {convertedInvoiceNumber ? `Converted (${convertedInvoiceNumber})` : challanStatus}
                    </span>
                  </div>
                )}
              </>
            )}
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-slate-600 font-semibold uppercase text-[10px]">
                Place of Supply:
              </span>
              <span className="font-mono text-slate-800 font-bold">{buyerPlaceOfSupply}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Party & Dispatch Details */}
      <div className="my-3 border border-slate-300 rounded-lg overflow-hidden grid grid-cols-2 text-[11px]">
        <div className="p-2.5 bg-slate-50/70 border-r border-slate-300 space-y-1">
          <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            {docType === 'delivery-challan' ? 'Consignee / Shipping To' : 'Party / Customer Details'}
          </span>
          <div className="font-bold text-xs text-[#0F172A]">{customerName || 'Customer'}</div>
          {customerAddress && <div className="text-slate-700 leading-snug">{customerAddress}</div>}
          {customerPhone && <div className="text-slate-700">Phone: {customerPhone}</div>}
          <div className="flex items-baseline gap-2">
            <span className="text-slate-600">Buyer GSTIN:</span>
            <span className="font-mono font-bold text-[#0F172A]">
              {buyerGstin || 'URP (Unregistered Person)'}
            </span>
          </div>
        </div>

        <div className="p-2.5 bg-slate-50/70 space-y-1">
          <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            {docType === 'delivery-challan'
              ? 'Transport / Dispatch Details'
              : 'Credit Note Settlement Details'}
          </span>
          {docType === 'delivery-challan' ? (
            <>
              <div>
                <span className="text-slate-600">Vehicle No.: </span>
                <strong className="font-mono text-[#0F172A]">{vehicleNumber || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-600">E-Way Bill No.: </span>
                <strong className="font-mono text-[#0F172A]">{ewayBillNumber || '—'}</strong>
              </div>
              {transporterName && (
                <div>
                  <span className="text-slate-600">Transporter: </span>
                  <strong className="text-[#0F172A]">{transporterName}</strong>
                </div>
              )}
              <div>
                <span className="text-slate-600">State Code: </span>
                <span className="font-mono text-[#0F172A]">{buyerPlaceOfSupply}</span>
              </div>
            </>
          ) : (
            <>
              <div>
                <span className="text-slate-600">Reason: </span>
                <strong className="text-[#0F172A]">{reason || 'Sales Return'}</strong>
              </div>
              <div>
                <span className="text-slate-600">Settlement Mode: </span>
                <strong className="text-[#0F172A]">{settlementMode || 'Cash'}</strong>
              </div>
              <div>
                <span className="text-slate-600">Inventory Restock: </span>
                <strong className="text-[#0F172A]">{restockItems ? 'Yes (Restocked)' : 'No'}</strong>
              </div>
              <div>
                <span className="text-slate-600">State Code: </span>
                <span className="font-mono text-[#0F172A]">{buyerPlaceOfSupply}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 3. Itemized Table with HSN/SAC */}
      <div className="border border-slate-300 rounded-lg overflow-hidden my-2.5">
        <table className="w-full text-[11px] border-collapse text-left">
          <thead className="bg-slate-100 text-[10px] uppercase font-bold text-slate-800 border-b border-slate-300">
            <tr>
              <th className="py-1 px-1.5 text-center w-8 border-r border-slate-200">#</th>
              <th className="py-1 px-1.5 border-r border-slate-200">Item Description</th>
              <th className="py-1 px-1.5 text-center border-r border-slate-200 w-16">HSN/SAC</th>
              <th className="py-1 px-1.5 text-center border-r border-slate-200 w-12">Qty</th>
              <th className="py-1 px-1.5 text-right border-r border-slate-200 w-16">Rate (₹)</th>
              <th className="py-1 px-1.5 text-right border-r border-slate-200 w-20">Taxable (₹)</th>
              <th className="py-1 px-1.5 text-center border-r border-slate-200 w-12">GST %</th>
              <th className="py-1 px-1.5 text-right border-r border-slate-200 w-16">GST (₹)</th>
              <th className="py-1 px-1.5 text-right w-20">Total (₹)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {items.map((it, idx) => (
              <tr key={idx}>
                <td className="py-1 px-1.5 text-center font-mono text-slate-500 border-r border-slate-200">
                  {idx + 1}
                </td>
                <td className="py-1 px-1.5 font-bold text-[#0F172A] border-r border-slate-200">
                  {it.name}
                </td>
                <td className="py-1 px-1.5 text-center font-mono text-slate-600 border-r border-slate-200">
                  {it.hsn_code || '-'}
                </td>
                <td className="py-1 px-1.5 text-center font-mono font-bold text-[#0F172A] border-r border-slate-200">
                  {it.qty}
                </td>
                <td className="py-1 px-1.5 text-right font-mono text-slate-800 border-r border-slate-200">
                  {Number(it.unit_price || 0).toFixed(2)}
                </td>
                <td className="py-1 px-1.5 text-right font-mono text-slate-800 border-r border-slate-200">
                  {Number(it.taxable_amount || 0).toFixed(2)}
                </td>
                <td className="py-1 px-1.5 text-center font-mono text-slate-700 border-r border-slate-200">
                  {Number(it.gst_rate || 0)}%
                </td>
                <td className="py-1 px-1.5 text-right font-mono text-slate-700 border-r border-slate-200">
                  {Number(it.gst_amount || 0).toFixed(2)}
                </td>
                <td className="py-1 px-1.5 text-right font-mono font-bold text-[#0F172A]">
                  {Number(it.line_total || 0).toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 4. Slab-wise GST Summary & Totals */}
      <div className="a4-summary-block grid grid-cols-12 gap-3 mt-2.5 items-stretch">
        <div className="col-span-7 border border-slate-300 rounded-lg overflow-hidden bg-slate-50/40">
          <div className="bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase text-slate-700 border-b border-slate-300">
            GST Tax Summary (Slab-Wise)
          </div>
          <table className="w-full text-[10px] text-right border-collapse">
            <thead className="border-b border-slate-200 text-slate-600 font-semibold bg-slate-50">
              <tr>
                <th className="py-1 px-2 text-left">GST %</th>
                <th className="py-1 px-2">Taxable (₹)</th>
                {isInterState ? (
                  <th className="py-1 px-2">IGST (₹)</th>
                ) : (
                  <>
                    <th className="py-1 px-2">CGST (₹)</th>
                    <th className="py-1 px-2">SGST (₹)</th>
                  </>
                )}
                <th className="py-1 px-2">Total Tax (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono">
              {sortedSlabs.map((slab) => {
                const halfTax = Math.round((slab.taxAmount / 2) * 100) / 100;
                return (
                  <tr key={slab.rate}>
                    <td className="py-1 px-2 text-left font-bold text-slate-800">{slab.rate}%</td>
                    <td className="py-1 px-2">{slab.taxable.toFixed(2)}</td>
                    {isInterState ? (
                      <td className="py-1 px-2">{slab.taxAmount.toFixed(2)}</td>
                    ) : (
                      <>
                        <td className="py-1 px-2">{halfTax.toFixed(2)}</td>
                        <td className="py-1 px-2">{(slab.taxAmount - halfTax).toFixed(2)}</td>
                      </>
                    )}
                    <td className="py-1 px-2 font-bold text-[#0F172A]">
                      {slab.taxAmount.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="col-span-5 border border-slate-300 rounded-lg p-2.5 bg-slate-50/70 flex flex-col justify-between text-[11px]">
          <div className="space-y-1">
            <div className="flex justify-between text-slate-700">
              <span>Total Qty ({items.length} items):</span>
              <span className="font-mono font-bold text-[#0F172A]">{totalQty}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>Taxable Value:</span>
              <span className="font-mono">₹{subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>{isInterState ? 'Total IGST:' : 'Total GST (CGST+SGST):'}</span>
              <span className="font-mono font-semibold text-[#0F172A]">₹{totalGst.toFixed(2)}</span>
            </div>
          </div>

          <div className="border-t-2 border-[#0F172A] pt-1.5 mt-2 flex justify-between items-baseline">
            <span className="text-xs font-black uppercase text-[#0F172A]">
              {docType === 'credit-note' ? 'Total Credited' : 'Challan Value'}
            </span>
            <span className="text-base font-black font-mono text-[#0F172A]">
              ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>
      </div>

      {/* 5. Amount in Words & Authorised Signatory */}
      <div className="a4-footer-block mt-3 pt-2.5 border-t border-slate-300 flex justify-between items-end gap-4">
        <div className="space-y-1 flex-1">
          <div className="text-[10px] uppercase font-bold text-slate-500">Amount in Words:</div>
          <div className="font-bold text-xs text-[#0F172A] italic">{amountInWords}</div>
        </div>

        <div className="text-right shrink-0 min-w-[180px]">
          <div className="text-[10px] font-bold text-slate-700">For {storeName}</div>
          <div className="h-8" />
          <div className="border-t border-slate-400 pt-1 text-[10px] font-bold text-[#0F172A]">
            Authorised Signatory
          </div>
        </div>
      </div>
    </div>
  );
};
