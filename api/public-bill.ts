/**
 * Nivo POS - Public Invoice Receipt Lookup Endpoint
 * File: api/public-bill.ts
 *
 * Fetches a single invoice and its line items for public customer receipt links
 * (/bill/:invoiceId) using SUPABASE_SERVICE_ROLE_KEY so shared receipt URLs work
 * cleanly without requiring store owner authentication.
 */

import { createClient } from '@supabase/supabase-js';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed. Use GET.' });
  }

  const invoiceId = String(req.query?.invoiceId || req.query?.id || '').trim();
  if (!invoiceId) {
    return res.status(400).json({ success: false, error: 'Missing invoiceId parameter.' });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      success: false,
      error: 'Server Supabase configuration missing.',
    });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: invoice, error: invErr } = await supabaseAdmin
      .from('invoices')
      .select('*')
      .eq('id', invoiceId)
      .maybeSingle();

    if (invErr) {
      return res.status(500).json({ success: false, error: invErr.message });
    }
    if (!invoice) {
      return res.status(404).json({ success: false, error: 'Invoice not found.' });
    }

    const [{ data: items }, { data: storeProfile }, { data: storeProducts }] = await Promise.all([
      supabaseAdmin
        .from('invoice_items')
        .select('*')
        .eq('invoice_id', invoice.id)
        .eq('store_id', invoice.store_id),
      supabaseAdmin
        .from('store_profiles')
        .select(
          'id, business_name, store_name, city, gstin, store_address, phone, upi_id, logo_url, bank_accounts'
        )
        .eq('id', invoice.store_id)
        .maybeSingle(),
      supabaseAdmin
        .from('products')
        .select('id, name, barcode, hsn_code, mrp')
        .eq('store_id', invoice.store_id),
    ]);

    const rawItems =
      items && items.length > 0
        ? items
        : Array.isArray(invoice.items_json)
        ? invoice.items_json
        : [];

    const lookupList = storeProducts || [];
    const enrichedItems = rawItems.map((it: any) => {
      const hasHsn = Boolean((it.hsn_code || it.hsn || '').toString().trim());
      const hasMrp = it.mrp != null && Number(it.mrp) > 0;
      if (hasHsn && hasMrp) return it;
      const itemName = (it.product_name || it.name || '').toString().trim().toLowerCase();
      const matched = lookupList.find(
        (p: any) =>
          (it.product_id && p.id === it.product_id) ||
          (it.barcode &&
            p.barcode &&
            p.barcode.trim().toLowerCase() === String(it.barcode).trim().toLowerCase()) ||
          (itemName && p.name && p.name.trim().toLowerCase() === itemName)
      );
      return {
        ...it,
        hsn_code: hasHsn ? it.hsn_code || it.hsn : matched?.hsn_code || null,
        mrp: hasMrp ? it.mrp : matched?.mrp ?? it.mrp,
      };
    });

    return res.status(200).json({
      success: true,
      invoice,
      items: enrichedItems,
      storeProfile: storeProfile || null,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to load public receipt.',
    });
  }
}
