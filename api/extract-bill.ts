/**
 * Nivo POS - Purchase Bill Extraction API
 * File: api/extract-bill.ts
 *
 * Serverless API using Groq AI OCR (qwen/qwen3.8-27b / llama-3.3-70b-versatile).
 * Extracts complete item fields (name, hsn_code, quantity, unit, mrp, purchase_rate, discount, gst_rate, category, sub_category)
 * and seller details (seller_name, gstin, phone, address, invoice_number, invoice_date).
 */

export interface ExtractedBillItem {
  name: string;
  item_name: string;
  hsn_code: string;
  billed_qty?: number;
  quantity: number;
  qty: number;
  free_qty?: number;
  total_stock_qty?: number;
  unit: string;
  pcs_per_box?: number;
  mrp: number | null;
  unit_price?: number | null;
  base_unit_price?: number;
  purchase_rate: number;
  purchase_price: number;
  price_without_tax: number;
  price_after_tax: number;
  gross_value?: number;
  taxable_value?: number;
  scheme_discount?: number;
  discount: number;
  discount_percent?: number;
  gst_rate: number;
  category: string;
  sub_category: string;
  amount: number;
  total_amount: number;
  barcode: string;
  selling_price: number | null;
  bill_line_total: number;
  is_struck_through?: boolean;
}

export interface ExtractedBillResponse {
  seller_name: string;
  supplier_name: string;
  gstin: string;
  supplier_gstin: string;
  phone: string;
  supplier_contact: string;
  address: string;
  supplier_address: string;
  supplier_email: string;
  supplier_fssai: string;
  bank_name?: string;
  account_number?: string;
  ifsc_code?: string;
  branch_name?: string;
  bank_branch?: string;
  upi_id?: string;
  invoice_number: string;
  bill_number: string;
  invoice_date: string;
  bill_date: string;
  items: ExtractedBillItem[];
  subtotal: number;
  tax_amount: number;
  total_gst: number;
  cash_discount_percent?: number;
  cash_discount_amount?: number;
  round_off?: number;
  total_amount: number;
  grand_total: number;
}

export const sanitizeHsnCode = (rawHsn: unknown): string => {
  return String(rawHsn || '').replace(/\D/g, '');
};

const extractHeaderHsn = (rawItem: any): string | null => {
  const name = String(rawItem?.name || rawItem?.item_name || '').trim();
  const explicitHsn = sanitizeHsnCode(rawItem?.hsn_code);
  const srNoRaw = rawItem?.sr_no ?? rawItem?.serial_no ?? rawItem?.sno;
  const isSrZero = srNoRaw !== undefined && srNoRaw !== null && Number(srNoRaw) === 0;
  const grossVal = Number(rawItem?.gross_value ?? rawItem?.amount ?? rawItem?.total_amount) || 0;
  const unitPriceVal =
    Number(
      rawItem?.unit_price ??
        rawItem?.purchase_rate ??
        rawItem?.purchase_price ??
        rawItem?.price_without_tax ??
        0
    ) || 0;

  const hsnMatchInName = name.match(/\bHSN(?:\s*Code)?\s*[:\-]?\s*([\d.\s-]{4,})/i);
  const looksLikeHeaderText =
    Boolean(rawItem?.is_hsn_header) ||
    /^(?:sr\.?\s*no\.?\s*0\b.*)?(?:sku\s*description\s*[:\-]?\s*)?hsn(?:\s*code)?\s*[:\-]?\s*[\d.\s-]+$/i.test(
      name
    ) ||
    (isSrZero && Boolean(hsnMatchInName) && grossVal <= 0 && unitPriceVal <= 0);

  if (!looksLikeHeaderText) return null;
  return explicitHsn || sanitizeHsnCode(hsnMatchInName?.[1] || name);
};

