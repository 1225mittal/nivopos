import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Receipt,
  Search,
  Filter,
  Printer,
  Share2,
  X,
  Loader2,
  Calendar,
  IndianRupee,
  CreditCard,
  Banknote,
  Smartphone,
  BookOpen,
  CheckCircle2,
  Clock,
  ArrowUpDown,
  ExternalLink,
  Upload,
  Image as ImageIcon,
  Trash2,
  Landmark,
  Truck,
  FileMinus2,
  AlertCircle,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import { Invoice, InvoiceItem, StoreProfile } from '../types';
import { uploadToR2 } from '../lib/r2Upload';
import { ThermalReceipt } from '../components/ThermalReceipt';
import { A4TaxInvoice } from '../components/A4TaxInvoice';
import { CreditNoteModal } from '../components/CreditNoteModal';
import {
  formatNormalizedPaymentMode,
  normalizeInvoiceForDisplay,
} from '../utils/normalizeInvoiceData';

interface SalesHistoryProps {
  currentUser: any;
  userProfile: StoreProfile | null;
  onNavigateToPos: () => void;
}

export const SalesHistory: React.FC<SalesHistoryProps> = ({
  currentUser,
  userProfile,
  onNavigateToPos,
}) => {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');

  // Selected Invoice Modal for Reprint & View
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [invoiceItems, setInvoiceItems] = useState<InvoiceItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [reprintFormat, setReprintFormat] = useState<'thermal' | 'a4'>('thermal');
  const [productsLookup, setProductsLookup] = useState<
    Array<{ id: string; name: string; barcode?: string | null; hsn_code?: string | null }>
  >([]);
  const [editVehicleNumber, setEditVehicleNumber] = useState('');
  const [editEwayBillNumber, setEditEwayBillNumber] = useState('');
  const [savingDispatch, setSavingDispatch] = useState(false);
  const [salesFeedback, setSalesFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [creditNoteTargetInvoice, setCreditNoteTargetInvoice] = useState<Invoice | null>(null);

  const businessName = userProfile?.business_name || userProfile?.store_name || 'Nivo Store';

  const handleAttachReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedInvoice) return;
    setUploadingReceipt(true);
    try {
      const { publicUrl, fileKey } = await uploadToR2({
        file,
        storeId: currentUser.id,
        folder: 'sales',
      });
      const resolved = publicUrl || fileKey;
      await supabase
        .from('invoices')
        .update({ receipt_url: resolved })
        .eq('id', selectedInvoice.id)
        .eq('store_id', currentUser.id);

      setSelectedInvoice((prev) => (prev ? { ...prev, receipt_url: resolved } : prev));
      setInvoices((prev) =>
        prev.map((inv) => (inv.id === selectedInvoice.id ? { ...inv, receipt_url: resolved } : inv))
      );
    } catch (err: any) {
      console.error('[SalesHistory] Error uploading receipt to R2:', err);
    } finally {
      setUploadingReceipt(false);
    }
  };

  // Fetch real invoices for this store
  const fetchInvoices = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('invoices')
        .select('*')
        .eq('store_id', currentUser.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setInvoices(data || []);
    } catch (err: any) {
      console.error('[SalesHistory] Error fetching invoices:', err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch lightweight product HSN lookup map scoped strictly by store_id
  const fetchProductsLookup = async () => {
    if (!currentUser?.id) return;
    try {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, barcode, hsn_code')
        .eq('store_id', currentUser.id);
      if (!error && data) {
        setProductsLookup(data);
      }
    } catch (err: any) {
      console.warn('[SalesHistory] fetchProductsLookup note:', err?.message);
    }
  };

  useEffect(() => {
    if (currentUser?.id) {
      fetchInvoices();
      fetchProductsLookup();
    }
  }, [currentUser?.id]);

  // Load line items when an invoice is clicked
  const handleSelectInvoice = async (inv: Invoice) => {
    setSelectedInvoice(inv);
    setEditVehicleNumber((inv.vehicle_number || '').toUpperCase());
    setEditEwayBillNumber(inv.eway_bill_number || '');
    setLoadingItems(true);
    try {
      const { data, error } = await supabase
        .from('invoice_items')
        .select('*')
        .eq('invoice_id', inv.id)
        .eq('store_id', currentUser.id);

      if (error) throw error;
      const rawItems = data && data.length > 0 ? data : (inv.items_json || []);

      // Ensure productsLookup is available if not yet loaded
      let lookupList = productsLookup;
      if (lookupList.length === 0 && currentUser?.id) {
        try {
          const { data: prodData } = await supabase
            .from('products')
            .select('id, name, barcode, hsn_code')
            .eq('store_id', currentUser.id);
          if (prodData) {
            lookupList = prodData;
            setProductsLookup(prodData);
          }
        } catch (_) { }
      }

      const enrichedItems = rawItems.map((it: any) => {
        const existingHsn = (it.hsn_code || it.hsn || '').trim();
        if (existingHsn) return { ...it, hsn_code: existingHsn };
        const matched = lookupList.find(
          (p) =>
            (it.product_id && p.id === it.product_id) ||
            (it.barcode && p.barcode && p.barcode.trim().toLowerCase() === String(it.barcode).trim().toLowerCase()) ||
            ((it.product_name || it.name) &&
              p.name &&
              p.name.trim().toLowerCase() === String(it.product_name || it.name).trim().toLowerCase())
        );
        return {
          ...it,
          hsn_code: matched?.hsn_code || '',
        };
      });

      setInvoiceItems(enrichedItems);
    } catch (err: any) {
      console.error('[SalesHistory] Error loading line items:', err);
      setInvoiceItems([]);
    } finally {
      setLoadingItems(false);
    }
  };

  const handleDeleteInvoice = async (inv: Invoice) => {
    if (!inv.id || !currentUser?.id) return;
    if (
      !window.confirm(
        `Are you sure you want to delete sales invoice "${inv.invoice_number}"? This will permanently delete the invoice and its line items.`
      )
    ) {
      return;
    }
    try {
      // 1. Delete child invoice items strictly scoped by store_id
      await supabase
        .from('invoice_items')
        .delete()
        .eq('invoice_id', inv.id)
        .eq('store_id', currentUser.id);

      // 2. Delete invoice strictly scoped by store_id
      const { error } = await supabase
        .from('invoices')
        .delete()
        .eq('id', inv.id)
        .eq('store_id', currentUser.id);

      if (error) {
        alert(`Failed to delete invoice: ${error.message}`);
        return;
      }

      setInvoices((prev) => prev.filter((i) => i.id !== inv.id));
      if (selectedInvoice?.id === inv.id) {
        setSelectedInvoice(null);
      }
    } catch (err: any) {
      alert(`Error deleting invoice: ${err.message}`);
    }
  };

  // Save or update Vehicle No. & E-Way Bill No. on existing invoice scoped by store_id
  const handleSaveDispatchInfo = async () => {
    if (!selectedInvoice?.id || !currentUser?.id) return;
    setSavingDispatch(true);
    try {
      const nextVehicle = editVehicleNumber.trim().toUpperCase() || null;
      const nextEway = editEwayBillNumber.trim() || null;
      const { error } = await supabase
        .from('invoices')
        .update({
          vehicle_number: nextVehicle,
          eway_bill_number: nextEway,
        })
        .eq('id', selectedInvoice.id)
        .eq('store_id', currentUser.id);

      if (error) throw error;

      setSelectedInvoice((prev) =>
        prev
          ? { ...prev, vehicle_number: nextVehicle, eway_bill_number: nextEway }
          : prev
      );
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.id === selectedInvoice.id
            ? { ...inv, vehicle_number: nextVehicle, eway_bill_number: nextEway }
            : inv
        )
      );
      setSalesFeedback({
        type: 'success',
        message: `Dispatch details updated for ${selectedInvoice.invoice_number}.`,
      });
      setTimeout(() => setSalesFeedback(null), 3500);
    } catch (err: any) {
      setSalesFeedback({
        type: 'error',
        message: err?.message || 'Failed to update Vehicle / E-Way Bill details.',
      });
    } finally {
      setSavingDispatch(false);
    }
  };

  // Mark an unpaid (Udhar) invoice as paid
  const handleMarkAsPaid = async (invoiceId: string) => {
    setMarkingPaid(true);
    try {
      const { error } = await supabase
        .from('invoices')
        .update({ status: 'paid' })
        .eq('id', invoiceId)
        .eq('store_id', currentUser.id);

      if (error) throw error;

      setInvoices((prev) =>
        prev.map((i) => (i.id === invoiceId ? { ...i, status: 'paid' } : i))
      );
      if (selectedInvoice && selectedInvoice.id === invoiceId) {
        setSelectedInvoice({ ...selectedInvoice, status: 'paid' });
      }
    } catch (err: any) {
      console.error('[SalesHistory] Error updating status:', err);
    } finally {
      setMarkingPaid(false);
    }
  };

  // WhatsApp formatted receipt text
  const getWhatsAppMessage = () => {
    if (!selectedInvoice) return '';
    const normalized = normalizeInvoiceForDisplay(selectedInvoice, invoiceItems, productsLookup);
    const itemsList = normalized.items
      .map((i) => `• ${i.name} (${i.qty} ${i.unit}) = ₹${i.lineTotal.toFixed(2)}`)
      .join('\n');

    const buyerGstin = (
      selectedInvoice.customer_gstin ||
      selectedInvoice.buyer_gstin ||
      selectedInvoice.gstin ||
      ''
    ).trim();
    const rawDate = selectedInvoice.bill_date || selectedInvoice.invoice_date || selectedInvoice.created_at;
    const dObj = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? (() => {
        const [y, m, d] = rawDate.split('-').map(Number);
        return new Date(y, m - 1, d);
      })()
      : new Date(rawDate);
    const dateDisplay = buyerGstin
      ? dObj
        .toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        .replace(/ /g, '-')
      : new Date(selectedInvoice.created_at).toLocaleString('en-IN');

    const totalTaxable = normalized.items.reduce((acc, i) => acc + i.taxableAmount, 0);
    const subtotalVal = Number(selectedInvoice.subtotal ?? totalTaxable) || 0;
    const discountVal = Number(selectedInvoice.discount_amount ?? 0) || 0;
    const gstVal = Number(selectedInvoice.total_gst ?? 0) || 0;
    const grandTotalVal = Number(selectedInvoice.grand_total ?? 0) || 0;
    const payModeDisplay = formatNormalizedPaymentMode(normalized.paymentMode);
    const statusDisplay = (selectedInvoice.status || 'paid').toUpperCase();

    return (
      `🧾 *TAX INVOICE - ${businessName}*\n` +
      `Bill #: ${selectedInvoice.invoice_number}\n` +
      `Date: ${dateDisplay}\n` +
      `Customer: ${selectedInvoice.customer_name || 'Counter Customer'}\n` +
      (buyerGstin ? `Buyer GSTIN: ${buyerGstin}\n` : '') +
      `--------------------------------\n` +
      `${itemsList}\n` +
      `--------------------------------\n` +
      `Subtotal: ₹${subtotalVal.toFixed(2)}\n` +
      (discountVal > 0 ? `Discount: -₹${discountVal.toFixed(2)}\n` : '') +
      `GST: ₹${gstVal.toFixed(2)}\n` +
      `*GRAND TOTAL: ₹${grandTotalVal.toLocaleString('en-IN')}*\n` +
      `Payment Mode: ${payModeDisplay}${selectedInvoice.bank_account_label ? ` (${selectedInvoice.bank_account_label})` : ''}\n` +
      `Status: ${statusDisplay}\n\n` +
      `Thank you for shopping with ${businessName}!\n` +
      `Powered by nivopos.in`
    );
  };

  const handleShareWhatsApp = () => {
    const text = getWhatsAppMessage();
    const phoneClean = selectedInvoice?.customer_phone?.replace(/\D/g, '') || '';
    const phoneParam = phoneClean.length === 10 ? `91${phoneClean}` : phoneClean;
    const url = phoneParam
      ? `https://wa.me/${phoneParam}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  // ---------------- COMPUTED REAL KPIS ----------------
  const todayRevenue = useMemo(() => {
    const todayStr = new Date().toDateString();
    return invoices
      .filter((i) => new Date(i.created_at).toDateString() === todayStr)
      .reduce((acc, i) => acc + (Number(i.grand_total) || 0), 0);
  }, [invoices]);

  const totalInvoicesCount = invoices.length;

  const paymentSplits = useMemo(() => {
    const splits = { upi: 0, cash: 0, card: 0, udhar: 0 };
    invoices.forEach((i) => {
      const mode = (i.payment_mode || '').toLowerCase();
      const amount = Number(i.grand_total) || 0;
      if (mode.includes('upi')) splits.upi += amount;
      else if (mode.includes('cash')) splits.cash += amount;
      else if (mode.includes('card')) splits.card += amount;
      else if (mode.includes('udhar')) splits.udhar += amount;
    });
    return splits;
  }, [invoices]);

  const totalGstCollected = useMemo(() => {
    return invoices.reduce((acc, i) => acc + (Number(i.total_gst) || 0), 0);
  }, [invoices]);

  // Filtered Invoices
  const filteredInvoices = useMemo(() => {
    return invoices.filter((i) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        i.invoice_number?.toLowerCase().includes(q) ||
        i.customer_name?.toLowerCase().includes(q) ||
        i.customer_phone?.toLowerCase().includes(q);

      const matchesPayment =
        paymentFilter === 'all' ||
        (i.payment_mode && i.payment_mode.toLowerCase().includes(paymentFilter.toLowerCase()));

      return matchesSearch && matchesPayment;
    });
  }, [invoices, searchQuery, paymentFilter]);

  return (
    <div className="w-full max-w-full overflow-x-hidden space-y-6">
      {/* Real Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* Card 1: Today's Revenue */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-semibold text-slate-500">Today's Sales</span>
            <div className="p-2 rounded-xl bg-teal-50 text-[#0D9488]">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] font-mono mt-2">
            ₹{todayRevenue.toLocaleString('en-IN')}
          </div>
          <p className="text-[11px] text-[#0D9488] font-medium mt-1">
            Computed from real counter invoices
          </p>
        </div>

        {/* Card 2: Total Bills */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-semibold text-slate-500">Total Bills Billed</span>
            <div className="p-2 rounded-xl bg-indigo-50 text-[#4338CA]">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] font-mono mt-2">
            {totalInvoicesCount}
          </div>
          <p className="text-[11px] text-slate-500 font-medium mt-1">
            Stored in public.invoices
          </p>
        </div>

        {/* Card 3: Payment Split */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-semibold text-slate-500">UPI vs Cash Split</span>
            <div className="p-2 rounded-xl bg-teal-50 text-[#0D9488]">
              <Smartphone className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xs font-mono font-bold mt-2 space-y-0.5">
            <div className="flex justify-between text-[#0D9488]">
              <span>UPI:</span>
              <span>₹{paymentSplits.upi.toLocaleString('en-IN')}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Cash:</span>
              <span>₹{paymentSplits.cash.toLocaleString('en-IN')}</span>
            </div>
          </div>
        </div>

        {/* Card 4: Total GST Collected */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-semibold text-slate-500">Total GST Recorded</span>
            <div className="p-2 rounded-xl bg-teal-50 text-[#0D9488]">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0D9488] font-mono mt-2">
            ₹{Math.round(totalGstCollected).toLocaleString('en-IN')}
          </div>
          <p className="text-[11px] text-slate-500 font-medium mt-1">
            Auto GSTR-1 eligible
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      {salesFeedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${salesFeedback.type === 'success'
            ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
            : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
        >
          {salesFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="font-medium">{salesFeedback.message}</span>
        </div>
      )}

      <div className="w-full max-w-full flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-slate-200 shadow-sm">
        <div className="relative w-full sm:w-80 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by Bill #, Customer Name, Mobile..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">Payment:</span>
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 text-xs text-slate-800 rounded-xl px-3 py-2 focus:outline-none focus:border-[#4338CA] focus:bg-white"
          >
            <option value="all">All Modes</option>
            <option value="upi">UPI</option>
            <option value="cash">Cash</option>
            <option value="card">Card</option>
            <option value="udhar">Udhar Khata</option>
          </select>
        </div>
      </div>

      {/* Invoices List Table */}
      <div className="w-full max-w-full rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-16 text-center text-slate-500 text-xs flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
            <span>Loading sales ledger...</span>
          </div>
        ) : invoices.length === 0 ? (
          <div className="p-16 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] mx-auto">
              <Receipt className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">No invoices billed yet</h3>
              <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                Bills generated from the Counter POS terminal will automatically appear here with real-time analytics.
              </p>
            </div>
            <button
              onClick={onNavigateToPos}
              className="px-5 py-2.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider inline-flex items-center gap-2 shadow-sm"
            >
              <span>Go to Counter POS & Bill</span>
            </button>
          </div>
        ) : filteredInvoices.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs">
            No invoices match your search query "{searchQuery}".
          </div>
        ) : (
          <div className="w-full max-w-full overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[10px] font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Date & Time</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Vehicle / E-Way</th>
                  <th className="px-4 py-3">Payment Mode</th>
                  <th className="px-4 py-3 text-right">Subtotal</th>
                  <th className="px-4 py-3 text-right">GST</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.map((inv) => {
                  const buyerGstin = (inv.customer_gstin || inv.buyer_gstin || inv.gstin || '').trim();
                  const buyerAddr = (inv.customer_address || inv.buyer_address || inv.address || '').trim();
                  const rawDate = inv.bill_date || inv.invoice_date || inv.created_at;
                  const dateObj = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
                    ? (() => {
                      const [y, m, d] = rawDate.split('-').map(Number);
                      return new Date(y, m - 1, d);
                    })()
                    : new Date(rawDate);

                  return (
                    <tr
                      key={inv.id}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                      onClick={() => handleSelectInvoice(inv)}
                    >
                      <td className="px-4 py-3 font-mono font-bold text-[#4338CA]">
                        {inv.invoice_number}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {buyerGstin ? (
                          dateObj
                            .toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
                            .replace(/ /g, '-')
                        ) : (
                          new Date(inv.created_at).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0F172A]">{inv.customer_name || 'Counter Customer'}</p>
                        {buyerAddr && (
                          <p className="text-[10px] text-slate-500 truncate max-w-[200px]">{buyerAddr}</p>
                        )}
                        {buyerGstin && (
                          <p className="text-[10px] text-[#0D9488] font-mono font-semibold">GSTIN: {buyerGstin}</p>
                        )}
                        {inv.customer_phone && (
                          <p className="text-[10px] text-slate-500 font-mono">{inv.customer_phone}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        {inv.vehicle_number || inv.eway_bill_number ? (
                          <div className="space-y-0.5">
                            {inv.vehicle_number && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[#0F172A] font-bold">
                                <Truck className="w-3 h-3 text-[#4338CA]" />
                                {inv.vehicle_number}
                              </span>
                            )}
                            {inv.eway_bill_number && (
                              <p className="text-[10px] text-indigo-700 font-semibold">
                                EWB: {inv.eway_bill_number}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-slate-800 font-medium block">
                          {formatNormalizedPaymentMode(
                            inv.payment_mode || (inv as any).payment_method || (inv as any).payment_type
                          )}
                        </span>
                        {inv.bank_account_label && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#0D9488] bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200 mt-0.5">
                            <Landmark className="w-2.5 h-2.5" />
                            {inv.bank_account_label}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-500">
                        ₹{Number(inv.subtotal).toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-500">
                        ₹{Number(inv.total_gst).toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#0F172A] text-sm">
                        ₹{Number(inv.grand_total).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${inv.status === 'paid'
                            ? 'bg-teal-50 text-[#0D9488] border border-teal-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                            }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectInvoice(inv);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold border border-slate-200 transition-colors whitespace-nowrap"
                          >
                            View / Print
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCreditNoteTargetInvoice(inv);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 text-xs font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                            title="Issue GST Credit Note for Sales Return"
                          >
                            <FileMinus2 className="w-3.5 h-3.5" />
                            <span>Issue Credit Note</span>
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteInvoice(inv);
                            }}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-nivo-rose border border-rose-200 transition-colors"
                            title="Delete Invoice"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ================= MODAL: VIEW INVOICE & REPRINT ================= */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm overflow-y-auto">
          <div className={`relative w-full ${reprintFormat === 'a4' ? 'max-w-4xl' : 'max-w-md'} bg-white text-slate-900 rounded-3xl p-6 sm:p-8 shadow-2xl my-auto space-y-4 border border-slate-200 transition-all`}>
            {/* Action Bar (Hidden during print) */}
            <div className="no-print flex items-center justify-between pb-3 border-b border-slate-200">
              <span className="text-xs font-bold text-slate-700">
                Invoice Details #{selectedInvoice.invoice_number}
              </span>
              <button
                onClick={() => setSelectedInvoice(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Toggle: 58mm Thermal vs A4 Tax Invoice */}
            <div className="no-print flex items-center justify-center p-1 bg-slate-100 rounded-xl border border-slate-200 text-xs font-bold gap-1">
              <button
                type="button"
                onClick={() => setReprintFormat('thermal')}
                className={`flex-1 py-1.5 px-3 rounded-lg text-center transition-all ${reprintFormat === 'thermal'
                  ? 'bg-white text-[#4338CA] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                58mm Thermal Receipt
              </button>
              <button
                type="button"
                onClick={() => setReprintFormat('a4')}
                className={`flex-1 py-1.5 px-3 rounded-lg text-center transition-all ${reprintFormat === 'a4'
                  ? 'bg-white text-[#4338CA] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                A4 Tax Invoice
              </button>
            </div>

            {/* Real Printable Receipt Body */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 max-h-[60vh] overflow-y-auto">
              {loadingItems ? (
                <div className="py-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-[#4338CA]" />
                  <span>Loading invoice line items...</span>
                </div>
              ) : reprintFormat === 'thermal' ? (
                <div className="w-full max-w-[280px] mx-auto bg-white p-3 rounded-xl shadow-xs border border-slate-200">
                  <ThermalReceipt
                    storeProfile={userProfile}
                    invoice={selectedInvoice}
                    items={invoiceItems}
                    productsLookup={productsLookup}
                  />
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  <A4TaxInvoice
                    storeProfile={userProfile}
                    invoice={selectedInvoice}
                    items={invoiceItems}
                    productsLookup={productsLookup}
                  />
                </div>
              )}
            </div>

            {/* Action Buttons (Hidden during print) */}
            <div className="no-print pt-2 space-y-2">
              {/* Editable Vehicle No. & E-Way Bill No. */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-slate-600 tracking-wider flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-[#4338CA]" />
                    <span>Transport / Dispatch Details (Vehicle &amp; E-Way Bill)</span>
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={editVehicleNumber}
                    onChange={(e) => setEditVehicleNumber(e.target.value.toUpperCase())}
                    placeholder="Vehicle No. (UP14AB1234)"
                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-mono uppercase text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    value={editEwayBillNumber}
                    onChange={(e) =>
                      setEditEwayBillNumber(e.target.value.replace(/\D/g, '').slice(0, 12))
                    }
                    placeholder="12-digit E-Way Bill No."
                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                  />
                  <button
                    type="button"
                    onClick={handleSaveDispatchInfo}
                    disabled={savingDispatch}
                    className="px-3 py-1.5 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50"
                  >
                    {savingDispatch ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>Save Dispatch Info</span>
                  </button>
                </div>
              </div>

              {/* R2 Receipt Slip Attachment */}
              {selectedInvoice.receipt_url ? (
                <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="flex items-center gap-1.5 truncate">
                    <ImageIcon className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="text-slate-700 font-medium truncate">Receipt Slip Stored on R2</span>
                  </div>
                  <a
                    href={selectedInvoice.receipt_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-1 text-[11px] shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>View</span>
                  </a>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-1.5 p-2 rounded-xl border border-dashed border-slate-300 hover:border-indigo-400 bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs text-slate-600 transition-colors">
                  {uploadingReceipt ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                      <span className="font-medium text-slate-700">Uploading receipt to Cloudflare R2...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 text-slate-500" />
                      <span className="font-medium text-slate-700">Attach Receipt / Slip to R2</span>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="hidden"
                        disabled={uploadingReceipt}
                        onChange={handleAttachReceipt}
                      />
                    </>
                  )}
                </label>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => window.print()}
                  className="py-2.5 px-3 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Printer className="w-4 h-4" />
                  <span>{reprintFormat === 'a4' ? 'Print A4 Invoice' : 'Print Receipt'}</span>
                </button>

                <button
                  onClick={handleShareWhatsApp}
                  className="py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                  <span>WhatsApp Share</span>
                </button>
              </div>

              {selectedInvoice.status === 'unpaid' && (
                <button
                  onClick={() => handleMarkAsPaid(selectedInvoice.id)}
                  disabled={markingPaid}
                  className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs flex items-center justify-center gap-2"
                >
                  {markingPaid ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Mark Udhar Khata as Paid / Settled</span>
                </button>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setCreditNoteTargetInvoice(selectedInvoice)}
                  className="py-2.5 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FileMinus2 className="w-4 h-4" />
                  <span>Issue Credit Note</span>
                </button>
                <button
                  onClick={() => handleDeleteInvoice(selectedInvoice)}
                  className="py-2.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-nivo-rose border border-rose-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                  title="Delete Invoice"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Invoice</span>
                </button>
                <button
                  onClick={() => setSelectedInvoice(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Single Dedicated React Portal Print Container (#nivo-print-root) directly under document.body */}
      {selectedInvoice &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="nivo-print-root">
            <style>{
              reprintFormat === 'a4'
                ? `@page { size: A4 portrait; margin: 0; }`
                : `@page { size: 58mm auto; margin: 0; }`
            }</style>
            {reprintFormat === 'a4' ? (
              <A4TaxInvoice
                storeProfile={userProfile}
                invoice={selectedInvoice}
                items={invoiceItems}
                productsLookup={productsLookup}
              />
            ) : (
              <ThermalReceipt
                storeProfile={userProfile}
                invoice={selectedInvoice}
                items={invoiceItems}
                productsLookup={productsLookup}
              />
            )}
          </div>,
          document.body
        )}

      {/* Issue Credit Note Modal (Portal z-[100]) */}
      <CreditNoteModal
        isOpen={Boolean(creditNoteTargetInvoice)}
        onClose={() => setCreditNoteTargetInvoice(null)}
        storeId={currentUser?.id}
        initialInvoice={creditNoteTargetInvoice}
        onSaved={(savedCn) => {
          setSalesFeedback({
            type: 'success',
            message: `Issued GST Credit Note ${savedCn.credit_note_number} for ₹${Number(
              savedCn.grand_total || 0
            ).toLocaleString('en-IN')}. View & print under Sale → Credit Notes.`,
          });
          setTimeout(() => setSalesFeedback(null), 5000);
        }}
      />
    </div>
  );
};
