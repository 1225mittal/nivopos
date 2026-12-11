export interface NormalizedInvoiceItem {
  name: string;
  hsn: string;
  qty: number;
  unit: string;
  mrp: number;
  displayRate: number;      // Matches across both 58mm Thermal & A4 Tax Invoice
  gstRate: number;
  taxableAmount: number;
  includedGst: number;
  lineTotal: number;
}

export interface ProductHsnLookup {
  id?: string;
  name?: string;
  barcode?: string | null;
  hsn_code?: string | null;
  hsn?: string | null;
  mrp?: number | string | null;
}

export function formatCleanStoreAddress(
  rawAddress?: string | null,
  city?: string | null,
  state?: string | null
): string {
  const base = (rawAddress || '').trim().replace(/,+$/, '');
  if (!base) return [city, state].filter(Boolean).join(', ');
  // Strip duplicate trailing city/state segments (e.g., "...Ghaziabad, 201012, U.P, Ghaziabad, U.P")
  const parts = base.split(',').map((p) => p.trim()).filter(Boolean);
  const deduped: string[] = [];
  for (const part of parts) {
    const lower = part.toLowerCase();
    const alreadyPresent = deduped.some(
      (existing) => existing.toLowerCase() === lower || existing.toLowerCase().includes(lower)
    );
    if (!alreadyPresent || deduped.length < 3) {
      deduped.push(part);
    }
  }
  return deduped.join(', ');
}

/**
 * Combines store_address and city without duplicating city when store_address already
 * contains it, then cleans duplicate trailing segments via formatCleanStoreAddress.
 */
export function buildCleanStoreAddressFromProfile(
  rawAddress?: string | null,
  city?: string | null,
  state?: string | null
): string {
  const addr = (rawAddress || '').trim().replace(/,+$/, '');
  const cleanCity = (city || '').trim();
  const cleanState = (state || '').trim();

  if (!addr) {
    return formatCleanStoreAddress('', cleanCity, cleanState);
  }

  let combined = addr;
  if (cleanCity && !addr.toLowerCase().includes(cleanCity.toLowerCase())) {
    combined = `${combined}, ${cleanCity}`;
  }
  if (cleanState && !combined.toLowerCase().includes(cleanState.toLowerCase())) {
    combined = `${combined}, ${cleanState}`;
  }

  return formatCleanStoreAddress(combined, cleanCity, cleanState);
}

/**
 * Returns Indian GST Place of Supply (e.g. '09-UP') derived from the first two digits
 * of GSTIN, state name, or city, defaulting to '09-UP' per GST Rule 46.
 */
export function getPlaceOfSupply(gstin?: string | null, stateOrCity?: string | null): string {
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
}

export function formatNormalizedPaymentMode(rawPaymentMode?: string | null): string {
  const cleaned = (rawPaymentMode || 'Cash').toString().trim();
  const stripped = cleaned.replace(/\s*\([^)]*\)\s*/g, '').trim();
  if (/^upi/i.test(stripped)) return 'UPI';
  if (/^cash$/i.test(stripped)) return 'Cash';
  if (/^card/i.test(stripped)) return 'Card';
  if (/udhar/i.test(stripped)) return 'Udhar';
  return stripped || 'Cash';
}