export const postProcessExtractedItems = (rawItems: any[]): ExtractedBillItem[] => {
  let carriedHsn = '';
  const result: ExtractedBillItem[] = [];

  for (const rawItem of rawItems || []) {
    const headerHsn = extractHeaderHsn(rawItem);
    if (headerHsn !== null) {
      if (headerHsn) carriedHsn = headerHsn;
      continue;
    }

    const name = String(rawItem?.name || rawItem?.item_name || '').trim();
    if (!name) continue;

    let hsnCode = sanitizeHsnCode(rawItem?.hsn_code);
    if (!hsnCode && carriedHsn) {
      hsnCode = carriedHsn;
    }

    const rawBilledQty = Number(rawItem?.billed_qty ?? rawItem?.quantity ?? rawItem?.qty) || 0;
    const freeQty = Math.max(0, Number(rawItem?.free_qty) || 0);
    const billedQty = rawBilledQty > 0 ? rawBilledQty : 1;
    const totalStockQty = (rawBilledQty > 0 ? rawBilledQty : 0) + freeQty;
    const quantity = billedQty;

    const gstRate = Math.max(0, Number(rawItem?.gst_rate) || 0);
    const discountPercent = Math.max(0, Number(rawItem?.discount_percent) || 0);

    const grossValue = Math.max(
      0,
      Number(rawItem?.gross_value ?? rawItem?.amount ?? rawItem?.total_amount) || 0
    );
    const taxableValue = Math.max(0, Number(rawItem?.taxable_value) || 0);

    let schemeDiscount = Math.abs(
      Number(rawItem?.scheme_discount ?? rawItem?.discount ?? 0) || 0
    );
    if (
      grossValue > 0 &&
      taxableValue > 0 &&
      grossValue >= taxableValue &&
      Math.abs(grossValue - taxableValue - schemeDiscount) <= 0.15
    ) {
      schemeDiscount = Number((grossValue - taxableValue).toFixed(2));
    }

    const explicitUnitPrice = Number(
      rawItem?.unit_price ??
        rawItem?.purchase_rate ??
        rawItem?.price_without_tax ??
        rawItem?.purchase_price
    );
    let purchaseRate = explicitUnitPrice > 0 ? explicitUnitPrice : 0;
    let priceAfterTax = Number(rawItem?.price_after_tax) || 0;
    let amount = grossValue > 0 ? grossValue : Number(rawItem?.amount ?? rawItem?.total_amount) || 0;

    // Missing per-piece rate fallback: gross_value / billed_qty (never dividing Rate/Doz by 12 or including free_qty)
    if (purchaseRate <= 0 && rawBilledQty > 0 && grossValue > 0) {
      purchaseRate = Number((grossValue / rawBilledQty).toFixed(4));
    }

    // Extract MRP strictly: null if missing or not positive number
    let mrp: number | null = null;
    if (
      rawItem?.mrp !== null &&
      rawItem?.mrp !== undefined &&
      rawItem?.mrp !== '' &&
      !isNaN(Number(rawItem.mrp)) &&
      Number(rawItem.mrp) > 0
    ) {
      mrp = Math.round(Number(rawItem.mrp) * 100) / 100;
    } else if (
      rawItem?.selling_price !== null &&
      rawItem?.selling_price !== undefined &&
      rawItem?.selling_price !== '' &&
      !isNaN(Number(rawItem.selling_price)) &&
      Number(rawItem.selling_price) > 0
    ) {
      mrp = Math.round(Number(rawItem.selling_price) * 100) / 100;
    }

    if (purchaseRate > 0 && priceAfterTax <= 0) {
      priceAfterTax = Math.round(purchaseRate * (1 + gstRate / 100) * 100) / 100;
    } else if (priceAfterTax > 0 && purchaseRate <= 0) {
      purchaseRate =
        gstRate > 0
          ? Number((priceAfterTax / (1 + gstRate / 100)).toFixed(4))
          : priceAfterTax;
    }

    if (amount <= 0 && purchaseRate > 0) {
      amount = Math.round(billedQty * purchaseRate * 100) / 100;
    }

    const barcode = String(rawItem?.barcode || '').trim();
    const category = String(rawItem?.category || '').trim();
    const subCategory = String(rawItem?.sub_category || '').trim();
    const unit = String(rawItem?.unit || 'pcs').toLowerCase().trim();

    let pcsPerBox = 1;
    if (
      rawItem?.pcs_per_box !== undefined &&
      rawItem?.pcs_per_box !== null &&
      rawItem?.pcs_per_box !== '' &&
      !isNaN(Number(rawItem.pcs_per_box)) &&
      Number(rawItem.pcs_per_box) > 0
    ) {
      pcsPerBox = Math.max(1, Math.round(Number(rawItem.pcs_per_box)));
    } else {
      const pcsMatch =
        name.match(/(\d+)\s*(?:pcs|pc|units?|pieces?)\b/i) ||
        name.match(/(?:pack|case|box)\s+of\s+(\d+)/i);
      if (pcsMatch) {
        const matchedNum = parseInt(pcsMatch[1], 10);
        if (matchedNum > 1 && matchedNum <= 1000) {
          pcsPerBox = matchedNum;
        }
      }
    }

    const baseUnitPrice = Number(purchaseRate.toFixed(4));
    const roundedAfterTax = Math.round(priceAfterTax * 100) / 100;
    const roundedAmount = Math.round(amount * 100) / 100;
    const finalSchemeDiscount = Math.max(
      schemeDiscount,
      Math.max(0, Number(rawItem?.discount) || 0)
    );
    const resolvedSchemeDiscount = schemeDiscount > 0 ? schemeDiscount : finalSchemeDiscount;

    const rawBillTotal =
      rawItem?.bill_line_total !== undefined &&
      rawItem?.bill_line_total !== null &&
      rawItem?.bill_line_total !== '' &&
      !isNaN(Number(rawItem.bill_line_total))
        ? Number(rawItem.bill_line_total)
        : NaN;
    const billLineTotal = !isNaN(rawBillTotal)
      ? Math.round(rawBillTotal * 100) / 100
      : roundedAmount;

    const isStruckThrough = Boolean(
      rawItem?.is_struck_through === true ||
        rawItem?.is_struck_through === 'true' ||
        rawItem?.is_cut === true ||
        rawItem?.is_cut === 'true'
    );

    result.push({
      name,
      item_name: name,
      hsn_code: hsnCode,
      billed_qty: rawBilledQty > 0 ? rawBilledQty : billedQty,
      quantity,
      qty: quantity,
      free_qty: freeQty,
      total_stock_qty: totalStockQty > 0 ? totalStockQty : billedQty + freeQty,
      unit: unit || 'pcs',
      pcs_per_box: pcsPerBox,
      mrp,
      unit_price: baseUnitPrice > 0 ? baseUnitPrice : null,
      base_unit_price: baseUnitPrice,
      purchase_rate: baseUnitPrice,
      purchase_price: baseUnitPrice,
      price_without_tax: baseUnitPrice,
      price_after_tax: roundedAfterTax,
      gross_value: grossValue > 0 ? Math.round(grossValue * 100) / 100 : roundedAmount,
      taxable_value:
        taxableValue > 0
          ? Math.round(taxableValue * 100) / 100
          : Math.max(0, Math.round((roundedAmount - resolvedSchemeDiscount) * 100) / 100),
      scheme_discount: resolvedSchemeDiscount,
      discount: resolvedSchemeDiscount,
      discount_percent: discountPercent,
      gst_rate: gstRate,
      category,
      sub_category: subCategory,
      amount: roundedAmount,
      total_amount: roundedAmount,
      barcode,
      selling_price: mrp,
      bill_line_total: billLineTotal,
      is_struck_through: isStruckThrough,
    });
  }

  return result;
};

