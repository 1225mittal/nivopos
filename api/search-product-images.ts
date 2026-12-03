/**
 * Nivo POS - Indian Quick-Commerce & E-Commerce Product Image Search API
 * File: api/search-product-images.ts
 *
 * Searches high-resolution studio packshots across Indian quick-commerce & retail sites
 * (Blinkit, Zepto, BigBasket, JioMart, Amazon.in, Flipkart, 1mg) via Serper Google Images API.
 * Includes an automatic broad white-background fallback when primary results < 3 usable images.
 */

export interface ProductImageCandidate {
  title: string;
  imageUrl: string;
  thumbnailUrl: string;
  width: number | null;
  height: number | null;
  source: string;
  domain: string;
}

const PRIORITY_RETAIL_KEYWORDS = [
  'bigbasket',
  'bbassets',
  'blinkit',
  'grofers',
  'zepto',
  'jiomart',
  'amazon',
  'flipkart',
  '1mg',
];

const QUICK_COMMERCE_SITES =
  '(site:blinkit.com OR site:zeptonow.com OR site:bigbasket.com OR site:jiomart.com OR site:amazon.in OR site:flipkart.com OR site:1mg.com)';

const extractDomain = (primaryUrl?: string, fallbackUrl?: string, fallbackSource?: string): string => {
  for (const candidate of [primaryUrl, fallbackUrl]) {
    if (!candidate) continue;
    try {
      const host = new URL(candidate).hostname.replace(/^www\./i, '').toLowerCase();
      if (host) return host;
    } catch {
      // Ignore invalid URL parse
    }
  }
  return String(fallbackSource || 'web').toLowerCase().trim();
};

const isPriorityRetailCandidate = (c: ProductImageCandidate): boolean => {
  const haystack = `${c.domain} ${c.imageUrl} ${c.source}`.toLowerCase();
  return PRIORITY_RETAIL_KEYWORDS.some((kw) => haystack.includes(kw));
};

const parseDimension = (val: unknown): number | null => {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
  const num = Number(val);
  if (Number.isFinite(num) && num > 0) return Math.round(num);
  return null;
};

interface SerperCallResult {
  items: ProductImageCandidate[];
  quotaExhausted: boolean;
}

async function querySerperImages(
  serperApiKey: string,
  q: string
): Promise<SerperCallResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch('https://google.serper.dev/images', {
      method: 'POST',
      headers: {
        'X-API-KEY': serperApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        q,
        gl: 'in',
        hl: 'en',
        num: 10,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const lowerErr = errText.toLowerCase();
      const quotaExhausted =
        response.status === 402 ||
        response.status === 403 ||
        response.status === 429 ||
        lowerErr.includes('credit') ||
        lowerErr.includes('quota') ||
        lowerErr.includes('limit') ||
        lowerErr.includes('exhaust');
      console.error('[search-product-images] Serper API error:', response.status, errText);
      return { items: [], quotaExhausted };
    }

    const data: any = await response.json();
    const rawImages: any[] = Array.isArray(data?.images) ? data.images : [];

    const mapped: ProductImageCandidate[] = [];
    for (const item of rawImages) {
      const imageUrl = String(item?.imageUrl || '').trim();
      if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) continue;

      const width = parseDimension(item?.imageWidth);
      const height = parseDimension(item?.imageHeight);

      // Filter out tiny icons (< 300px on shortest side)
      if (width && height && Math.min(width, height) < 300) {
        continue;
      }

      const source = String(item?.source || 'Web').trim();
      const domain = extractDomain(item?.link, imageUrl, source);

      mapped.push({
        title: String(item?.title || q).trim(),
        imageUrl,
        thumbnailUrl: String(item?.thumbnailUrl || imageUrl).trim(),
        width,
        height,
        source,
        domain,
      });
    }

    return { items: mapped, quotaExhausted: false };
  } catch (err) {
    console.error('[search-product-images] Serper fetch failed:', err);
    return { items: [], quotaExhausted: false };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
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
      error: 'Method Not Allowed. Use POST.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const query = String(body.query || '').trim();
    const barcode = String(body.barcode || '').trim();
    const searchTerm = query || barcode;

    if (!searchTerm) {
      return res.status(400).json({
        success: false,
        error: 'Provide a product "query" or "barcode" to search.',
      });
    }

    const serperApiKey = process.env.SERPER_API_KEY;
    if (!serperApiKey) {
      return res.status(200).json({
        success: true,
        candidates: [],
        quotaExhausted: false,
        missingApiKey: true,
      });
    }

    // 1. Primary Query: Indian Quick-Commerce & E-Commerce Packshots
    const primaryQuery = `${searchTerm} ${QUICK_COMMERCE_SITES}`;
    const primaryRes = await querySerperImages(serperApiKey, primaryQuery);

    let quotaExhausted = primaryRes.quotaExhausted;
    const allCandidates: ProductImageCandidate[] = [...primaryRes.items];

    // Count usable primary images (>= 350px)
    const usablePrimaryCount = primaryRes.items.filter(
      (c) => c.width && c.height && Math.min(c.width, c.height) >= 350
    ).length;

    // 2. Automatic Broad Fallback only if primary query returns < 3 usable images (>= 350px) and quota wasn't exhausted
    if (!quotaExhausted && usablePrimaryCount < 3) {
      const fallbackQuery = `${searchTerm} india product white background`;
      const fallbackRes = await querySerperImages(serperApiKey, fallbackQuery);
      if (fallbackRes.quotaExhausted) {
        quotaExhausted = true;
      }
      allCandidates.push(...fallbackRes.items);
    }

    // Deduplicate by imageUrl
    const seenUrls = new Set<string>();
    const deduped: ProductImageCandidate[] = [];
    for (const item of allCandidates) {
      if (seenUrls.has(item.imageUrl)) continue;
      seenUrls.add(item.imageUrl);
      deduped.push(item);
    }

    // Prioritize clean Indian retail domains and high-resolution images (>= 500px) at the top
    deduped.sort((a, b) => {
      const aRetail = isPriorityRetailCandidate(a) ? 1 : 0;
      const bRetail = isPriorityRetailCandidate(b) ? 1 : 0;
      const aMinDim = a.width && a.height ? Math.min(a.width, a.height) : 0;
      const bMinDim = b.width && b.height ? Math.min(b.width, b.height) : 0;
      const aHighRes = aMinDim >= 500 ? 1 : 0;
      const bHighRes = bMinDim >= 500 ? 1 : 0;

      const aScore = aRetail * 10 + aHighRes * 5;
      const bScore = bRetail * 10 + bHighRes * 5;
      if (aScore !== bScore) return bScore - aScore;
      return bMinDim - aMinDim;
    });

    return res.status(200).json({
      success: true,
      candidates: deduped,
      quotaExhausted,
      missingApiKey: false,
    });
  } catch (err: any) {
    console.error('[search-product-images] Unexpected error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to search product images.',
    });
  }
}
