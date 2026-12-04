import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  FileMinus2,
  Search,
  Loader2,
  CheckCircle2,
  AlertCircle,
  PackageCheck,
  Banknote,
  Smartphone,
  BookOpen,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import { Invoice, SalesCreditNote, SalesCreditNoteItem } from '../types';
import {
  getTodayLocalDate,
  getIndianFinancialYear,
  getNextDocSequence,
  formatDisplayDate,
  adjustProductStockQty,
} from '../utils/gstDocumentHelpers';

export interface CreditNoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeId: string;
  initialInvoice?: Invoice | null;
  onSaved: (creditNote: SalesCreditNote) => void;
}

const CREDIT_NOTE_REASONS = [
  'Sales Return',
  'Damaged / Defective Goods',
  'Post-Sale Discount',
  'Rate / Tax Correction',
] as const;

const SETTLEMENT_MODES = [
  { id: 'Cash', label: 'Cash', icon: Banknote },
  { id: 'UPI', label: 'UPI', icon: Smartphone },
  { id: 'Adjust in Udhar Khata', label: 'Adjust in Udhar Khata', icon: BookOpen },
] as const;

interface EditableReturnRow {
  key: string;
  product_id: string | null;
  product_name: string;
  hsn_code: string;
  unit: string;
  sold_qty: number;
  already_returned_qty: number;
  max_returnable_qty: number;
  return_qty_str: string;
  unit_price: number;
  line_unit_total: number;
  gst_rate: number;
}

