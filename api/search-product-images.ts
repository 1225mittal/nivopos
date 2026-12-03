/**
 * Nivo POS - Web Product Image Search API
 * File: api/search-product-images.ts
 *
 * Looks up official barcode imagery on OpenFoodFacts (if 8-14 digit barcode)
 * and searches India retail product imagery via Serper Google Images API.
 */

export interface ProductImageCandidate {
  title: string;
  imageUrl: string;
  thumbnailUrl: string;
  width: number | null;
  height: number | null;
  source: string;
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

    if (!query && !barcode) {
      return res.status(400).json({
        success: false,
        error: 'Provide a product "query" or "barcode" to search.',
      });
    }

    const candidates: ProductImageCandidate[] = [];
    const seenUrls = new Set<string>();

    // Step A: Free OpenFoodFacts Barcode Lookup (8-14 digit numeric barcode)
    if (/^\d{8,14}$/.test(barcode)) {
      const offController = new AbortController();
      const offTimer = setTimeout(() => offController.abort(), 5000);
      try {
        const offRes = await fetch(
          `https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=product_name,image_front_url,image_url`,
          {
            headers: {
              'User-Agent': 'NivoPOS/1.0 (https://nivopos.in)',
            },
            signal: offController.signal,
          }
        );

        if (offRes.ok) {
          const offData: any = await offRes.json();
          const offImageUrl = String(
            offData?.product?.image_front_url || offData?.product?.image_url || ''
          ).trim();
          if (offImageUrl && /^https?:\/\//i.test(offImageUrl) && !seenUrls.has(offImageUrl)) {
            seenUrls.add(offImageUrl);
            candidates.push({
              title: String(offData?.product?.product_name || query || `Barcode ${barcode}`).trim(),
              imageUrl: offImageUrl,
              thumbnailUrl: offImageUrl,
              width: null,
              height: null,
              source: 'OpenFoodFacts',
            });
          }
        }
      } catch (offErr) {
        console.warn('[search-product-images] OpenFoodFacts lookup warning:', offErr);
      } finally {
        clearTimeout(offTimer);
      }
    }

    // Step B: India Retail Google Images via Serper
    const serperApiKey = process.env.SERPER_API_KEY;
    const searchTerm = query || barcode;

    if (serperApiKey && searchTerm) {
      const serperController = new AbortController();
      const serperTimer = setTimeout(() => serperController.abort(), 8000);
      try {
        const serperRes = await fetch('https://google.serper.dev/images', {
          method: 'POST',
          headers: {
            'X-API-KEY': serperApiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            q: `${searchTerm} india product`,
            gl: 'in',
            hl: 'en',
            num: 10,
          }),
          signal: serperController.signal,
        });

        if (serperRes.ok) {
          const serperData: any = await serperRes.json();
          const rawImages: any[] = Array.isArray(serperData?.images) ? serperData.images : [];

          const mappedWeb: ProductImageCandidate[] = [];
          for (const item of rawImages) {
            const imgUrl = String(item?.imageUrl || '').trim();
            if (!imgUrl || !/^https?:\/\//i.test(imgUrl) || seenUrls.has(imgUrl)) {
              continue;
            }
            seenUrls.add(imgUrl);

            const width =
              typeof item?.imageWidth === 'number' && item.imageWidth > 0
                ? item.imageWidth
                : Number(item?.imageWidth) > 0
                  ? Number(item.imageWidth)
                  : null;
            const height =
              typeof item?.imageHeight === 'number' && item.imageHeight > 0
                ? item.imageHeight
                : Number(item?.imageHeight) > 0
                  ? Number(item.imageHeight)
                  : null;

            mappedWeb.push({
              title: String(item?.title || searchTerm).trim(),
              imageUrl: imgUrl,
              thumbnailUrl: String(item?.thumbnailUrl || imgUrl).trim(),
              width,
              height,
              source: String(item?.source || 'Web').trim(),
            });
          }

          // Sort web candidates so higher-resolution images (min(width, height) >= 500) come first
          mappedWeb.sort((a, b) => {
            const aMin = a.width && a.height ? Math.min(a.width, a.height) : 0;
            const bMin = b.width && b.height ? Math.min(b.width, b.height) : 0;
            const aHi = aMin >= 500 ? 1 : 0;
            const bHi = bMin >= 500 ? 1 : 0;
            if (aHi !== bHi) return bHi - aHi;
            return bMin - aMin;
          });

          candidates.push(...mappedWeb);
        } else {
          const errText = await serperRes.text();
          console.error('[search-product-images] Serper API error:', serperRes.status, errText);
        }
      } catch (serperErr) {
        console.error('[search-product-images] Serper request failed:', serperErr);
      } finally {
        clearTimeout(serperTimer);
      }
    }

    return res.status(200).json({
      success: true,
      candidates,
      missingApiKey: !serperApiKey,
    });
  } catch (err: any) {
    console.error('[search-product-images] Unexpected error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to search product images.',
    });
  }
}
