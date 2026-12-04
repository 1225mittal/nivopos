import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  FileMinus2,
  Plus,
  Search,
  Printer,
  Loader2,
  IndianRupee,
  RotateCcw,
  PackageCheck,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import { SalesCreditNote, SalesCreditNoteItem, StoreProfile } from '../types';
import { CreditNoteModal } from '../components/CreditNoteModal';
import { GstDocumentPrintSheet } from '../components/GstDocumentPrintSheet';
import { formatDisplayDate } from '../utils/gstDocumentHelpers';

export interface CreditNotesProps {
  currentUser: any;
  userProfile: StoreProfile | null;
}

export const CreditNotes: React.FC<CreditNotesProps> = ({ currentUser, userProfile }) => {
  const [creditNotes, setCreditNotes] = useState<SalesCreditNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Print portal state
  const [printTarget, setPrintTarget] = useState<{
    note: SalesCreditNote;
    items: SalesCreditNoteItem[];
    format: 'a4' | 'thermal';
  } | null>(null);

  const fetchCreditNotes = useCallback(async () => {
    if (!currentUser?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('sales_credit_notes')
        .select('*')
        .eq('store_id', currentUser.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setCreditNotes(data || []);
    } catch (err: any) {
      console.error('[CreditNotes] Fetch error:', err);
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to load GST Credit Notes.',
      });
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    void fetchCreditNotes();
  }, [fetchCreditNotes]);

  const handleTriggerPrint = async (note: SalesCreditNote, format: 'a4' | 'thermal') => {
    let items: SalesCreditNoteItem[] = Array.isArray(note.items_json) ? note.items_json : [];

    if (items.length === 0 && currentUser?.id) {
      try {
        const { data } = await supabase
          .from('sales_credit_note_items')
          .select('*')
          .eq('credit_note_id', note.id)
          .eq('store_id', currentUser.id);
        if (data && data.length > 0) items = data;
      } catch {
        // Fallback to items_json
      }
    }

    setPrintTarget({ note, items, format });
    setTimeout(() => {
      window.print();
    }, 120);
  };

  useEffect(() => {
    const clearPrint = () => setPrintTarget(null);
    window.addEventListener('afterprint', clearPrint);
    return () => window.removeEventListener('afterprint', clearPrint);
  }, []);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return creditNotes;
    return creditNotes.filter(
      (cn) =>
        cn.credit_note_number?.toLowerCase().includes(q) ||
        cn.original_invoice_number?.toLowerCase().includes(q) ||
        cn.customer_name?.toLowerCase().includes(q) ||
        cn.reason?.toLowerCase().includes(q)
    );
  }, [creditNotes, searchQuery]);

  const totalCreditedValue = useMemo(
    () => creditNotes.reduce((acc, cn) => acc + (Number(cn.grand_total) || 0), 0),
    [creditNotes]
  );

  const totalGstReversed = useMemo(
    () => creditNotes.reduce((acc, cn) => acc + (Number(cn.total_gst) || 0), 0),
    [creditNotes]
  );

  return (
    <div className="w-full max-w-full overflow-x-hidden space-y-5">
      {/* Page Header */}
      <div className="w-full p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight">
              GST Sales Credit Notes
            </h2>
            <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4338CA] border border-indigo-200">
              {creditNotes.length} Issued
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Track customer sales returns, GST reversals, and automatic inventory restocking
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-sm transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>+ New Credit Note</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="font-medium">{feedback.message}</span>
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-semibold text-slate-500">
              Total Credit Notes
            </span>
            <div className="p-2 rounded-xl bg-indigo-50 text-[#4338CA]">
              <FileMinus2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] font-mono mt-2">
            {creditNotes.length}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Sales returns & adjustments</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-semibold text-slate-500">
              Total Credited Value
            </span>
            <div className="p-2 rounded-xl bg-indigo-50 text-[#4338CA]">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] font-mono mt-2">
            ₹{Math.round(totalCreditedValue).toLocaleString('en-IN')}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Gross refunded / adjusted</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-semibold text-slate-500">GST Reversed</span>
            <div className="p-2 rounded-xl bg-teal-50 text-[#0D9488]">
              <RotateCcw className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0D9488] font-mono mt-2">
            ₹{Math.round(totalGstReversed).toLocaleString('en-IN')}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Eligible GSTR-1 CDNR offset</p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-96 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by Credit Note #, Orig. Invoice #, Customer, Reason..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2 text-xs text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
          />
        </div>
      </div>

      {/* Credit Notes Table */}
      <div className="w-full max-w-full rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-14 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
            <span>Loading GST Credit Notes...</span>
          </div>
        ) : creditNotes.length === 0 ? (
          <div className="p-14 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] mx-auto">
              <FileMinus2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">No Credit Notes issued yet</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Issue a GST Credit Note from any invoice in Sale History or click + New Credit Note above.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Issue First Credit Note</span>
            </button>
          </div>
        ) : filteredNotes.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500">
            No credit notes match "{searchQuery}".
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[10px] font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Credit Note #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Original Invoice</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Reason & Restock</th>
                  <th className="px-4 py-3">Settlement</th>
                  <th className="px-4 py-3 text-right">GST Reversed</th>
                  <th className="px-4 py-3 text-right">Credited Total</th>
                  <th className="px-4 py-3 text-center">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredNotes.map((cn) => (
                  <tr key={cn.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3 font-mono font-bold text-[#4338CA]">
                      {cn.credit_note_number}
                    </td>
                    <td className="px-4 py-3 text-slate-600 font-mono">
                      {formatDisplayDate(cn.credit_note_date)}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-800">
                      <div>{cn.original_invoice_number || '—'}</div>
                      {cn.original_invoice_date && (
                        <div className="text-[10px] text-slate-500">
                          {formatDisplayDate(cn.original_invoice_date)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#0F172A]">{cn.customer_name}</p>
                      {cn.customer_gstin && (
                        <p className="text-[10px] font-mono text-[#0D9488]">
                          GSTIN: {cn.customer_gstin}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-slate-800 block">{cn.reason}</span>
                      {cn.restock_items && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0D9488] bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200 mt-0.5">
                          <PackageCheck className="w-2.5 h-2.5" />
                          <span>Restocked</span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold">
                        {cn.settlement_mode}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#0D9488] font-semibold">
                      ₹{Number(cn.total_gst || 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-[#0F172A] text-sm">
                      ₹{Number(cn.grand_total || 0).toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleTriggerPrint(cn, 'a4')}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Print A4</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTriggerPrint(cn, 'thermal')}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-semibold"
                        >
                          Print 58mm
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Credit Note Modal */}
      <CreditNoteModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        storeId={currentUser?.id}
        onSaved={(savedCn) => {
          setCreditNotes((prev) => [savedCn, ...prev]);
          setFeedback({
            type: 'success',
            message: `GST Credit Note ${savedCn.credit_note_number} issued for ₹${Number(
              savedCn.grand_total || 0
            ).toLocaleString('en-IN')}.`,
          });
          setTimeout(() => setFeedback(null), 4500);
        }}
      />

      {/* Strict #nivo-print-root Portal for A4 & 58mm GST Credit Note Print */}
      {printTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="nivo-print-root">
            <style>
              {printTarget.format === 'a4'
                ? '@page { size: A4 portrait; margin: 0; }'
                : '@page { size: 58mm auto; margin: 0; }'}
            </style>
            <GstDocumentPrintSheet
              docType="credit-note"
              format={printTarget.format}
              storeProfile={userProfile}
              docNumber={printTarget.note.credit_note_number}
              docDate={printTarget.note.credit_note_date}
              customerName={printTarget.note.customer_name}
              customerPhone={printTarget.note.customer_phone}
              customerGstin={printTarget.note.customer_gstin}
              customerAddress={printTarget.note.customer_address}
              originalInvoiceNumber={printTarget.note.original_invoice_number}
              originalInvoiceDate={printTarget.note.original_invoice_date}
              reason={printTarget.note.reason}
              settlementMode={printTarget.note.settlement_mode}
              restockItems={printTarget.note.restock_items}
              subtotal={Number(printTarget.note.subtotal || 0)}
              totalGst={Number(printTarget.note.total_gst || 0)}
              grandTotal={Number(printTarget.note.grand_total || 0)}
              items={printTarget.items.map((it) => ({
                name: it.product_name,
                hsn_code: it.hsn_code,
                unit: it.unit,
                qty: Number(it.return_qty || 0),
                unit_price: Number(it.unit_price || 0),
                gst_rate: Number(it.gst_rate || 0),
                taxable_amount: Number(it.taxable_amount || 0),
                gst_amount: Number(it.gst_amount || 0),
                line_total: Number(it.line_total || 0),
              }))}
            />
          </div>,
          document.body
        )}
    </div>
  );
};