export const CreditNoteModal: React.FC<CreditNoteModalProps> = ({
  isOpen,
  onClose,
  storeId,
  initialInvoice = null,
  onSaved,
}) => {
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [invoiceSearchTerm, setInvoiceSearchTerm] = useState('');
  const [invoiceOptions, setInvoiceOptions] = useState<Invoice[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);

  const [creditNoteNumber, setCreditNoteNumber] = useState('');
  const [creditNoteDate, setCreditNoteDate] = useState(getTodayLocalDate());
  const [reason, setReason] = useState<string>('Sales Return');
  const [restockItems, setRestockItems] = useState<boolean>(true);
  const [settlementMode, setSettlementMode] = useState<string>('Cash');
  const [remarks, setRemarks] = useState('');

  const [rows, setRows] = useState<EditableReturnRow[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Initialize next sequence & invoice picker whenever modal opens
  useEffect(() => {
    if (!isOpen || !storeId) return;

    setErrorMsg(null);
    setCreditNoteDate(getTodayLocalDate());
    setReason('Sales Return');
    setRestockItems(true);
    setSettlementMode('Cash');
    setRemarks('');
    setInvoiceSearchTerm('');
    setSelectedInvoice(initialInvoice || null);

    const bootstrap = async () => {
      try {
        const fy = getIndianFinancialYear();
        const { data: existingCns } = await supabase
          .from('sales_credit_notes')
          .select('credit_note_number')
          .eq('store_id', storeId)
          .order('created_at', { ascending: false })
          .limit(50);

        const nextNo = getNextDocSequence(
          (existingCns || []).map((c: any) => c.credit_note_number),
          `CN/${fy}/`
        );
        setCreditNoteNumber(nextNo);
      } catch {
        setCreditNoteNumber(`CN/${getIndianFinancialYear()}/0001`);
      }

      if (!initialInvoice) {
        setLoadingInvoices(true);
        try {
          const { data: invList } = await supabase
            .from('invoices')
            .select('*')
            .eq('store_id', storeId)
            .order('created_at', { ascending: false })
            .limit(40);
          setInvoiceOptions(invList || []);
        } catch {
          setInvoiceOptions([]);
        } finally {
          setLoadingInvoices(false);
        }
      }
    };

    void bootstrap();
  }, [isOpen, storeId, initialInvoice]);

  // Search invoices live when picker is visible
  useEffect(() => {
    if (!isOpen || !storeId || initialInvoice) return;
    const term = invoiceSearchTerm.trim();
    if (!term) return;

    const timer = setTimeout(async () => {
      setLoadingInvoices(true);
      try {
        const safeTerm = term.replace(/,/g, '');
        const { data } = await supabase
          .from('invoices')
          .select('*')
          .eq('store_id', storeId)
          .or(
            `invoice_number.ilike.%${safeTerm}%,customer_name.ilike.%${safeTerm}%,customer_phone.ilike.%${safeTerm}%`
          )
          .order('created_at', { ascending: false })
          .limit(25);
        setInvoiceOptions(data || []);
      } catch {
        // Keep current list on transient error
      } finally {
        setLoadingInvoices(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [invoiceSearchTerm, isOpen, storeId, initialInvoice]);

  // Load invoice items + prior returned quantities from sales_credit_note_items
  useEffect(() => {
    if (!isOpen || !selectedInvoice?.id || !storeId) {
      setRows([]);
      return;
    }

    const loadReturnableItems = async () => {
      setLoadingItems(true);
      setErrorMsg(null);
      try {
        const [itemsRes, prodRes, priorItemsRes, priorCnRes] = await Promise.all([
          supabase
            .from('invoice_items')
            .select('*')
            .eq('invoice_id', selectedInvoice.id)
            .eq('store_id', storeId),
          supabase
            .from('products')
            .select('id, name, hsn_code, unit')
            .eq('store_id', storeId),
          supabase
            .from('sales_credit_note_items')
            .select('product_id, product_name, return_qty')
            .eq('original_invoice_id', selectedInvoice.id)
            .eq('store_id', storeId),
          supabase
            .from('sales_credit_notes')
            .select('items_json')
            .eq('original_invoice_id', selectedInvoice.id)
            .eq('store_id', storeId),
        ]);

        const rawItems: any[] =
          itemsRes.data && itemsRes.data.length > 0
            ? itemsRes.data
            : Array.isArray(selectedInvoice.items_json)
              ? selectedInvoice.items_json
              : [];
        const prodList: any[] = prodRes.data || [];

        // Build Already Returned map cleanly (prefer normalized child table; fallback to items_json)
        const returnedByKey = new Map<string, number>();
        const priorRows =
          !priorItemsRes.error && Array.isArray(priorItemsRes.data) && priorItemsRes.data.length > 0
            ? priorItemsRes.data
            : (priorCnRes.data || []).flatMap((cn: any) =>
                Array.isArray(cn.items_json) ? cn.items_json : []
              );

        for (const pr of priorRows) {
          const key = pr.product_id
            ? `id:${pr.product_id}`
            : `name:${String(pr.product_name || '').trim().toLowerCase()}`;
          returnedByKey.set(
            key,
            (returnedByKey.get(key) || 0) + (Number(pr.return_qty) || 0)
          );
        }

        const builtRows: EditableReturnRow[] = rawItems.map((it, idx) => {
          const name = String(it.product_name || it.name || `Item ${idx + 1}`).trim();
          const productId = it.product_id || null;
          const prodMatch = prodList.find(
            (p) =>
              (productId && p.id === productId) ||
              p.name?.trim().toLowerCase() === name.toLowerCase()
          );
          const hsnCode = String(it.hsn_code || it.hsn || prodMatch?.hsn_code || '').trim();
          const unit = String(it.unit || prodMatch?.unit || 'pcs').trim();
          const soldQty = Number(it.qty ?? it.quantity ?? 1) || 0;
          const keyLookup = productId ? `id:${productId}` : `name:${name.toLowerCase()}`;
          const alreadyReturned = Math.min(soldQty, returnedByKey.get(keyLookup) || 0);
          const maxReturnable = Math.max(0, Math.round((soldQty - alreadyReturned) * 1000) / 1000);
          const unitPrice = Number(it.unit_price ?? it.price ?? 0) || 0;
          const rawLineTotal = Number(it.line_total ?? soldQty * unitPrice) || 0;
          const lineUnitTotal = soldQty > 0 ? rawLineTotal / soldQty : unitPrice;
          const gstRate = Number(it.gst_rate ?? 0) || 0;

          return {
            key: it.id || `${idx}-${name}`,
            product_id: productId,
            product_name: name,
            hsn_code: hsnCode,
            unit,
            sold_qty: soldQty,
            already_returned_qty: alreadyReturned,
            max_returnable_qty: maxReturnable,
            return_qty_str: '0',
            unit_price: unitPrice,
            line_unit_total: lineUnitTotal,
            gst_rate: gstRate,
          };
        });

        setRows(builtRows);
      } catch (err: any) {
        setErrorMsg(err?.message || 'Failed to load invoice items.');
        setRows([]);
      } finally {
        setLoadingItems(false);
      }
    };

    void loadReturnableItems();
  }, [isOpen, selectedInvoice, storeId]);

  const handleReasonChange = (nextReason: string) => {
    setReason(nextReason);
    if (nextReason === 'Sales Return') {
      setRestockItems(true);
    } else if (
      nextReason === 'Damaged / Defective Goods' ||
      nextReason === 'Post-Sale Discount'
    ) {
      setRestockItems(false);
    }
  };

  const handleReturnQtyChange = (rowKey: string, rawVal: string) => {
    let cleaned = rawVal.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) cleaned = parts[0] + '.' + parts.slice(1).join('');

    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== rowKey) return row;
        const parsed = parseFloat(cleaned);
        if (!isNaN(parsed) && parsed > row.max_returnable_qty) {
          cleaned = String(row.max_returnable_qty);
        }
        return { ...row, return_qty_str: cleaned };
      })
    );
  };

  const computedSummary = useMemo(() => {
    const returnItems: SalesCreditNoteItem[] = [];
    let subtotal = 0;
    let totalGst = 0;
    let grandTotal = 0;

    for (const r of rows) {
      const qty = Math.min(r.max_returnable_qty, Math.max(0, parseFloat(r.return_qty_str) || 0));
      if (qty <= 0) continue;

      const lineTotal = Math.round(qty * r.line_unit_total * 100) / 100;
      const taxable =
        r.gst_rate > 0
          ? Math.round((lineTotal / (1 + r.gst_rate / 100)) * 100) / 100
          : lineTotal;
      const gstAmt = Math.round((lineTotal - taxable) * 100) / 100;

      subtotal += taxable;
      totalGst += gstAmt;
      grandTotal += lineTotal;

      returnItems.push({
        store_id: storeId,
        original_invoice_id: selectedInvoice?.id || null,
        product_id: r.product_id,
        product_name: r.product_name,
        hsn_code: r.hsn_code || null,
        unit: r.unit,
        sold_qty: r.sold_qty,
        already_returned_qty: r.already_returned_qty,
        return_qty: qty,
        unit_price: r.unit_price,
        gst_rate: r.gst_rate,
        taxable_amount: taxable,
        gst_amount: gstAmt,
        line_total: lineTotal,
      });
    }

    return {
      returnItems,
      subtotal: Math.round(subtotal * 100) / 100,
      totalGst: Math.round(totalGst * 100) / 100,
      grandTotal: Math.round(grandTotal * 100) / 100,
    };
  }, [rows, storeId, selectedInvoice]);

  const handleSave = async () => {
    if (!storeId) return;
    if (!selectedInvoice) {
      setErrorMsg('Select an original sales invoice first.');
      return;
    }
    if (!creditNoteNumber.trim()) {
      setErrorMsg('Credit Note # is required.');
      return;
    }
    if (computedSummary.returnItems.length === 0) {
      setErrorMsg('Enter a Return Qty greater than 0 on at least one item.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    try {
      const origDate =
        selectedInvoice.bill_date ||
        selectedInvoice.invoice_date ||
        selectedInvoice.created_at?.slice(0, 10) ||
        creditNoteDate;

      const cnPayload: any = {
        store_id: storeId,
        credit_note_number: creditNoteNumber.trim(),
        credit_note_date: creditNoteDate,
        original_invoice_id: selectedInvoice.id,
        original_invoice_number: selectedInvoice.invoice_number,
        original_invoice_date: origDate,
        customer_name: selectedInvoice.customer_name || 'Counter Customer',
        customer_phone: selectedInvoice.customer_phone || null,
        customer_gstin:
          selectedInvoice.customer_gstin ||
          selectedInvoice.buyer_gstin ||
          selectedInvoice.gstin ||
          null,
        customer_address:
          selectedInvoice.customer_address ||
          selectedInvoice.buyer_address ||
          selectedInvoice.address ||
          null,
        reason,
        restock_items: restockItems,
        settlement_mode: settlementMode,
        subtotal: computedSummary.subtotal,
        total_gst: computedSummary.totalGst,
        grand_total: computedSummary.grandTotal,
        remarks: remarks.trim() || null,
        items_json: computedSummary.returnItems,
      };

      const { data: savedCn, error: cnErr } = await supabase
        .from('sales_credit_notes')
        .insert(cnPayload)
        .select('*')
        .single();

      if (cnErr) throw cnErr;

      // Insert normalized rows into sales_credit_note_items (scoped by store_id)
      const childPayload = computedSummary.returnItems.map((it) => ({
        credit_note_id: savedCn.id,
        store_id: storeId,
        original_invoice_id: selectedInvoice.id,
        product_id: it.product_id || null,
        product_name: it.product_name,
        hsn_code: it.hsn_code || null,
        unit: it.unit || 'pcs',
        sold_qty: it.sold_qty || 0,
        return_qty: it.return_qty,
        unit_price: it.unit_price,
        gst_rate: it.gst_rate,
        taxable_amount: it.taxable_amount,
        gst_amount: it.gst_amount,
        line_total: it.line_total,
      }));

      const { error: itemsErr } = await supabase
        .from('sales_credit_note_items')
        .insert(childPayload);

      if (itemsErr) {
        console.warn('[CreditNoteModal] sales_credit_note_items note:', itemsErr.message);
      }

      // Increment stock atomically when Restock Returned Items is enabled
      if (restockItems) {
        for (const it of computedSummary.returnItems) {
          if (it.product_id && it.return_qty > 0) {
            await adjustProductStockQty(storeId, it.product_id, it.return_qty);
          }
        }
      }

      onSaved(savedCn);
      onClose();
    } catch (err: any) {
      console.error('[CreditNoteModal] Save error:', err);
      setErrorMsg(err?.message || 'Failed to save GST Credit Note.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] bg-slate-800/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-4xl max-h-[90dvh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Pinned Header */}
        <div className="shrink-0 px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-white gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shrink-0">
              <FileMinus2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#0F172A] truncate">
                Issue GST Sales Credit Note
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Sales Return • Tax Reversal • Optional Inventory Restock
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Credit Note Modal"
            className="w-9 h-9 rounded-xl text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Invoice Search Picker when opened without pre-selected invoice */}
          {!initialInvoice && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold uppercase text-slate-700">
                  1. Select Original Invoice *
                </label>
                {selectedInvoice && (
                  <button
                    type="button"
                    onClick={() => setSelectedInvoice(null)}
                    className="text-[11px] font-bold text-[#4338CA] hover:underline"
                  >
                    Change Invoice
                  </button>
                )}
              </div>

              {!selectedInvoice ? (
                <>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={invoiceSearchTerm}
                      onChange={(e) => setInvoiceSearchTerm(e.target.value)}
                      placeholder="Search invoice by Bill #, customer name, or mobile..."
                      className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>

                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                    {loadingInvoices ? (
                      <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4338CA]" />
                        <span>Searching invoices...</span>
                      </div>
                    ) : invoiceOptions.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No matching invoices found for this store.
                      </div>
                    ) : (
                      invoiceOptions.map((inv) => (
                        <button
                          key={inv.id}
                          type="button"
                          onClick={() => setSelectedInvoice(inv)}
                          className="w-full px-3 py-2 text-left hover:bg-indigo-50/60 flex items-center justify-between gap-3 text-xs transition-colors"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-[#4338CA]">
                              {inv.invoice_number}
                            </span>
                            <span className="mx-2 text-slate-300">•</span>
                            <span className="font-semibold text-[#0F172A]">
                              {inv.customer_name || 'Counter Customer'}
                            </span>
                          </div>
                          <div className="text-right shrink-0 font-mono">
                            <span className="font-bold text-[#0F172A]">
                              ₹{Number(inv.grand_total || 0).toLocaleString('en-IN')}
                            </span>
                            <span className="ml-2 text-[10px] text-slate-500">
                              {formatDisplayDate(inv.bill_date || inv.invoice_date || inv.created_at)}
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="p-2.5 rounded-xl bg-white border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-mono font-bold text-[#4338CA]">
                      {selectedInvoice.invoice_number}
                    </span>
                    <span className="mx-2 text-slate-300">•</span>
                    <span className="font-semibold text-[#0F172A]">
                      {selectedInvoice.customer_name || 'Counter Customer'}
                    </span>
                  </div>
                  <span className="font-mono text-slate-600">
                    Date: {formatDisplayDate(selectedInvoice.bill_date || selectedInvoice.invoice_date || selectedInvoice.created_at)} • ₹{Number(selectedInvoice.grand_total || 0).toLocaleString('en-IN')}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Metadata Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Credit Note # *
              </label>
              <input
                type="text"
                value={creditNoteNumber}
                onChange={(e) => setCreditNoteNumber(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Credit Note Date *
              </label>
              <input
                type="date"
                value={creditNoteDate}
                onChange={(e) => setCreditNoteDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Original Invoice # & Date
              </label>
              <div className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-700 truncate">
                {selectedInvoice
                  ? `${selectedInvoice.invoice_number} (${formatDisplayDate(
                      selectedInvoice.bill_date ||
                        selectedInvoice.invoice_date ||
                        selectedInvoice.created_at
                    )})`
                  : 'Select an invoice'}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Reason *
              </label>
              <select
                value={reason}
                onChange={(e) => handleReasonChange(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              >
                {CREDIT_NOTE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Item Return Table */}
          {selectedInvoice && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0F172A]">
                  Invoice Items — Enter Return Quantity
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setRows((prev) =>
                      prev.map((r) => ({
                        ...r,
                        return_qty_str: String(r.max_returnable_qty),
                      }))
                    )
                  }
                  className="text-[11px] font-bold text-[#4338CA] hover:underline"
                >
                  Return All Remaining
                </button>
              </div>

              {loadingItems ? (
                <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
                  <span>Loading invoice items & prior returns...</span>
                </div>
              ) : rows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No line items found on this invoice.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[10px] uppercase font-semibold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Item & HSN</th>
                        <th className="px-3 py-2 text-center">Sold Qty</th>
                        <th className="px-3 py-2 text-center">Already Returned</th>
                        <th className="px-3 py-2 text-center">Return Qty</th>
                        <th className="px-3 py-2 text-right">Rate (₹)</th>
                        <th className="px-3 py-2 text-center">GST %</th>
                        <th className="px-3 py-2 text-right">Credit Total (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((row) => {
                        const qty = Math.min(
                          row.max_returnable_qty,
                          Math.max(0, parseFloat(row.return_qty_str) || 0)
                        );
                        const lineAmt = Math.round(qty * row.line_unit_total * 100) / 100;
                        return (
                          <tr key={row.key} className={qty > 0 ? 'bg-indigo-50/30' : ''}>
                            <td className="px-3 py-2.5">
                              <p className="font-semibold text-[#0F172A]">{row.product_name}</p>
                              <p className="text-[10px] text-slate-500 font-mono">
                                {row.hsn_code ? `HSN: ${row.hsn_code}` : 'No HSN'} • {row.unit}
                              </p>
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono font-semibold text-slate-700">
                              {row.sold_qty}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono text-amber-700 font-semibold">
                              {row.already_returned_qty}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.return_qty_str}
                                onChange={(e) => handleReturnQtyChange(row.key, e.target.value)}
                                disabled={row.max_returnable_qty <= 0}
                                placeholder="0"
                                className="w-20 text-center bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-mono font-bold text-[#0F172A] focus:outline-none focus:border-[#4338CA] disabled:bg-slate-100 disabled:text-slate-400"
                              />
                              <span className="block text-[9px] text-slate-400 font-mono mt-0.5">
                                max {row.max_returnable_qty}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                              ₹{row.line_unit_total.toFixed(2)}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono text-slate-600">
                              {row.gst_rate}%
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-[#4338CA]">
                              ₹{lineAmt.toFixed(2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Restock Toggle & Settlement Mode */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={restockItems}
                onChange={(e) => setRestockItems(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
              />
              <div>
                <div className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                  <PackageCheck className="w-4 h-4 text-[#0D9488]" />
                  <span>Restock Returned Items to Inventory</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Atomically adds returned quantities back to product stock (auto-off for damaged goods or discounts).
                </p>
              </div>
            </label>

            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
              <span className="block text-[10px] font-bold uppercase text-slate-600 tracking-wider">
                Refund / Settlement Mode
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {SETTLEMENT_MODES.map((m) => {
                  const Icon = m.icon;
                  const active = settlementMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSettlementMode(m.id)}
                      className={`px-2 py-2 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 text-center transition-all ${
                        active
                          ? 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="leading-tight">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Optional Remarks + Live Totals */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Remarks (Optional)
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Notes for internal audit or customer..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>

            <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-100 flex items-center justify-between text-xs">
              <div className="space-y-0.5">
                <div className="text-slate-600">
                  Taxable: <span className="font-mono font-bold text-[#0F172A]">₹{computedSummary.subtotal.toFixed(2)}</span>
                </div>
                <div className="text-[#0D9488] font-semibold">
                  GST Reversed: <span className="font-mono">₹{computedSummary.totalGst.toFixed(2)}</span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase text-indigo-800">Credit Note Total</div>
                <div className="text-xl font-black font-mono text-[#0F172A]">
                  ₹{computedSummary.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Pinned Footer */}
        <div className="shrink-0 px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || computedSummary.returnItems.length === 0}
            className="px-5 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50 transition-colors"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Issuing Credit Note...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Issue GST Credit Note</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
