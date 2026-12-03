/**
 * Nivo POS - Safe Server-Side Product Image Proxy
 * File: api/proxy-image.ts
 *
 * Downloads web-selected product images server-side to bypass browser CORS
 * restrictions while blocking SSRF / private network targets.
 */

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const FETCH_TIMEOUT_MS = 8000;

const isBlockedHostname = (hostname: string): boolean => {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.')
  ) {
    return true;
  }

  // Block RFC1918 172.16.0.0 - 172.31.255.255 and IPv6 ULA fc00::/7
  const match172 = /^172\.(\d+)\./.exec(host);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }

  return false;
};

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({
      success: false,
      error: 'Method Not Allowed. Use GET.',
    });
  }

  const rawUrl = String(req.query?.url || '').trim();
  if (!rawUrl || (!rawUrl.startsWith('https://') && !rawUrl.startsWith('http://'))) {
    return res.status(400).json({
      success: false,
      error: 'Invalid image URL. Only http:// and https:// URLs are allowed.',
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return res.status(400).json({
      success: false,
      error: 'Malformed image URL.',
    });
  }

  if (isBlockedHostname(parsedUrl.hostname)) {
    return res.status(403).json({
      success: false,
      error: 'Access to localhost or private network addresses is forbidden.',
    });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const upstreamRes = await fetch(parsedUrl.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
      signal: controller.signal,
    });

    if (!upstreamRes.ok) {
      return res.status(502).json({
        success: false,
        error: `Failed to fetch remote image (HTTP ${upstreamRes.status}).`,
      });
    }

    const contentType = String(upstreamRes.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      return res.status(400).json({
        success: false,
        error: `Remote resource is not an image (Content-Type: ${contentType || 'unknown'}).`,
      });
    }

    const contentLengthHeader = upstreamRes.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_IMAGE_BYTES) {
      return res.status(413).json({
        success: false,
        error: 'Remote image exceeds the 10 MB size limit.',
      });
    }

    const arrayBuffer = await upstreamRes.arrayBuffer();
    if (arrayBuffer.byteLength === 0) {
      return res.status(502).json({
        success: false,
        error: 'Remote server returned an empty image.',
      });
    }
    if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
      return res.status(413).json({
        success: false,
        error: 'Remote image exceeds the 10 MB size limit.',
      });
    }

    const buffer = Buffer.from(arrayBuffer);
    res.setHeader('Content-Type', contentType.split(';')[0].trim());
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(buffer);
  } catch (err: any) {
    const isTimeout = err?.name === 'AbortError';
    console.error('[proxy-image] Fetch failed:', err);
    return res.status(isTimeout ? 504 : 502).json({
      success: false,
      error: isTimeout
        ? 'Timed out while downloading image from external server.'
        : err?.message || 'Failed to download remote image.',
    });
  } finally {
    clearTimeout(timeoutId);
  }
}