export function normalizeInvoiceForDisplay(
  sale: any,
  rawItems: any[],
  productsLookup?: ProductHsnLookup[],
  storeGstin?: string | null
) {
  // Default historical bills (where tax_mode / is_tax_inclusive is null/undefined) to Tax-Inclusive
  const isTaxInclusive =
    sale?.tax_mode !== 'exclusive' && sale?.is_tax_inclusive !== false;

  const sourceItems =
    rawItems && rawItems.length > 0
      ? rawItems
      : Array.isArray(sale?.items_json)
      ? sale.items_json
      : Array.isArray(sale?.invoice_items)
      ? sale.invoice_items
      : [];

  const items: NormalizedInvoiceItem[] = sourceItems.map((item: any) => {
    const itemName = item.product_name || item.name || 'Item';
    const qty = Number(item.quantity ?? item.qty ?? 1) || 1;
    const gstRate = Number(item.gst_rate ?? item.gst_percent ?? item.tax_rate ?? 0);
    const lineTotal = Number(item.total ?? item.line_total ?? item.amount ?? 0);
    const rawUnit = Number(item.unit_price ?? item.price ?? item.rate ?? 0);

    let productMatch: ProductHsnLookup | undefined;
    if (productsLookup && productsLookup.length > 0) {
      productMatch = productsLookup.find(
        (p) =>
          (item.product_id && p.id === item.product_id) ||
          (item.barcode &&
            p.barcode &&
            p.barcode.trim().toLowerCase() === String(item.barcode).trim().toLowerCase()) ||
          (itemName &&
            p.name &&
            p.name.trim().toLowerCase() === String(itemName).trim().toLowerCase())
      );
    }

    const mrp = Number(item.mrp ?? 0) > 0
      ? Number(item.mrp)
      : Number(productMatch?.mrp ?? 0);
    const resolvedHsn = (
      item.hsn_code ||
      item.hsn ||
      productMatch?.hsn_code ||
      productMatch?.hsn ||
      ''
    )
      .toString()
      .trim();

    let displayRate = 0;
    let taxableAmount = 0;
    let finalLineTotal = 0;

    if (isTaxInclusive) {
      displayRate =
        lineTotal > 0 && qty > 0
          ? Number((lineTotal / qty).toFixed(2))
          : Number((rawUnit * (1 + gstRate / 100)).toFixed(2));
      finalLineTotal =
        lineTotal > 0
          ? Number(lineTotal.toFixed(2))
          : Number((displayRate * qty).toFixed(2));
      taxableAmount =
        item.taxable_amount != null && Number(item.taxable_amount) > 0
          ? Number(Number(item.taxable_amount).toFixed(2))
          : Number((finalLineTotal / (1 + gstRate / 100)).toFixed(2));
    } else {
      displayRate =
        rawUnit > 0
          ? Number(rawUnit.toFixed(2))
          : Number(((lineTotal / qty) / (1 + gstRate / 100)).toFixed(2));
      taxableAmount =
        item.taxable_amount != null && Number(item.taxable_amount) > 0
          ? Number(Number(item.taxable_amount).toFixed(2))
          : Number((displayRate * qty).toFixed(2));
      finalLineTotal =
        lineTotal > 0
          ? Number(lineTotal.toFixed(2))
          : Number((taxableAmount * (1 + gstRate / 100)).toFixed(2));
    }

    const includedGst =
      gstRate > 0
        ? Number((finalLineTotal - finalLineTotal / (1 + gstRate / 100)).toFixed(2))
        : 0;

    return {
      name: itemName,
      hsn: resolvedHsn || '-',
      qty,
      unit: (item.unit || 'pcs').toString().trim(),
      mrp: mrp > 0 ? mrp : displayRate,
      displayRate,
      gstRate,
      taxableAmount,
      includedGst,
      lineTotal: finalLineTotal,
    };
  });

  const totalIncludedGst = Number(
    items.reduce((sum, it) => sum + it.includedGst, 0).toFixed(2)
  );

  const sellerGstin = (storeGstin || sale?.store_gstin || '').toString().trim();
  const buyerGstin = (
    sale?.customer_gstin ||
    sale?.buyer_gstin ||
    sale?.gstin ||
    ''
  )
    .toString()
    .trim();
  const sellerStateCode = sellerGstin.slice(0, 2);
  const buyerStateCode = buyerGstin.slice(0, 2);
  const isInterState = Boolean(
    buyerGstin &&
      sellerStateCode.length === 2 &&
      buyerStateCode.length === 2 &&
      sellerStateCode !== buyerStateCode
  );

  const includedCgst = isInterState
    ? 0
    : Number((totalIncludedGst / 2).toFixed(2));
  const includedSgst = isInterState
    ? 0
    : Number((totalIncludedGst - includedCgst).toFixed(2));
  const includedIgst = isInterState ? totalIncludedGst : 0;

  const paymentMode = (
    sale?.payment_mode ||
    sale?.payment_method ||
    sale?.payment_type ||
    'Cash'
  ).toString();
  const vehicleNumber = (sale?.vehicle_number || sale?.vehicle_no || '').toString().trim();
  const ewayBillNumber = (
    sale?.eway_bill_number ||
    sale?.eway_bill_no ||
    sale?.eway_no ||
    ''
  )
    .toString()
    .trim();

  return {
    isTaxInclusive,
    isInterState,
    items,
    totalIncludedGst,
    includedCgst,
    includedSgst,
    includedIgst,
    paymentMode,
    vehicleNumber,
    ewayBillNumber,
  };
}
