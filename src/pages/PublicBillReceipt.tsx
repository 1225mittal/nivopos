import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams, Link } from 'react-router-dom';
import { Printer, Receipt, FileText, Loader2, AlertCircle, Store } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Invoice, InvoiceItem, StoreProfile } from '../types';
import { ThermalReceipt } from '../components/ThermalReceipt';
import { A4TaxInvoice } from '../components/A4TaxInvoice';

export const PublicBillReceipt: React.FC = () => {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [storeProfile, setStoreProfile] = useState<StoreProfile | null>(null);
  const [format, setFormat] = useState<'a4' | 'thermal'>('a4');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadBill = async () => {
      if (!invoiceId) {
        setError('Invalid bill URL.');
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        // Primary: fetch via serverless public-bill endpoint
        const res = await fetch(`/api/public-bill?invoiceId=${encodeURIComponent(invoiceId)}`);
        if (res.ok) {
          const json = await res.json();
          if (active && json?.success && json.invoice) {
            setInvoice(json.invoice);
            setItems(json.items || []);
            setStoreProfile(json.storeProfile || null);
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fallback to direct Supabase read if authenticated/public policy permits
      }

      try {
        const { data: inv, error: invErr } = await supabase
          .from('invoices')
          .select('*')
          .eq('id', invoiceId)
          .maybeSingle();

        if (invErr || !inv) {
          throw new Error(invErr?.message || 'Bill not found or link expired.');
        }

        const [{ data: lineItems }, { data: profile }] = await Promise.all([
          supabase.from('invoice_items').select('*').eq('invoice_id', inv.id),
          supabase
            .from('store_profiles')
            .select('id, business_name, store_name, city, gstin, store_address, phone, upi_id, logo_url, bank_accounts')
            .eq('id', inv.store_id)
            .maybeSingle(),
        ]);

        if (!active) return;
        const resolvedItems =
          lineItems && lineItems.length > 0
            ? lineItems
            : Array.isArray(inv.items_json)
            ? inv.items_json
            : [];
        setInvoice(inv);
        setItems(resolvedItems);
        setStoreProfile(profile || null);
      } catch (err: any) {
        if (!active) return;
        setError(err?.message || 'Could not load digital receipt.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadBill();
    return () => {
      active = false;
    };
  }, [invoiceId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6 text-slate-600 text-xs">
        <Loader2 className="w-5 h-5 animate-spin text-[#4338CA] mr-2" />
        <span>Loading digital receipt...</span>
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-[#E11D48] flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-base font-bold text-[#0F172A]">Receipt Not Found</h1>
            <p className="text-xs text-[#64748B] mt-1">
              {error || 'This invoice link is invalid or no longer available.'}
            </p>
          </div>
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold"
          >
            <Store className="w-3.5 h-3.5" />
            <span>Go to Nivo POS</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-[#0F172A] p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="no-print bg-white border border-slate-200 rounded-2xl p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 text-[#4338CA] flex items-center justify-center shrink-0">
              <Receipt className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0F172A] truncate">
                {storeProfile?.store_name || storeProfile?.business_name || 'Nivo POS Tax Invoice'}
              </p>
              <p className="text-[11px] text-[#64748B] font-mono truncate">
                Bill #{invoice.bill_number || invoice.invoice_number}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => setFormat('a4')}
                className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 ${
                  format === 'a4' ? 'bg-white text-[#4338CA] shadow-2xs' : 'text-slate-600'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>A4 Invoice</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat('thermal')}
                className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 ${
                  format === 'thermal' ? 'bg-white text-[#4338CA] shadow-2xs' : 'text-slate-600'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>58mm Slip</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm overflow-x-auto flex justify-center">
          {format === 'a4' ? (
            <A4TaxInvoice storeProfile={storeProfile} invoice={invoice} items={items} />
          ) : (
            <div className="w-full max-w-[280px] mx-auto bg-white p-3 rounded-xl shadow-xs border border-slate-200">
              <ThermalReceipt storeProfile={storeProfile} invoice={invoice} items={items} />
            </div>
          )}
        </div>
      </div>

      {/* Single Dedicated React Portal Print Container (#nivo-print-root) directly under document.body */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div id="nivo-print-root">
            <style>
              {format === 'a4'
                ? `@page { size: A4 portrait; margin: 0; }`
                : `@page { size: 58mm auto; margin: 0; }`}
            </style>
            {format === 'a4' ? (
              <A4TaxInvoice storeProfile={storeProfile} invoice={invoice} items={items} />
            ) : (
              <ThermalReceipt storeProfile={storeProfile} invoice={invoice} items={items} />
            )}
          </div>,
          document.body
        )}
    </div>
  );
};

export default PublicBillReceipt;