export default async function handler(req: any, res: any) {
  // Set CORS headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      error: 'Method Not Allowed. Purchase bill extraction requires POST.',
    });
  }

  const groqApiKey = process.env.GROQ_API_KEY;
  if (!groqApiKey) {
    return res.status(500).json({
      success: false,
      error: 'Server GROQ_API_KEY is not configured. Please set GROQ_API_KEY.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { image, images, text } = body;
    const buyerStoreName = String(body.store_name || body.business_name || '').trim();
    const buyerStoreGstin = String(body.store_gstin || body.gstin || '').trim();

    const imageList: string[] =
      Array.isArray(images) && images.length > 0
        ? images
        : image
        ? [image]
        : [];

    if (imageList.length === 0 && !text) {
      return res.status(400).json({
        success: false,
        error: 'Either "image"/"images" (base64 data URL) or "text" (bill text) must be provided.',
      });
    }

    const ALLOWED_IMAGE_PREFIXES = [
      'data:image/jpeg;base64,',
      'data:image/png;base64,',
      'data:image/webp;base64,',
    ];
    const MAX_IMAGE_DATA_URL_SIZE = Math.floor(3.8 * 1024 * 1024);

    for (let i = 0; i < imageList.length; i += 1) {
      const imgEntry = imageList[i];
      if (typeof imgEntry !== 'string') {
        return res.status(400).json({
          success: false,
          error: `Image #${i + 1} is invalid. Expected a base64 data URL string.`,
        });
      }
      const trimmedEntry = imgEntry.trim();
      const hasValidPrefix = ALLOWED_IMAGE_PREFIXES.some((prefix) =>
        trimmedEntry.startsWith(prefix)
      );
      if (!hasValidPrefix) {
        return res.status(400).json({
          success: false,
          error: `Image #${i + 1} has an unsupported format. Only JPEG, PNG, or WebP base64 images are accepted by Groq Vision.`,
        });
      }
      if (trimmedEntry.length > MAX_IMAGE_DATA_URL_SIZE) {
        return res.status(400).json({
          success: false,
          error: `Image #${i + 1} exceeds the 3.8 MB limit for AI bill extraction. Please compress or retake the photo.`,
        });
      }
    }

    const systemPrompt = `You are an expert Indian FMCG, Kirana, supermarket, and wholesale B2B invoice extraction engine.
Analyze the provided wholesale purchase bill / tax invoice document and extract complete seller and line item details into strictly valid JSON.
${
  buyerStoreName || buyerStoreGstin
    ? `
CRITICAL BUYER VS. SELLER RULES:
- The buyer / recipient / billed-to party is "${buyerStoreName || 'the store'}"${buyerStoreGstin ? ` (GSTIN: "${buyerStoreGstin}")` : ''}.
- NEVER return the buyer's GSTIN, phone, or address in "supplier_gstin" / "supplier_name" / "seller_name" / "gstin" / "phone" / "address".
- Extract ONLY the seller / distributor / issuer's GSTIN printed at the top of the invoice.
- If the extracted seller GSTIN matches the buyer GSTIN ("${buyerStoreGstin}"), return "" for "gstin".
`
    : ''
}
Exhaustive Line Item Extraction Rules:
- Extract EVERY SINGLE line item row from Serial No. 1 to the final row before the subtotal/grand total.
- NEVER skip, summarize, or merge similar items or different pack sizes (e.g., 25g, 50g, 100g of the same product must each be separate entries).
- Return strictly raw compact JSON with no markdown or extra commentary.

Permanent Indian Wholesale & FMCG Terminology Rules:
- "CS" = Case / Carton.
- "UPC" = Units Per Case. If both CS (cases) and UPC (units per case) are given, determine the actual total item quantity (Cases * UPC or as billed) and ensure the unit purchase rate aligns consistently.
- "Pcs", "Pieces", and "Qty" mean the same thing: item quantity.
- "Rate", "Price", and "Basic Rate" mean the same thing: unit purchase rate before tax.
- Missing Per-Piece Rate Rule: Populate "unit_price" (and "purchase_rate") ONLY when a pre-tax single-piece base rate is explicitly printed. If ONLY "Rate/Doz", "Rate/CS", "Rate/Box", or NO single-piece rate is printed, return "unit_price": null and "purchase_rate": null (NEVER divide Rate/Doz by 12, as distributor dozen rates are often GST-inclusive).
- List Price vs. Net Price rule: When an invoice has both a "List Price" (or "Basic Rate") column, a "Discount %" column, and a discounted "Price" column (e.g., List Price 78.10, Discount 2.00%, Price 76.54), ALWAYS extract the List Price (78.10) as "purchase_rate" and "2.00" as "discount_percent" (and the calculated or printed ₹ line discount in "discount"). NEVER extract the already-discounted price (76.54) alongside the discount, as that causes double discounting.
- Free / Scheme Quantity: If a bill prints quantity as "X+Y" (such as "108+12"), or has a separate "Free" / "Sch" / "Scheme Qty" column, extract "billed_qty" and "quantity" strictly as the paid/billed quantity ONLY (e.g. 108) and "free_qty" separately (e.g. 12, defaulting to 0). NEVER add free_qty into billed_qty.
- HSN Section Header Rule: Distributor invoices often group products under section header rows such as "Sr. No. 0 | SKU Description: HSN: 3306.10.20". NEVER output these HSN header rows as regular product line items (or if emitting them at all, set "is_hsn_header": true with empty/zero qty). Carry the cleaned digits-only HSN forward to all subsequent line items until the next "HSN:" header row appears. Always strip dots, spaces, and non-digit characters from HSN codes (e.g. "3306.10.20" -> "33061020").
- Scheme Discount Precision Rule: Extract "gross_value" (pre-discount, pre-tax gross amount), "taxable_value" (post-discount, pre-tax taxable amount), and "scheme_discount" (positive ₹ amount). If the main table truncates "Sch. Disc." to 1 decimal place (e.g., -98.1) while a "Scheme Discount Details" table below lists the exact 2-decimal figure (-98.14), ALWAYS extract the exact 2-decimal figure (98.14).
- Box/Case-to-Pieces unit conversion rule: When an item's unit is "box", "case", "cs", "pack", "pkt", "jar", "dozen", or "ctn" (or items purchased in cases/boxes/cartons), extract "pcs_per_box" (units per case / pieces per box / pack size count) if printed in a "Pack", "Pkg", "Pack Size", "UPC", or "Units/Case" column, or inside the item name or description (e.g., "64 Pcs" -> 64, "24 Pc" -> 24, "Case of 30" -> 30, "12 Pcs" -> 12, "100 Units" -> 100). Default "pcs_per_box" to 1 if not found or when purchased in individual pieces.
- Crossed-out / Cut Lines rule: If a line item on the invoice has a horizontal pen/pencil strike-through or cut line across it, STILL extract the item, quantity, rate, GST%, and amount accurately, and set "is_struck_through": true (otherwise false).

Extract top-level seller details:
- "seller_name": Issuer / distributor / seller company name (NOT the customer or consignee).
- "gstin": 15-character GSTIN of the seller (e.g. "27AABCM9876Q1Z8"). Return "" if not printed.
- "phone": Seller contact phone / mobile number. Return "" if not printed.
- "address": Seller warehouse or registered business address. Return "" if not printed.
- "email": Seller email if printed, else "".
- "fssai": 14-digit FSSAI license if printed, else "".
- "invoice_number": Tax invoice number, bill number, or challan number. Return "" if not printed.
- "invoice_date": Invoice date formatted in YYYY-MM-DD. Convert from DD/MM/YYYY or DD-MM-YYYY if needed.
- "bank_name": Seller bank name (e.g. "State Bank of India", "HDFC Bank", "ICICI Bank") if printed in footer or bank details section, else "".
- "account_number": Seller bank account number if printed, else "".
- "ifsc_code": 11-character bank IFSC code (e.g. "SBIN0001234") if printed, else "".
- "branch_name": Seller bank branch name or city if printed, else "".
- "upi_id": Seller UPI / VPA ID (e.g. "store@okaxis", "9876543210@ybl") if printed in payment/QR/footer section, else "".

Extract bill-level financial adjustments & totals:
- "subtotal": Taxable amount before GST.
- "tax_amount": Total GST amount.
- "cash_discount_percent": Cash discount % for the whole bill (e.g. 2, 0). Default 0.
- "cash_discount_amount": Cash discount amount in ₹ for the whole bill (e.g. 30.93, 0). Default 0.
- "round_off": Round off amount in ₹ (can be positive or negative, e.g. -0.20, +0.35, -0.25). Default 0.
- "grand_total": Final invoice grand total after discounts, taxes, and round off.

Extract every product line item in "items":
- "name": Full brand and product name (e.g. "Fortune Sunlite Refined Sunflower Oil 1L Pouch", "Amul Butter 500g", "Tata Salt 1kg", "Surf Excel Easy Wash 1kg").
- "hsn_code": Digits-only 4 to 8 digit HSN/SAC code (dots/spaces stripped, e.g. "33061020", "96032100"). Inherit from preceding "HSN:" section header row if omitted on the item row. Return "" if not printed.
- "billed_qty": Numeric paid/billed quantity (e.g. 10, 24, 50, 108) EXCLUDING free quantity.
- "quantity": Same numeric value as "billed_qty". Minimum 1. If printed as "X+Y", this is X.
- "free_qty": Numeric free or scheme quantity (e.g. 12, 0). If printed as "X+Y", this is Y. Default 0.
- "unit": Unit of measurement (e.g. "box", "case", "cs", "pack", "pkt", "jar", "dozen", "ctn", "pcs", "kg", "ltr", "gm", "pouch", "bottle", "tin"). Default "pcs". If billed in boxes or cases, retain "box" or "case" as the unit.
- "pcs_per_box": Integer count of individual pieces inside 1 box, case, or pack (e.g. 12, 24, 30, 64). Extracted from Pack/UPC column or product name (e.g. "64 Pcs" -> 64, "24 Pc" -> 24). Default 1.
- "mrp": Numeric Maximum Retail Price (MRP) printed on the bill in an MRP column. If NO explicit MRP column or printed MRP exists, return null.
- "unit_price": Pre-tax single-piece base rate if explicitly printed. Return null if only Rate/Doz, Rate/CS, or no single-piece rate is printed (never divide Rate/Doz by 12).
- "purchase_rate": Same as "unit_price" (or null if no single-piece pre-tax rate is printed).
- "gross_value": Gross pre-discount, pre-tax line value in ₹ (0 if unavailable).
- "taxable_value": Post-discount taxable line value before GST in ₹ (0 if unavailable).
- "scheme_discount": Positive ₹ scheme discount (prefer exact 2-decimal figure from Scheme Discount Details table if main table truncates to 1 decimal). Default 0.
- "discount": Total line discount in ₹ (including scheme_discount). Default 0.
- "discount_percent": Line discount percentage if printed (e.g. 2.0, 5.0). Default 0.
- "bill_line_total": The exact printed line total / net amount for this item row as printed on the invoice.
- "gst_rate": Combined GST percentage (CGST + SGST or IGST %, e.g. 0, 5, 12, 18, 28).
- "category": Inferred FMCG / Kirana category:
  - "Groceries & Staples" (e.g. Atta, Rice, Dal, Pulses, Spices, Sugar, Salt)
  - "Edible Oils & Ghee" (e.g. Cooking oils, Mustard oil, Sunflower oil, Desi Ghee)
  - "Dairy, Bakery & Eggs" (e.g. Milk, Curd, Butter, Paneer, Cheese, Bread, Eggs)
  - "Beverages & Tea" (e.g. Tea, Coffee, Juices, Cold Drinks, Syrups)
  - "Snacks & Confectionery" (e.g. Biscuits, Namkeen, Chips, Noodles, Chocolates)
  - "Personal Care" (e.g. Soaps, Shampoo, Toothpaste, Creams, Deodorants)
  - "Cleaning & Household" (e.g. Detergent, Dishwash, Surface cleaner, Mosquito repellent)
  - "Packaged & Instant Food" (e.g. Ketchups, Jams, Pickles, Ready to eat)
  - "Other Retail Goods"
- "sub_category": Inferred specific sub-category (e.g. "Butter", "Lassi", "Fresh Cream", "Atta & Flours", "Refined Sunflower Oil", "Biscuits & Cookies", "Tea & Chai Patti", "Detergent Powder & Bars", "Toothpaste & Oral Care").
- "barcode": Barcode / EAN-13 if explicitly printed on the bill, else "".

Output schema strictly as valid JSON:
{
  "seller_name": "...",
  "gstin": "...",
  "phone": "...",
  "address": "...",
  "email": "...",
  "fssai": "...",
  "bank_name": "...",
  "account_number": "...",
  "ifsc_code": "...",
  "branch_name": "...",
  "upi_id": "...",
  "invoice_number": "...",
  "invoice_date": "YYYY-MM-DD",
  "items": [
    {
      "name": "...",
      "hsn_code": "...",
      "billed_qty": 1,
      "quantity": 1,
      "free_qty": 0,
      "unit": "pcs",
      "pcs_per_box": 1,
      "mrp": null,
      "unit_price": null,
      "purchase_rate": null,
      "gross_value": 0.0,
      "taxable_value": 0.0,
      "scheme_discount": 0.0,
      "discount": 0.0,
      "discount_percent": 0.0,
      "bill_line_total": 0.0,
      "gst_rate": 0,
      "category": "...",
      "sub_category": "...",
      "barcode": "",
      "is_struck_through": false
    }
  ],
  "subtotal": 0.0,
  "tax_amount": 0.0,
  "cash_discount_percent": 0.0,
  "cash_discount_amount": 0.0,
  "round_off": 0.0,
  "total_amount": 0.0,
  "grand_total": 0.0
}`;

    let groqPayload: any;

    if (imageList.length > 0) {
      // Vision Model: qwen/qwen3.8-27b (supporting up to 4 pages/images)
      const userContent: any[] = [
        {
          type: 'text',
          text: 'Extract complete seller details and EVERY SINGLE line item row from Serial No. 1 to the final row before the subtotal/grand total. NEVER skip, summarize, or merge similar items or different pack sizes (e.g., 25g, 50g, 100g of the same product must each be separate entries). Return strictly raw compact JSON with no markdown or extra commentary.',
        },
      ];

      for (const img of imageList.slice(0, 4)) {
        const imageUrl = img.startsWith('data:') ? img : `data:image/jpeg;base64,${img}`;
        userContent.push({
          type: 'image_url',
          image_url: { url: imageUrl },
        });
      }

      groqPayload = {
        model: 'qwen/qwen3.8-27b',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
        temperature: 0.0,
        max_tokens: 8192,
        response_format: { type: 'json_object' },
      };
    } else {
      // Text Model: llama-3.3-70b-versatile
      groqPayload = {
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `Extract complete seller details and EVERY SINGLE line item row from Serial No. 1 to the final row before the subtotal/grand total. NEVER skip, summarize, or merge similar items or different pack sizes. Return strictly raw compact JSON:\n\n${text}`,
          },
        ],
        temperature: 0.0,
        max_tokens: 8192,
        response_format: { type: 'json_object' },
      };
    }

    const groqResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqApiKey}`,
      },
      body: JSON.stringify(groqPayload),
    });

    if (!groqResponse.ok) {
      const errText = await groqResponse.text();
      let groqErrorMessage = errText;
      try {
        const parsedErr = JSON.parse(errText);
        if (parsedErr?.error?.message) {
          groqErrorMessage = String(parsedErr.error.message);
        } else if (parsedErr?.message) {
          groqErrorMessage = String(parsedErr.message);
        }
      } catch {
        // Keep raw errText when non-JSON
      }
      console.error('[Groq API Error]:', groqResponse.status, groqErrorMessage, errText);
      return res.status(groqResponse.status).json({
        success: false,
        status: groqResponse.status,
        error: `Groq OCR failed (${groqResponse.status}): ${groqErrorMessage}`,
      });
    }

    const completion = await groqResponse.json();
    const rawContent = completion.choices?.[0]?.message?.content;

    if (!rawContent) {
      return res.status(500).json({
        success: false,
        error: 'No text returned from Groq OCR model.',
      });
    }

    // Clean JSON markdown wrapping if present
    const cleanedJson = rawContent
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const parsed: any = JSON.parse(cleanedJson);

    // Sanitize items, apply HSN section inheritance, base rate fallback, and scheme discount reconciliation
    const sanitizedItems: ExtractedBillItem[] = postProcessExtractedItems(parsed.items || []);

    const subtotal =
      Number(parsed.subtotal) ||
      sanitizedItems.reduce((acc, i) => acc + i.purchase_rate * i.quantity, 0);

    const totalGst =
      Number(parsed.tax_amount ?? parsed.total_gst) ||
      sanitizedItems.reduce(
        (acc, i) => acc + (i.purchase_rate * i.quantity * i.gst_rate) / 100,
        0
      );

    const totalAmount =
      Number(parsed.total_amount) || subtotal + totalGst;

    const cashDiscountPercent = Math.max(0, Number(parsed.cash_discount_percent) || 0);
    const cashDiscountAmount = Math.max(0, Number(parsed.cash_discount_amount) || 0);
    const roundOff = Number(parsed.round_off) || 0;
    const grandTotal =
      Number(parsed.grand_total) ||
      Math.round((totalAmount - cashDiscountAmount + roundOff) * 100) / 100;

    let sellerName = String(parsed.seller_name ?? parsed.supplier_name ?? '').trim();
    let gstin = String(parsed.gstin ?? parsed.supplier_gstin ?? '').trim();

    if (buyerStoreGstin && gstin.toLowerCase() === buyerStoreGstin.toLowerCase()) {
      gstin = '';
    }
    if (buyerStoreName && sellerName.toLowerCase() === buyerStoreName.toLowerCase()) {
      sellerName = '';
    }
    const phone = String(parsed.phone ?? parsed.supplier_contact ?? '').trim();
    const address = String(parsed.address ?? parsed.supplier_address ?? '').trim();
    const email = String(parsed.email ?? parsed.supplier_email ?? '').trim();
    const fssai = String(parsed.fssai ?? parsed.supplier_fssai ?? '').trim();
    const bankName = String(parsed.bank_name ?? '').trim();
    const accountNumber = String(parsed.account_number ?? '').trim();
    const ifscCode = String(parsed.ifsc_code ?? '').trim().toUpperCase();
    const branchName = String(parsed.branch_name ?? parsed.bank_branch ?? '').trim();
    const upiId = String(parsed.upi_id ?? parsed.upi ?? '').trim();
    const invoiceNumber = String(parsed.invoice_number ?? parsed.bill_number ?? '').trim();
    const invoiceDate = String(parsed.invoice_date ?? parsed.bill_date ?? '').trim();

    const responseData: ExtractedBillResponse = {
      seller_name: sellerName,
      supplier_name: sellerName,
      gstin,
      supplier_gstin: gstin,
      phone,
      supplier_contact: phone,
      address,
      supplier_address: address,
      supplier_email: email,
      supplier_fssai: fssai,
      bank_name: bankName,
      account_number: accountNumber,
      ifsc_code: ifscCode,
      branch_name: branchName,
      bank_branch: branchName,
      upi_id: upiId,
      invoice_number: invoiceNumber,
      bill_number: invoiceNumber,
      invoice_date: invoiceDate,
      bill_date: invoiceDate,
      items: sanitizedItems,
      subtotal: Math.round(subtotal * 100) / 100,
      tax_amount: Math.round(totalGst * 100) / 100,
      total_gst: Math.round(totalGst * 100) / 100,
      cash_discount_percent: cashDiscountPercent,
      cash_discount_amount: cashDiscountAmount,
      round_off: roundOff,
      total_amount: Math.round(totalAmount * 100) / 100,
      grand_total: Math.round(grandTotal * 100) / 100,
    };

    return res.status(200).json({
      success: true,
      data: responseData,
    });
  } catch (error: any) {
    console.error('[extract-bill Exception]:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to extract purchase bill with Groq OCR',
    });
  }
}
