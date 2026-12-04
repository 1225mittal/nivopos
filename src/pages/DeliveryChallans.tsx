import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Truck,
  Plus,
  Search,
  Printer,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  FileCheck2,
  Minus,
  Trash2,
  ArrowRightCircle,
  Clock,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import {
  DeliveryChallan,
  DeliveryChallanItem,
  Product,
  StoreProfile,
} from '../types';
import { GstDocumentPrintSheet } from '../components/GstDocumentPrintSheet';
import {
  getTodayLocalDate,
  getIndianFinancialYear,
  getNextDocSequence,
  formatDisplayDate,
  adjustProductStockQty,
} from '../utils/gstDocumentHelpers';

export interface DeliveryChallansProps {
  currentUser: any;
  userProfile: StoreProfile | null;
}

const CHALLAN_PURPOSES = [
  'Pre-Invoice Dispatch',
  'Supply on Approval',
  'Goods Sent for Job Work',
  'Stock Transfer',
  'Other',
] as const;

interface DraftChallanRow {
  rowKey: string;
  product_id: string | null;
  product_name: string;
  hsn_code: string;
  unit: string;
  qty: number;
  unit_price_str: string;
  gst_rate: number;
}

export const DeliveryChallans: React.FC<DeliveryChallansProps> = ({
  currentUser,
  userProfile,
}) => {
  const [challans, setChallans] = useState<DeliveryChallan[]>([]);
  const [storeProducts, setStoreProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'converted'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Create Challan Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [challanNumber, setChallanNumber] = useState('');
  const [challanDate, setChallanDate] = useState(getTodayLocalDate());
  const [purpose, setPurpose] = useState<string>('Pre-Invoice Dispatch');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [ewayBillNumber, setEwayBillNumber] = useState('');
  const [transporterName, setTransporterName] = useState('');
  const [deductStock, setDeductStock] = useState<boolean>(true);
  const [productPickerQuery, setProductPickerQuery] = useState('');
  const [draftItems, setDraftItems] = useState<DraftChallanRow[]>([]);
  const [savingChallan, setSavingChallan] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Print portal state
  const [printTarget, setPrintTarget] = useState<{
    challan: DeliveryChallan;
    items: DeliveryChallanItem[];
    format: 'a4' | 'thermal';
  } | null>(null);

  const fetchData = useCallback(async () => {
    if (!currentUser?.id) return;
    setLoading(true);
    try {
      const [challansRes, prodRes] = await Promise.all([
        supabase
          .from('delivery_challans')
          .select('*')
          .eq('store_id', currentUser.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('products')
          .select('*')
          .eq('store_id', currentUser.id)
          .order('name', { ascending: true }),
      ]);

      if (challansRes.error) throw challansRes.error;
      setChallans(challansRes.data || []);
      setStoreProducts(prodRes.data || []);
    } catch (err: any) {
      console.error('[DeliveryChallans] Fetch error:', err);
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to load Delivery Challans.',
      });
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    const clearPrint = () => setPrintTarget(null);
    window.addEventListener('afterprint', clearPrint);
    return () => window.removeEventListener('afterprint', clearPrint);
  }, []);

  const openCreateModal = () => {
    const fy = getIndianFinancialYear();
    const nextNo = getNextDocSequence(
      challans.map((c) => c.challan_number),
      `DC/${fy}/`
    );
    setChallanNumber(nextNo);
    setChallanDate(getTodayLocalDate());
    setPurpose('Pre-Invoice Dispatch');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerGstin('');
    setShippingAddress('');
    setVehicleNumber('');
    setEwayBillNumber('');
    setTransporterName('');
    setDeductStock(true);
    setProductPickerQuery('');
    setDraftItems([]);
    setModalError(null);
    setModalOpen(true);
  };

  const pickerMatches = useMemo(() => {
    const q = productPickerQuery.trim().toLowerCase();
    const source = !q
      ? storeProducts
      : storeProducts.filter(
          (p) =>
            p.name?.toLowerCase().includes(q) ||
            p.barcode?.toLowerCase().includes(q) ||
            p.hsn_code?.toLowerCase().includes(q)
        );
    return source.slice(0, 12);
  }, [storeProducts, productPickerQuery]);

  const addProductToDraft = (p: Product) => {
    setDraftItems((prev) => {
      const idx = prev.findIndex((it) => it.product_id === p.id);
      if (idx > -1) {
        return prev.map((it, i) => (i === idx ? { ...it, qty: it.qty + 1 } : it));
      }
      return [
        ...prev,
        {
          rowKey: `${p.id}-${Date.now()}`,
          product_id: p.id,
          product_name: p.name,
          hsn_code: (p.hsn_code || '').trim(),
          unit: p.unit || 'pcs',
          qty: 1,
          unit_price_str: String(Number(p.selling_price) || 0),
          gst_rate: Number(p.gst_rate) || 0,
        },
      ];
    });
    setProductPickerQuery('');
  };

  const updateDraftQty = (rowKey: string, nextQty: number) => {
    if (nextQty <= 0) {
      setDraftItems((prev) => prev.filter((r) => r.rowKey !== rowKey));
      return;
    }
    setDraftItems((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, qty: nextQty } : r)));
  };

  const updateDraftRate = (rowKey: string, val: string) => {
    let cleaned = val.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) cleaned = parts[0] + '.' + parts.slice(1).join('');
    setDraftItems((prev) =>
      prev.map((r) => (r.rowKey === rowKey ? { ...r, unit_price_str: cleaned } : r))
    );
  };

  const draftTotals = useMemo(() => {
    let subtotal = 0;
    let totalGst = 0;
    let grandTotal = 0;
    const computedItems: DeliveryChallanItem[] = draftItems.map((row) => {
      const unitPrice = parseFloat(row.unit_price_str) || 0;
      const lineTotal = Math.round(row.qty * unitPrice * 100) / 100;
      const taxable =
        row.gst_rate > 0
          ? Math.round((lineTotal / (1 + row.gst_rate / 100)) * 100) / 100
          : lineTotal;
      const gstAmt = Math.round((lineTotal - taxable) * 100) / 100;

      subtotal += taxable;
      totalGst += gstAmt;
      grandTotal += lineTotal;

      return {
        store_id: currentUser?.id,
        product_id: row.product_id,
        product_name: row.product_name,
        hsn_code: row.hsn_code || null,
        unit: row.unit,
        qty: row.qty,
        unit_price: unitPrice,
        gst_rate: row.gst_rate,
        taxable_amount: taxable,
        gst_amount: gstAmt,
        line_total: lineTotal,
      };
    });

    return {
      computedItems,
      subtotal: Math.round(subtotal * 100) / 100,
      totalGst: Math.round(totalGst * 100) / 100,
      grandTotal: Math.round(grandTotal * 100) / 100,
    };
  }, [draftItems, currentUser?.id]);

  const handleSaveChallan = async () => {
    if (!currentUser?.id) return;
    if (!challanNumber.trim()) {
      setModalError('Challan # is required.');
      return;
    }
    if (!customerName.trim()) {
      setModalError('Customer / Consignee Name is required.');
      return;
    }
    if (draftTotals.computedItems.length === 0) {
      setModalError('Add at least one item to the Delivery Challan.');
      return;
    }

    setSavingChallan(true);
    setModalError(null);

    try {
      const payload: any = {
        store_id: currentUser.id,
        challan_number: challanNumber.trim(),
        challan_date: challanDate,
        purpose,
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim() || null,
        customer_gstin: customerGstin.trim().toUpperCase() || null,
        shipping_address: shippingAddress.trim() || null,
        vehicle_number: vehicleNumber.trim().toUpperCase() || null,
        eway_bill_number: ewayBillNumber.trim() || null,
        transporter_name: transporterName.trim() || null,
        deduct_stock: deductStock,
        subtotal: draftTotals.subtotal,
        total_gst: draftTotals.totalGst,
        grand_total: draftTotals.grandTotal,
        status: 'Open',
        items_json: draftTotals.computedItems,
      };

      const { data: savedChallan, error: chErr } = await supabase
        .from('delivery_challans')
        .insert(payload)
        .select('*')
        .single();

      if (chErr) throw chErr;

      // Insert normalized rows into delivery_challan_items (scoped by store_id)
      const childPayload = draftTotals.computedItems.map((it) => ({
        challan_id: savedChallan.id,
        store_id: currentUser.id,
        product_id: it.product_id || null,
        product_name: it.product_name,
        hsn_code: it.hsn_code || null,
        unit: it.unit || 'pcs',
        qty: it.qty,
        unit_price: it.unit_price,
        gst_rate: it.gst_rate,
        taxable_amount: it.taxable_amount,
        gst_amount: it.gst_amount,
        line_total: it.line_total,
      }));

      const { error: childErr } = await supabase
        .from('delivery_challan_items')
        .insert(childPayload);

      if (childErr) {
        console.warn('[DeliveryChallans] delivery_challan_items note:', childErr.message);
      }

      // Deduct stock if toggled ON
      if (deductStock) {
        for (const it of draftTotals.computedItems) {
          if (it.product_id && it.qty > 0) {
            await adjustProductStockQty(currentUser.id, it.product_id, -it.qty);
          }
        }
      }

      setChallans((prev) => [savedChallan, ...prev]);
      setModalOpen(false);
      setFeedback({
        type: 'success',
        message: `Delivery Challan ${savedChallan.challan_number} created${
          deductStock ? ' and stock deducted' : ''
        }.`,
      });
      setTimeout(() => setFeedback(null), 4500);
    } catch (err: any) {
      console.error('[DeliveryChallans] Save error:', err);
      setModalError(err?.message || 'Failed to save Delivery Challan.');
    } finally {
      setSavingChallan(false);
    }
  };

  // Load items helper for printing or conversion
  const loadChallanItems = async (challan: DeliveryChallan): Promise<DeliveryChallanItem[]> => {
    if (Array.isArray(challan.items_json) && challan.items_json.length > 0) {
      return challan.items_json;
    }
    if (!currentUser?.id) return [];
    const { data } = await supabase
      .from('delivery_challan_items')
      .select('*')
      .eq('challan_id', challan.id)
      .eq('store_id', currentUser.id);
    return data || [];
  };

  // 1-Click Convert Open Challan to sequential GST Tax Invoice
  const handleConvertToInvoice = async (challan: DeliveryChallan) => {
    if (!currentUser?.id || challan.status === 'Converted to Invoice') return;
    setConvertingId(challan.id);
    setFeedback(null);

    try {
      const items = await loadChallanItems(challan);
      if (items.length === 0) {
        throw new Error('Cannot convert an empty Delivery Challan with zero items.');
      }

      // 1. Get next sequential invoice number scoped to store_id
      const { data: latestInvs } = await supabase
        .from('invoices')
        .select('invoice_number')
        .eq('store_id', currentUser.id)
        .order('created_at', { ascending: false })
        .limit(30);

      const yr = new Date().getFullYear();
      const nextInvoiceNo = getNextDocSequence(
        (latestInvs || []).map((r: any) => r.invoice_number),
        `INV-${yr}-`
      );
      const todayStr = getTodayLocalDate();

      const invoicePayload: any = {
        store_id: currentUser.id,
        invoice_number: nextInvoiceNo,
        bill_number: nextInvoiceNo,
        invoice_date: todayStr,
        bill_date: todayStr,
        customer_name: challan.customer_name,
        customer_phone: challan.customer_phone || null,
        customer_gstin: challan.customer_gstin || null,
        buyer_gstin: challan.customer_gstin || null,
        customer_address: challan.shipping_address || null,
        buyer_address: challan.shipping_address || null,
        vehicle_number: challan.vehicle_number || null,
        eway_bill_number: challan.eway_bill_number || null,
        delivery_challan_id: challan.id,
        payment_mode: 'Cash',
        subtotal: Number(challan.subtotal || 0),
        total_gst: Number(challan.total_gst || 0),
        discount_amount: 0,
        grand_total: Number(challan.grand_total || 0),
        status: 'paid',
        created_at: new Date().toISOString(),
      };

      let { data: createdInv, error: invErr } = await supabase
        .from('invoices')
        .insert(invoicePayload)
        .select('*')
        .single();

      if (
        invErr &&
        (invErr.message?.includes('delivery_challan_id') ||
          invErr.message?.includes('vehicle_number') ||
          invErr.message?.includes('eway_bill_number') ||
          invErr.message?.includes('bill_number') ||
          invErr.message?.includes('bill_date') ||
          invErr.message?.includes('invoice_date'))
      ) {
        if (invErr.message?.includes('delivery_challan_id')) delete invoicePayload.delivery_challan_id;
        if (invErr.message?.includes('vehicle_number')) delete invoicePayload.vehicle_number;
        if (invErr.message?.includes('eway_bill_number')) delete invoicePayload.eway_bill_number;
        if (invErr.message?.includes('bill_number')) delete invoicePayload.bill_number;
        if (invErr.message?.includes('bill_date')) delete invoicePayload.bill_date;
        if (invErr.message?.includes('invoice_date')) delete invoicePayload.invoice_date;

        const retry = await supabase
          .from('invoices')
          .insert(invoicePayload)
          .select('*')
          .single();
        createdInv = retry.data;
        invErr = retry.error;
      }

      if (invErr) throw invErr;

      // 2. Insert invoice_items scoped by store_id
      const invItemsPayload = items.map((it) => ({
        invoice_id: createdInv.id,
        store_id: currentUser.id,
        product_id: it.product_id || null,
        product_name: it.product_name,
        hsn_code: it.hsn_code || null,
        qty: Number(it.qty || 0),
        unit_price: Number(it.unit_price || 0),
        gst_rate: Number(it.gst_rate || 0),
        gst_amount: Number(it.gst_amount || 0),
        line_total: Number(it.line_total || 0),
      }));

      await supabase.from('invoice_items').insert(invItemsPayload);

      // 3. CRITICAL: Deduct stock ONLY if deduct_stock was FALSE when challan was created
      if (!challan.deduct_stock) {
        for (const it of items) {
          if (it.product_id && it.qty > 0) {
            await adjustProductStockQty(currentUser.id, it.product_id, -Number(it.qty));
          }
        }
      }

      // 4. Mark Delivery Challan as Converted to Invoice scoped by store_id
      const { error: updErr } = await supabase
        .from('delivery_challans')
        .update({
          status: 'Converted to Invoice',
          converted_invoice_id: createdInv.id,
          converted_invoice_number: createdInv.invoice_number,
        })
        .eq('id', challan.id)
        .eq('store_id', currentUser.id);

      if (updErr) throw updErr;

      setChallans((prev) =>
        prev.map((c) =>
          c.id === challan.id
            ? {
                ...c,
                status: 'Converted to Invoice',
                converted_invoice_id: createdInv.id,
                converted_invoice_number: createdInv.invoice_number,
              }
            : c
        )
      );

      setFeedback({
        type: 'success',
        message: `Challan ${challan.challan_number} converted to GST Invoice ${createdInv.invoice_number}${
          challan.deduct_stock ? ' (no duplicate stock deduction)' : ' and stock deducted'
        }.`,
      });
      setTimeout(() => setFeedback(null), 5000);
    } catch (err: any) {
      console.error('[DeliveryChallans] Convert error:', err);
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to convert Delivery Challan to GST Invoice.',
      });
    } finally {
      setConvertingId(null);
    }
  };

  const handleTriggerPrint = async (challan: DeliveryChallan, format: 'a4' | 'thermal') => {
    const items = await loadChallanItems(challan);
    setPrintTarget({ challan, items, format });
    setTimeout(() => window.print(), 120);
  };

  const filteredChallans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return challans.filter((c) => {
      if (statusFilter === 'open' && c.status === 'Converted to Invoice') return false;
      if (statusFilter === 'converted' && c.status !== 'Converted to Invoice') return false;
      if (!q) return true;
      return (
        c.challan_number?.toLowerCase().includes(q) ||
        c.customer_name?.toLowerCase().includes(q) ||
        c.vehicle_number?.toLowerCase().includes(q) ||
        c.eway_bill_number?.toLowerCase().includes(q) ||
        c.converted_invoice_number?.toLowerCase().includes(q)
      );
    });
  }, [challans, statusFilter, searchQuery]);

  const openCount = useMemo(
    () => challans.filter((c) => c.status !== 'Converted to Invoice').length,
    [challans]
  );
  const convertedCount = useMemo(
    () => challans.filter((c) => c.status === 'Converted to Invoice').length,
    [challans]
  );

  return (
    <div className="w-full max-w-full overflow-x-hidden space-y-5">
      {/* Header */}
      <div className="w-full p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight">
              Delivery Challans
            </h2>
            <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4338CA] border border-indigo-200">
              {challans.length} Total
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Pre-invoice dispatch, Vehicle &amp; E-Way Bill tracking, and 1-click GST Tax Invoice conversion
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 shadow-sm transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>+ New Delivery Challan</span>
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
            <span className="text-xs uppercase font-semibold text-slate-500">Total Challans</span>
            <div className="p-2 rounded-xl bg-indigo-50 text-[#4338CA]">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] font-mono mt-2">{challans.length}</div>
          <p className="text-[11px] text-slate-500 mt-1">All dispatch records</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-semibold text-slate-500">
              Open / Pending Conversion
            </span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-700">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-amber-700 font-mono mt-2">{openCount}</div>
          <p className="text-[11px] text-slate-500 mt-1">Ready for Tax Invoice billing</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-semibold text-slate-500">
              Converted to Tax Invoice
            </span>
            <div className="p-2 rounded-xl bg-teal-50 text-[#0D9488]">
              <FileCheck2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0D9488] font-mono mt-2">{convertedCount}</div>
          <p className="text-[11px] text-slate-500 mt-1">Billed to GST Sales Ledger</p>
        </div>
      </div>

      {/* Status Filter Tabs & Search */}
      <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
          {[
            { id: 'all', label: `All (${challans.length})` },
            { id: 'open', label: `Open (${openCount})` },
            { id: 'converted', label: `Converted (${convertedCount})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                statusFilter === tab.id
                  ? 'bg-white text-[#4338CA] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Challan #, Customer, Vehicle #, E-Way Bill..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2 text-xs text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
          />
        </div>
      </div>

      {/* Delivery Challans Table */}
      <div className="w-full max-w-full rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-14 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
            <span>Loading Delivery Challans...</span>
          </div>
        ) : challans.length === 0 ? (
          <div className="p-14 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] mx-auto">
              <Truck className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">No Delivery Challans yet</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Create a Delivery Challan for dispatch goods with Vehicle No. and E-Way Bill tracking, then convert it to a GST Tax Invoice in 1 click.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First Delivery Challan</span>
            </button>
          </div>
        ) : filteredChallans.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500">
            No delivery challans match the current filter.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[10px] font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Challan # & Date</th>
                  <th className="px-4 py-3">Customer & Purpose</th>
                  <th className="px-4 py-3">Vehicle & E-Way Bill</th>
                  <th className="px-4 py-3 text-right">Value (₹)</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredChallans.map((ch) => {
                  const isConverted = ch.status === 'Converted to Invoice';
                  return (
                    <tr key={ch.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3">
                        <span className="font-mono font-bold text-[#4338CA] block">
                          {ch.challan_number}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {formatDisplayDate(ch.challan_date)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0F172A]">{ch.customer_name}</p>
                        <p className="text-[10px] text-slate-500">{ch.purpose}</p>
                        {ch.customer_gstin && (
                          <p className="text-[10px] font-mono text-[#0D9488]">
                            GSTIN: {ch.customer_gstin}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        {ch.vehicle_number ? (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[#0F172A] font-bold mr-1">
                            {ch.vehicle_number}
                          </span>
                        ) : (
                          <span className="text-slate-400">No Vehicle</span>
                        )}
                        {ch.eway_bill_number && (
                          <span className="block text-[10px] text-indigo-700 mt-0.5">
                            EWB: {ch.eway_bill_number}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#0F172A]">
                        ₹{Number(ch.grand_total || 0).toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {isConverted ? (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span className="px-2 py-0.5 rounded-full bg-teal-50 text-[#0D9488] border border-teal-200 text-[10px] font-bold">
                              Converted
                            </span>
                            {ch.converted_invoice_number && (
                              <span className="text-[10px] font-mono text-slate-600">
                                {ch.converted_invoice_number}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                            Open
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {!isConverted && (
                            <button
                              type="button"
                              onClick={() => void handleConvertToInvoice(ch)}
                              disabled={convertingId === ch.id}
                              className="px-2.5 py-1 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs disabled:opacity-50"
                            >
                              {convertingId === ch.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <ArrowRightCircle className="w-3 h-3" />
                              )}
                              <span>Convert to Tax Invoice</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleTriggerPrint(ch, 'a4')}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Print A4</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTriggerPrint(ch, 'thermal')}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-semibold"
                          >
                            58mm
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

      {/* Create Delivery Challan Modal (Portal z-[100], max-h-[90dvh]) */}
      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100] bg-slate-800/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
            <div className="w-full max-w-4xl max-h-[90dvh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
              {/* Pinned Header */}
              <div className="shrink-0 px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-white gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shrink-0">
                    <Truck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-[#0F172A] truncate">
                      New Delivery Challan
                    </h2>
                    <p className="text-xs text-slate-500 truncate">
                      Dispatch goods with Vehicle &amp; E-Way Bill tracking • Convertible to Tax Invoice
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close Delivery Challan Modal"
                  className="w-9 h-9 rounded-xl text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
                {modalError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{modalError}</span>
                  </div>
                )}

                {/* Challan Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Challan # *
                    </label>
                    <input
                      type="text"
                      value={challanNumber}
                      onChange={(e) => setChallanNumber(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Challan Date *
                    </label>
                    <input
                      type="date"
                      value={challanDate}
                      onChange={(e) => setChallanDate(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Challan Purpose *
                    </label>
                    <select
                      value={purpose}
                      onChange={(e) => setPurpose(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    >
                      {CHALLAN_PURPOSES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Party & Transport Details */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Customer / Consignee Name *
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Sharma Provision Store"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Mobile
                    </label>
                    <input
                      type="tel"
                      maxLength={10}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, ''))}
                      placeholder="10-digit Mobile"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Customer GSTIN
                    </label>
                    <input
                      type="text"
                      maxLength={15}
                      value={customerGstin}
                      onChange={(e) => setCustomerGstin(e.target.value.toUpperCase())}
                      placeholder="15-digit GSTIN"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono uppercase text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2 lg:col-span-1">
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Shipping Address
                    </label>
                    <input
                      type="text"
                      value={shippingAddress}
                      onChange={(e) => setShippingAddress(e.target.value)}
                      placeholder="Delivery address..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Vehicle Number
                    </label>
                    <input
                      type="text"
                      value={vehicleNumber}
                      onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                      placeholder="e.g. UP14AB1234"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono uppercase text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      E-Way Bill Number
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={12}
                      value={ewayBillNumber}
                      onChange={(e) =>
                        setEwayBillNumber(e.target.value.replace(/\D/g, '').slice(0, 12))
                      }
                      placeholder="12-digit EWB No."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Transporter Name
                    </label>
                    <input
                      type="text"
                      value={transporterName}
                      onChange={(e) => setTransporterName(e.target.value)}
                      placeholder="Optional"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                </div>

                {/* Product Search & Quick-Add Picker */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <label className="block text-[11px] font-bold uppercase text-slate-700">
                    Add Products from Store Catalog
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={productPickerQuery}
                      onChange={(e) => setProductPickerQuery(e.target.value)}
                      placeholder="Search product by name, barcode, or HSN code..."
                      className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>

                  {pickerMatches.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto pt-1">
                      {pickerMatches.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => addProductToDraft(p)}
                          className="p-2 rounded-xl bg-white border border-slate-200 hover:border-[#4338CA] text-left flex items-center justify-between gap-2 text-xs transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0F172A] truncate">{p.name}</p>
                            <p className="text-[10px] font-mono text-slate-500">
                              Stock: {p.stock_qty} {p.unit} {p.hsn_code ? `• HSN ${p.hsn_code}` : ''}
                            </p>
                          </div>
                          <span className="font-mono font-bold text-[#4338CA] shrink-0">
                            + ₹{Number(p.selling_price || 0).toFixed(0)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Draft Challan Items Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  {draftItems.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Click any product above to add it to this Delivery Challan.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[10px] uppercase font-semibold text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-2">Item & HSN</th>
                            <th className="px-3 py-2 text-center">Qty</th>
                            <th className="px-3 py-2 text-right">Rate (₹)</th>
                            <th className="px-3 py-2 text-center">GST %</th>
                            <th className="px-3 py-2 text-right">Line Total</th>
                            <th className="px-3 py-2 text-center">Del</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {draftItems.map((row) => {
                            const rate = parseFloat(row.unit_price_str) || 0;
                            const total = Math.round(row.qty * rate * 100) / 100;
                            return (
                              <tr key={row.rowKey}>
                                <td className="px-3 py-2">
                                  <p className="font-semibold text-[#0F172A]">{row.product_name}</p>
                                  <p className="text-[10px] font-mono text-slate-500">
                                    {row.hsn_code ? `HSN: ${row.hsn_code}` : 'No HSN'} • {row.unit}
                                  </p>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex items-center justify-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => updateDraftQty(row.rowKey, row.qty - 1)}
                                      className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center border border-slate-200"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="w-7 text-center font-mono font-bold">
                                      {row.qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => updateDraftQty(row.rowKey, row.qty + 1)}
                                      className="w-7 h-7 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] flex items-center justify-center border border-indigo-200"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={row.unit_price_str}
                                    onChange={(e) => updateDraftRate(row.rowKey, e.target.value)}
                                    className="w-20 text-right bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono font-bold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                  />
                                </td>
                                <td className="px-3 py-2 text-center font-mono text-slate-600">
                                  {row.gst_rate}%
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-bold text-[#4338CA]">
                                  ₹{total.toFixed(2)}
                                </td>
                                <td className="px-3 py-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => updateDraftQty(row.rowKey, 0)}
                                    className="p-1 text-slate-400 hover:text-rose-600"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Deduct Stock Toggle & Totals */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                  <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={deductStock}
                      onChange={(e) => setDeductStock(e.target.checked)}
                      className="w-4 h-4 mt-0.5 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA]"
                    />
                    <div>
                      <span className="text-xs font-bold text-[#0F172A] block">
                        Deduct Stock on Challan Creation
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Prevents double stock deduction when converted to GST Invoice later.
                      </span>
                    </div>
                  </label>

                  <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-100 flex items-center justify-between text-xs">
                    <div className="space-y-0.5">
                      <div className="text-slate-600">
                        Taxable: <span className="font-mono font-bold">₹{draftTotals.subtotal.toFixed(2)}</span>
                      </div>
                      <div className="text-[#0D9488] font-semibold">
                        GST: <span className="font-mono">₹{draftTotals.totalGst.toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase text-indigo-800">
                        Challan Value
                      </div>
                      <div className="text-xl font-black font-mono text-[#0F172A]">
                        ₹{draftTotals.grandTotal.toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Pinned Footer */}
              <div className="shrink-0 px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={savingChallan}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveChallan}
                  disabled={savingChallan || draftTotals.computedItems.length === 0}
                  className="px-5 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                >
                  {savingChallan ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving Challan...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Save Delivery Challan</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Strict #nivo-print-root Portal for A4 & 58mm Delivery Challan Print */}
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
              docType="delivery-challan"
              format={printTarget.format}
              storeProfile={userProfile}
              docNumber={printTarget.challan.challan_number}
              docDate={printTarget.challan.challan_date}
              customerName={printTarget.challan.customer_name}
              customerPhone={printTarget.challan.customer_phone}
              customerGstin={printTarget.challan.customer_gstin}
              customerAddress={printTarget.challan.shipping_address}
              purpose={printTarget.challan.purpose}
              vehicleNumber={printTarget.challan.vehicle_number}
              ewayBillNumber={printTarget.challan.eway_bill_number}
              transporterName={printTarget.challan.transporter_name}
              challanStatus={printTarget.challan.status}
              convertedInvoiceNumber={printTarget.challan.converted_invoice_number}
              subtotal={Number(printTarget.challan.subtotal || 0)}
              totalGst={Number(printTarget.challan.total_gst || 0)}
              grandTotal={Number(printTarget.challan.grand_total || 0)}
              items={printTarget.items.map((it) => ({
                name: it.product_name,
                hsn_code: it.hsn_code,
                unit: it.unit,
                qty: Number(it.qty || 0),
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
