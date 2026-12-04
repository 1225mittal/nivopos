import { storeDb as supabase } from '../lib/storeDb';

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

/**
 * Returns Indian GST Place of Supply (e.g. '09-UP') from GSTIN or city/state string.
 */
export const getPlaceOfSupply = (gstin?: string | null, stateOrCity?: string | null): string => {
  if (gstin && gstin.trim().length >= 2) {
    const code = gstin.trim().slice(0, 2);
    if (STATE_CODES[code]) return STATE_CODES[code];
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
};

/**
 * Converts INR amounts into Indian numbering system words (Crore / Lakh / Thousand).
 */
export function numberToWordsIndian(num: number): string {
  if (isNaN(num) || num < 0) return '';
  if (num === 0) return 'Zero Rupees Only';

  const a = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const convertTwoDigits = (n: number): string => {
    if (n < 20) return a[n];
    const tens = b[Math.floor(n / 10)];
    const units = a[n % 10];
    return units ? `${tens} ${units}` : tens;
  };

  const convertThreeDigits = (n: number): string => {
    const hundred = Math.floor(n / 100);
    const rest = n % 100;
    if (hundred === 0) return convertTwoDigits(rest);
    const hundredStr = `${a[hundred]} Hundred`;
    return rest === 0 ? hundredStr : `${hundredStr} ${convertTwoDigits(rest)}`;
  };

  const integerPart = Math.floor(num);
  const decimalPart = Math.round((num - integerPart) * 100);

  let str = '';
  const crore = Math.floor(integerPart / 10000000);
  const lakh = Math.floor((integerPart % 10000000) / 100000);
  const thousand = Math.floor((integerPart % 100000) / 1000);
  const remainder = integerPart % 1000;

  if (crore > 0) str += `${convertThreeDigits(crore)} Crore `;
  if (lakh > 0) str += `${convertTwoDigits(lakh)} Lakh `;
  if (thousand > 0) str += `${convertTwoDigits(thousand)} Thousand `;
  if (remainder > 0) str += `${convertThreeDigits(remainder)} `;

  str = (str.trim() || 'Zero') + ' Rupees';
  if (decimalPart > 0) {
    str += ` and ${convertTwoDigits(decimalPart)} Paise`;
  }
  return str + ' Only';
}

export const getTodayLocalDate = (): string => {
  const d = new Date();
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 10);
};

export const formatDisplayDate = (rawDateStr?: string | null): string => {
  if (!rawDateStr) return '—';
  let dt: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDateStr)) {
    const [y, m, d] = rawDateStr.split('-').map(Number);
    dt = new Date(y, m - 1, d);
  } else {
    dt = new Date(rawDateStr);
  }
  if (isNaN(dt.getTime())) return rawDateStr;
  return dt
    .toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
    .replace(/ /g, '-');
};

export const getIndianFinancialYear = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1..12
  const fyStart = month >= 4 ? year : year - 1;
  const fyEndShort = String((fyStart + 1) % 100).padStart(2, '0');
  return `${fyStart}-${fyEndShort}`;
};

export const getNextDocSequence = (
  existingNumbers: string[],
  prefix: string // e.g. 'CN/2026-27/' or 'DC/2026-27/'
): string => {
  let maxSeq = 0;
  for (const numStr of existingNumbers) {
    const match = String(numStr || '').match(/(\d+)$/);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (!isNaN(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  const next = String(maxSeq + 1).padStart(4, '0');
  return `${prefix}${next}`;
};

/**
 * Safely adjusts public.products.stock_qty strictly scoped by store_id.
 * Positive delta increments stock (Credit Note restock); negative delta deducts stock (Delivery Challan / Invoice).
 */
export const adjustProductStockQty = async (
  storeId: string,
  productId: string,
  delta: number
): Promise<void> => {
  if (!storeId || !productId || !delta) return;

  const { data: prodRow, error: fetchErr } = await supabase
    .from('products')
    .select('id, stock_qty')
    .eq('id', productId)
    .eq('store_id', storeId)
    .maybeSingle();

  if (fetchErr || !prodRow) return;

  const currentQty = Number((prodRow as any).stock_qty ?? 0) || 0;
  const nextQty = Math.max(0, Math.round((currentQty + delta) * 1000) / 1000);

  await supabase
    .from('products')
    .update({ stock_qty: nextQty })
    .eq('id', productId)
    .eq('store_id', storeId);
};
