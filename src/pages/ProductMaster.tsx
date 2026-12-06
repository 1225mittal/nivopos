import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Package,
  Plus,
  Search,
  Edit2,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  X,
  Barcode,
  Tag,
  Loader2,
  Upload,
  Image as ImageIcon,
  Layers,
  ArrowRight,
  TrendingDown,
  Layers2,
  Globe,
  Check,
  ExternalLink,
  ClipboardPaste,
  Wand2,
  Sparkles,
  Camera,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import { Product, ProductCategory, ProductSubcategory } from '../types';
import { uploadToR2 } from '../lib/r2Upload';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import {
  standardizeProductImage,
  ensureWebDecodableImage,
  StandardizedProductImageResult,
} from '../utils/standardizeProductImage';
import { guessCategoryIconKey } from '../utils/categoryIcons';
import { useStorePermissions } from '../hooks/useStorePermissions';

interface WebImageCandidate {
  title: string;
  imageUrl: string;
  thumbnailUrl: string;
  width: number | null;
  height: number | null;
  source: string;
  domain?: string;
  isPool?: boolean;
}

interface PastedStudioPreview {
  standardized: StandardizedProductImageResult;
  sourceLabel: string;
}

const cleanProductSearchQuery = (rawName: string): string => {
  return rawName
    .replace(/\s*@\s*\d+(?:\.\d+)?\s*(?:mrp|rs|inr)?/gi, '')
    .replace(/\b(?:mrp|g\/p)\b[:\s-]*(?:\d+(?:\.\d+)?)?/gi, '')
    .replace(/[|•]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const normalizeProductName = (rawName: string): string => {
  return cleanProductSearchQuery(rawName)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const formatRetailSourceLabel = (domain?: string, source?: string): string => {
  const haystack = `${domain || ''} ${source || ''}`.toLowerCase();
  if (haystack.includes('bigbasket') || haystack.includes('bbassets')) return 'BigBasket';
  if (haystack.includes('blinkit') || haystack.includes('grofers')) return 'Blinkit';
  if (haystack.includes('zepto')) return 'Zepto';
  if (haystack.includes('jiomart')) return 'JioMart';
  if (haystack.includes('amazon')) return 'Amazon.in';
  if (haystack.includes('flipkart')) return 'Flipkart';
  if (haystack.includes('1mg')) return '1mg';
  return (domain || source || 'Web').replace(/^www\./i, '');
};

export interface ProductMasterProps {
  currentUser: any;
  onNavigateToPos?: () => void;
}

const DEFAULT_CATEGORIES = [
  'Dairy & Bakery',
  'Staples & Grains',
  'Edible Oils & Ghee',
  'Snacks & Confectionery',
  'Beverages & Tea',
  'Packaged Foods',
  'Personal Care & Hygiene',
  'Cleaning & Household',
  'Spices & Masala',
  'General Retail',
];

const GST_RATES = [0, 5, 12, 18, 28];
const UNITS = ['pcs', 'kg', 'ltr', 'pack', 'box', 'gm', 'ml'];

const sanitizeDecimalInput = (val: string): string => {
  let cleaned = val.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length > 2) {
    cleaned = parts[0] + '.' + parts.slice(1).join('');
  }
  return cleaned;
};

export const ProductMaster: React.FC<ProductMasterProps> = ({
  currentUser,
  onNavigateToPos,
}) => {
  const { hasPermission } = useStorePermissions();
  const canEditProducts = hasPermission('products_edit');
  const canViewCost = hasPermission('purchase_view_cost');

  const [products, setProducts] = useState<Product[]>([]);
  const [storeCategories, setStoreCategories] = useState<ProductCategory[]>([]);
  const [storeSubcategories, setStoreSubcategories] = useState<ProductSubcategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');

  // Modal State for Add / Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Form Fields
  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [category, setCategory] = useState(DEFAULT_CATEGORIES[0]);
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [subCategory, setSubCategory] = useState('');
  const [isCustomSubCategory, setIsCustomSubCategory] = useState(false);
  const [customSubCategory, setCustomSubCategory] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [mrp, setMrp] = useState<string>('');
  const [sellingPrice, setSellingPrice] = useState<string>('');
  const [purchasePrice, setPurchasePrice] = useState<string>('');
  const [gstRate, setGstRate] = useState<number>(5);
  const [stockQty, setStockQty] = useState<string>('0');
  const [lowStockAlert, setLowStockAlert] = useState<string>('10');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadStatusLabel, setUploadStatusLabel] = useState<string | null>(null);
  const [removeBgStudioWhite, setRemoveBgStudioWhite] = useState(false);
  const [imageStandardizedNote, setImageStandardizedNote] = useState<string | null>(null);

  // Find Web Image Modal State
  const [webSearchModalOpen, setWebSearchModalOpen] = useState(false);
  const [webSearchTargetProduct, setWebSearchTargetProduct] = useState<Product | null>(null);
  const [webSearchFromEditModal, setWebSearchFromEditModal] = useState(false);
  const [webSearchQuery, setWebSearchQuery] = useState('');
  const [webSearchBarcode, setWebSearchBarcode] = useState('');
  const [webSearchLoading, setWebSearchLoading] = useState(false);
  const [poolCandidates, setPoolCandidates] = useState<WebImageCandidate[]>([]);
  const [webSearchCandidates, setWebSearchCandidates] = useState<WebImageCandidate[]>([]);
  const [webSearchMissingApiKey, setWebSearchMissingApiKey] = useState(false);
  const [webSearchQuotaExhausted, setWebSearchQuotaExhausted] = useState(false);
  const [webSearchHasQueriedApi, setWebSearchHasQueriedApi] = useState(false);
  const [webSearchError, setWebSearchError] = useState<string | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<WebImageCandidate | null>(null);
  const [pastedUrlInput, setPastedUrlInput] = useState('');
  const [pastingLoading, setPastingLoading] = useState(false);
  const [pastedPreview, setPastedPreview] = useState<PastedStudioPreview | null>(null);
  const [savingWebImage, setSavingWebImage] = useState(false);

  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCategory, setBulkCategory] = useState<string>(DEFAULT_CATEGORIES[0]);
  const [bulkUpdating, setBulkUpdating] = useState<boolean>(false);
  const [bulkDeleting, setBulkDeleting] = useState<boolean>(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMode, setScannerMode] = useState<'search' | 'form'>('search');

  // Fetch real products, product_categories, and product_subcategories for this store
  const fetchProducts = async () => {
    try {
      setLoading(true);
      const [prodRes, catRes, subRes] = await Promise.all([
        supabase
          .from('products')
          .select('*')
          .eq('store_id', currentUser.id)
          .order('name', { ascending: true }),
        supabase
          .from('product_categories')
          .select('id, store_id, name, icon_key, sort_order, created_at')
          .eq('store_id', currentUser.id)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
        supabase
          .from('product_subcategories')
          .select('id, store_id, category_id, name, sort_order, created_at')
          .eq('store_id', currentUser.id)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
      ]);

      if (prodRes.error) {
        throw prodRes.error;
      }

      setProducts(prodRes.data || []);
      if (!catRes.error && catRes.data) {
        setStoreCategories(catRes.data);
      }
      if (!subRes.error && subRes.data) {
        setStoreSubcategories(subRes.data);
      }
    } catch (err: any) {
      console.error('[ProductMaster] Error fetching products:', err);
      setFeedback({ type: 'error', message: err.message || 'Failed to load store products.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser?.id) {
      fetchProducts();
    }
  }, [currentUser?.id]);

  // Dynamic categories sourced from product_categories (ordered by sort_order), plus any existing product tags
  const availableCategories = useMemo(() => {
    const ordered: string[] = [];
    const seenLower = new Set<string>();

    for (const c of storeCategories) {
      const trimmed = (c.name || '').trim();
      if (trimmed && !seenLower.has(trimmed.toLowerCase())) {
        seenLower.add(trimmed.toLowerCase());
        ordered.push(trimmed);
      }
    }

    products.forEach((p) => {
      const trimmed = (p.category || '').trim();
      if (trimmed && !seenLower.has(trimmed.toLowerCase())) {
        seenLower.add(trimmed.toLowerCase());
        ordered.push(trimmed);
      }
    });

    if (ordered.length === 0) {
      return [...DEFAULT_CATEGORIES];
    }
    return ordered;
  }, [storeCategories, products]);

  // Subcategories filtered to the currently selected category in Add/Edit modal
  const activeModalCategoryName = isCustomCategory ? customCategory.trim() : category.trim();

  const availableSubcategoriesForCategory = useMemo(() => {
    const catLower = activeModalCategoryName.toLowerCase();
    if (!catLower) return [];

    const matchedCategory = storeCategories.find(
      (c) => (c.name || '').trim().toLowerCase() === catLower
    );

    const list: string[] = [];
    const seenLower = new Set<string>();

    if (matchedCategory) {
      for (const s of storeSubcategories) {
        if (s.category_id === matchedCategory.id) {
          const trimmed = (s.name || '').trim();
          if (trimmed && !seenLower.has(trimmed.toLowerCase())) {
            seenLower.add(trimmed.toLowerCase());
            list.push(trimmed);
          }
        }
      }
    }

    products.forEach((p) => {
      if ((p.category || '').trim().toLowerCase() === catLower) {
        const sub = (p.sub_category || '').trim();
        if (sub && !seenLower.has(sub.toLowerCase())) {
          seenLower.add(sub.toLowerCase());
          list.push(sub);
        }
      }
    });

    return list;
  }, [activeModalCategoryName, storeCategories, storeSubcategories, products]);

  const openAddModal = () => {
    if (!canEditProducts) return;
    setEditingProduct(null);
    setName('');
    setBarcode('');
    setHsnCode('');
    setCategory(availableCategories[0] || DEFAULT_CATEGORIES[0]);
    setIsCustomCategory(false);
    setCustomCategory('');
    setSubCategory('');
    setIsCustomSubCategory(false);
    setCustomSubCategory('');
    setUnit('pcs');
    setMrp('');
    setSellingPrice('');
    setPurchasePrice('');
    setGstRate(5);
    setStockQty('0');
    setLowStockAlert('10');
    setImageUrl('');
    setImageStandardizedNote(null);
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    if (!canEditProducts) return;
    setEditingProduct(p);
    setName(p.name || '');
    setBarcode(p.barcode || '');
    setHsnCode(p.hsn_code || '');

    const cat = (p.category || '').trim() || availableCategories[0] || DEFAULT_CATEGORIES[0];
    const matchedCatName = availableCategories.find(
      (c) => c.toLowerCase() === cat.toLowerCase()
    );
    if (matchedCatName) {
      setCategory(matchedCatName);
      setIsCustomCategory(false);
      setCustomCategory('');
    } else {
      setCategory('__custom__');
      setIsCustomCategory(true);
      setCustomCategory(cat);
    }

    const sub = (p.sub_category || '').trim();
    const matchedCatObj = storeCategories.find(
      (c) => (c.name || '').trim().toLowerCase() === cat.toLowerCase()
    );
    const knownSubs = new Set<string>();
    if (matchedCatObj) {
      storeSubcategories
        .filter((s) => s.category_id === matchedCatObj.id)
        .forEach((s) => knownSubs.add((s.name || '').trim().toLowerCase()));
    }
    products
      .filter((pr) => (pr.category || '').trim().toLowerCase() === cat.toLowerCase())
      .forEach((pr) => {
        if (pr.sub_category?.trim()) knownSubs.add(pr.sub_category.trim().toLowerCase());
      });

    if (!sub || knownSubs.has(sub.toLowerCase())) {
      setSubCategory(sub);
      setIsCustomSubCategory(false);
      setCustomSubCategory('');
    } else {
      setSubCategory('__custom__');
      setIsCustomSubCategory(true);
      setCustomSubCategory(sub);
    }

    setUnit((p.unit || 'pcs').trim().toLowerCase());
    setMrp(p.mrp !== undefined && p.mrp !== null ? String(p.mrp) : '');
    setSellingPrice(p.selling_price !== undefined && p.selling_price !== null ? String(p.selling_price) : '');
    setPurchasePrice(p.purchase_price !== undefined && p.purchase_price !== null ? String(p.purchase_price) : '');
    setGstRate(p.gst_rate !== undefined && p.gst_rate !== null ? p.gst_rate : 5);
    setStockQty(p.stock_qty !== undefined && p.stock_qty !== null ? String(p.stock_qty) : '0');
    setLowStockAlert(p.low_stock_alert !== undefined && p.low_stock_alert !== null ? String(p.low_stock_alert) : '10');
    setImageUrl(p.image_url || '');
    setImageStandardizedNote(null);
    setModalOpen(true);
  };

  // Standardize manual/camera product photo (with optional Studio White BG removal) before uploading to R2
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImage(true);
    setImageStandardizedNote(null);
    setUploadStatusLabel(
      removeBgStudioWhite ? 'Removing background (Studio White)...' : 'Standardizing to 1000×1000...'
    );

    try {
      let workingBlob: Blob = file;

      if (removeBgStudioWhite) {
        const decodableBlob = await ensureWebDecodableImage(file);
        const { removeBackground } = await import('@imgly/background-removal');
        workingBlob = await removeBackground(decodableBlob);
      }

      setUploadStatusLabel('Packing 1000×1000 WebP...');
      const standardized = await standardizeProductImage(workingBlob);
      const ext = standardized.mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const baseName =
        file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'product';
      const stdFile = new File([standardized.blob], `${baseName}-1000x1000.${ext}`, {
        type: standardized.mimeType,
      });

      setUploadStatusLabel('Uploading to R2...');
      const { publicUrl, fileKey } = await uploadToR2({
        file: stdFile,
        storeId: currentUser.id,
        folder: 'products',
      });
      setImageUrl(publicUrl || fileKey);
      setImageStandardizedNote(
        `Auto-sized to 1000×1000 ${ext === 'webp' ? 'WebP' : 'JPEG'} (${standardized.sizeKB} KB)${removeBgStudioWhite ? ' • Studio White Cutout' : ''
        }`
      );
    } catch (err: any) {
      console.error('[ProductMaster] Error standardizing/uploading product image:', err);
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to standardize and upload product image to Cloudflare R2.',
      });
    } finally {
      setUploadingImage(false);
      setUploadStatusLabel(null);
    }
  };

  // Query Step 1: Zero-cost Shared Nivo POS R2 Pool (public.global_product_images)
  const fetchSharedPoolImages = async (
    queryText: string,
    barcodeText: string
  ): Promise<WebImageCandidate[]> => {
    const cleanBarcode = barcodeText.trim();
    const normName = normalizeProductName(queryText);
    if (!cleanBarcode && !normName) return [];

    try {
      let poolQuery = supabase.from('global_product_images').select('*').limit(8);
      if (cleanBarcode && normName) {
        poolQuery = poolQuery.or(`barcode.eq.${cleanBarcode},normalized_name.eq.${normName}`);
      } else if (cleanBarcode) {
        poolQuery = poolQuery.eq('barcode', cleanBarcode);
      } else {
        poolQuery = poolQuery.eq('normalized_name', normName);
      }

      const { data, error } = await poolQuery;
      if (error || !Array.isArray(data)) return [];

      const seen = new Set<string>();
      const mapped: WebImageCandidate[] = [];
      for (const row of data) {
        const url = String(row?.image_url || '').trim();
        if (!url || seen.has(url)) continue;
        seen.add(url);
        mapped.push({
          title: queryText || row.normalized_name || 'Nivo Studio Product Image',
          imageUrl: url,
          thumbnailUrl: url,
          width: 1000,
          height: 1000,
          source: String(row?.source || 'Nivo Studio Pool'),
          domain: String(row?.source || 'Nivo Studio Pool'),
          isPool: true,
        });
      }
      return mapped;
    } catch {
      return [];
    }
  };

  // Upsert standardized image into shared Nivo Studio Pool for future ₹0 reuse across stores
  const saveToSharedPool = async (
    barcodeText: string,
    productNameText: string,
    r2ImageUrl: string,
    sourceLabel: string
  ) => {
    const cleanBarcode = barcodeText.trim() || null;
    const normName = normalizeProductName(productNameText);
    if (!r2ImageUrl || (!cleanBarcode && !normName)) return;

    try {
      const payload = {
        barcode: cleanBarcode,
        normalized_name: normName || cleanBarcode || 'product',
        image_url: r2ImageUrl,
        source: sourceLabel || 'Web',
      };
      const { error } = await supabase
        .from('global_product_images')
        .upsert(payload, { onConflict: cleanBarcode ? 'barcode' : 'normalized_name' });

      if (error) {
        await supabase.from('global_product_images').insert(payload);
      }
    } catch (poolErr) {
      console.warn('[ProductMaster] Shared pool cache note:', poolErr);
    }
  };

  // Execute Step 2: Indian Quick-Commerce & E-Commerce Web Search via Serper
  const executeWebImageSearch = async (queryText: string, barcodeText: string) => {
    const cleanQuery = queryText.trim();
    const cleanBarcode = barcodeText.trim();
    if (!cleanQuery && !cleanBarcode) {
      setWebSearchError('Enter a product name or barcode to search.');
      return;
    }

    setWebSearchLoading(true);
    setWebSearchError(null);
    setSelectedCandidate(null);
    setPastedPreview(null);
    setWebSearchHasQueriedApi(true);

    try {
      const res = await fetch('/api/search-product-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: cleanQuery,
          barcode: cleanBarcode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Web image search failed (HTTP ${res.status}).`);
      }

      setWebSearchCandidates(Array.isArray(data.candidates) ? data.candidates : []);
      setWebSearchMissingApiKey(Boolean(data.missingApiKey));
      setWebSearchQuotaExhausted(Boolean(data.quotaExhausted));
    } catch (err: any) {
      console.error('[ProductMaster] Web image search error:', err);
      setWebSearchError(err?.message || 'Failed to fetch quick-commerce product images.');
      setWebSearchCandidates([]);
    } finally {
      setWebSearchLoading(false);
    }
  };

  // Open Find Studio Image Modal from product row or Edit Product modal
  const openWebSearchModal = async (product: Product | null, fromEditModal = false) => {
    const rawName = product ? product.name || '' : name.trim();
    const initialQuery = cleanProductSearchQuery(rawName);
    const initialBarcode = product ? product.barcode || '' : barcode.trim();

    setWebSearchTargetProduct(product);
    setWebSearchFromEditModal(fromEditModal);
    setWebSearchQuery(initialQuery);
    setWebSearchBarcode(initialBarcode);
    setPoolCandidates([]);
    setWebSearchCandidates([]);
    setWebSearchMissingApiKey(false);
    setWebSearchQuotaExhausted(false);
    setWebSearchHasQueriedApi(false);
    setWebSearchError(null);
    setSelectedCandidate(null);
    setPastedUrlInput('');
    setPastedPreview(null);
    setWebSearchModalOpen(true);

    if (!initialQuery && !initialBarcode) return;

    setWebSearchLoading(true);
    const poolMatches = await fetchSharedPoolImages(initialQuery || rawName, initialBarcode);
    if (poolMatches.length > 0) {
      setPoolCandidates(poolMatches);
      setSelectedCandidate(poolMatches[0]);
      setWebSearchLoading(false);
      // Zero API calls when pool matches! User can still click "Search E-Commerce" if needed.
      return;
    }

    await executeWebImageSearch(initialQuery || rawName, initialBarcode);
  };

  // Step 3: Process pasted clipboard image OR external image URL -> 1000x1000 preview
  const processPastedBlobForPreview = async (blob: Blob, sourceLabel: string) => {
    setPastingLoading(true);
    setWebSearchError(null);
    try {
      const standardized = await standardizeProductImage(blob);
      setPastedPreview({ standardized, sourceLabel });
      setSelectedCandidate(null);
    } catch (err: any) {
      setWebSearchError(err?.message || 'Could not decode pasted image.');
    } finally {
      setPastingLoading(false);
    }
  };

  const handleLoadPastedImageUrl = async (urlToLoad?: string) => {
    const targetUrl = (urlToLoad ?? pastedUrlInput).trim();
    if (!targetUrl || (!targetUrl.startsWith('https://') && !targetUrl.startsWith('http://'))) {
      setWebSearchError('Paste a valid http:// or https:// image URL, or press Ctrl+V with a copied image.');
      return;
    }

    setPastingLoading(true);
    setWebSearchError(null);
    try {
      const proxyRes = await fetch(`/api/proxy-image?url=${encodeURIComponent(targetUrl)}`);
      if (!proxyRes.ok) {
        const errBody = await proxyRes.json().catch(() => null);
        throw new Error(errBody?.error || `Failed to fetch URL image (HTTP ${proxyRes.status}).`);
      }
      const rawBlob = await proxyRes.blob();
      const standardized = await standardizeProductImage(rawBlob);
      setPastedPreview({ standardized, sourceLabel: 'Pasted URL' });
      setSelectedCandidate(null);
    } catch (err: any) {
      setWebSearchError(err?.message || 'Failed to load image from pasted URL.');
    } finally {
      setPastingLoading(false);
    }
  };

  const handleModalPaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    if (imageItem) {
      e.preventDefault();
      const file = imageItem.getAsFile();
      if (file) {
        await processPastedBlobForPreview(file, 'Clipboard Image');
      }
      return;
    }

    const pastedText = e.clipboardData?.getData('text')?.trim() || '';
    if (pastedText.startsWith('https://') || pastedText.startsWith('http://')) {
      setPastedUrlInput(pastedText);
      if (e.target instanceof HTMLInputElement && e.target.dataset.pasteInput === 'true') {
        e.preventDefault();
        await handleLoadPastedImageUrl(pastedText);
      }
    }
  };

  // Persist confirmed 1000x1000 WebP (or Pool R2 URL) to R2, public.products (scoped by store_id), & global_product_images
  const handleConfirmAndSaveWebImage = async () => {
    if ((!selectedCandidate && !pastedPreview) || !currentUser?.id) return;

    setSavingWebImage(true);
    setWebSearchError(null);

    try {
      const labelSource =
        webSearchTargetProduct?.name || webSearchQuery || webSearchBarcode || 'product';
      const barcodeForPool = webSearchTargetProduct?.barcode || webSearchBarcode || '';
      let finalUrl = '';
      let savedSizeKB: number | null = null;
      let savedExt: 'webp' | 'jpg' = 'webp';

      if (selectedCandidate?.isPool && !pastedPreview) {
        // Save R2 Pool URL straight to public.products without re-downloading or re-uploading
        finalUrl = selectedCandidate.imageUrl;
      } else {
        let standardized: StandardizedProductImageResult;
        let sourceLabel = 'Web';

        if (pastedPreview) {
          standardized = pastedPreview.standardized;
          sourceLabel = pastedPreview.sourceLabel;
        } else if (selectedCandidate) {
          sourceLabel = formatRetailSourceLabel(selectedCandidate.domain, selectedCandidate.source);
          let proxyRes = await fetch(
            `/api/proxy-image?url=${encodeURIComponent(selectedCandidate.imageUrl)}`
          );

          // Fallback to thumbnailUrl if origin blocks hotlinking full imageUrl
          if (
            !proxyRes.ok &&
            selectedCandidate.thumbnailUrl &&
            selectedCandidate.thumbnailUrl !== selectedCandidate.imageUrl
          ) {
            proxyRes = await fetch(
              `/api/proxy-image?url=${encodeURIComponent(selectedCandidate.thumbnailUrl)}`
            );
          }

          if (!proxyRes.ok) {
            const errBody = await proxyRes.json().catch(() => null);
            throw new Error(
              errBody?.error ||
              `Failed to download selected web image (HTTP ${proxyRes.status}). Try another tile or paste an image below.`
            );
          }

          const rawBlob = await proxyRes.blob();
          standardized = await standardizeProductImage(rawBlob);
        } else {
          throw new Error('No image selected.');
        }

        savedExt = standardized.mimeType === 'image/jpeg' ? 'jpg' : 'webp';
        savedSizeKB = standardized.sizeKB;
        const slug = labelSource.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 40) || 'product';
        const stdFile = new File([standardized.blob], `${slug}-1000x1000.${savedExt}`, {
          type: standardized.mimeType,
        });

        const { publicUrl, fileKey } = await uploadToR2({
          file: stdFile,
          storeId: currentUser.id,
          folder: 'products',
        });
        finalUrl = publicUrl || fileKey;

        // Share into public.global_product_images for future ₹0 hits across stores
        await saveToSharedPool(barcodeForPool, labelSource, finalUrl, sourceLabel);
      }

      if (webSearchTargetProduct?.id) {
        const { data: updatedRow, error: updErr } = await supabase
          .from('products')
          .update({ image_url: finalUrl })
          .eq('id', webSearchTargetProduct.id)
          .eq('store_id', currentUser.id)
          .select('*')
          .single();

        if (updErr) throw updErr;

        setProducts((prev) =>
          prev.map((item) =>
            item.id === webSearchTargetProduct.id
              ? updatedRow || { ...item, image_url: finalUrl }
              : item
          )
        );
      }

      if (webSearchFromEditModal) {
        setImageUrl(finalUrl);
        setImageStandardizedNote(
          savedSizeKB
            ? `Auto-sized to 1000×1000 ${savedExt === 'webp' ? 'WebP' : 'JPEG'} (${savedSizeKB} KB)`
            : 'Linked from Nivo Studio R2 Pool (1000×1000)'
        );
      }

      setWebSearchModalOpen(false);
      setFeedback({
        type: 'success',
        message: savedSizeKB
          ? `Saved 1000×1000 ${savedExt === 'jpg' ? 'JPEG' : 'WebP'} image (${savedSizeKB} KB)`
          : 'Saved 1000×1000 image from Nivo Studio R2 Pool',
      });
      setTimeout(() => setFeedback(null), 4000);
    } catch (err: any) {
      console.error('[ProductMaster] Confirm & Save web image error:', err);
      setWebSearchError(
        err?.message || 'Could not process or save selected web image. Try another tile.'
      );
    } finally {
      setSavingWebImage(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setSaving(true);
    setFeedback(null);

    const mrpVal = parseFloat(mrp) || parseFloat(sellingPrice) || 0;
    // Never leave selling_price as 0 when MRP is present
    let spVal = parseFloat(sellingPrice);
    if ((isNaN(spVal) || spVal <= 0) && mrpVal > 0) {
      spVal = mrpVal;
    }
    const buyVal = canViewCost
      ? purchasePrice.trim() !== ''
        ? parseFloat(purchasePrice) || null
        : null
      : editingProduct?.purchase_price ?? null;
    const stockVal = parseFloat(stockQty) || 0;
    const lowAlertVal = parseFloat(lowStockAlert) || 5;

    const finalCategory = isCustomCategory
      ? customCategory.trim() || 'General Retail'
      : category.trim();

    const finalSubCategory = isCustomSubCategory
      ? customSubCategory.trim() || null
      : subCategory.trim() || null;

    const payload: any = {
      store_id: currentUser.id,
      name: name.trim(),
      barcode: barcode.trim() || null,
      hsn_code: hsnCode.trim() || null,
      category: finalCategory,
      sub_category: finalSubCategory,
      unit,
      mrp: mrpVal,
      selling_price: spVal,
      purchase_price: buyVal,
      gst_rate: Number(gstRate) || 0,
      stock_qty: stockVal,
      low_stock_alert: lowAlertVal,
      image_url: imageUrl.trim() || null,
    };

    try {
      if (editingProduct) {
        // Update product
        let { data, error } = await supabase
          .from('products')
          .update(payload)
          .eq('id', editingProduct.id)
          .eq('store_id', currentUser.id)
          .select('*')
          .single();

        // Handle possible column schema fallback gracefully
        if (error && (error.message?.includes('image_url') || error.message?.includes('sub_category') || error.message?.includes('hsn_code'))) {
          const fallbackPayload = { ...payload };
          if (error.message?.includes('image_url')) delete fallbackPayload.image_url;
          if (error.message?.includes('sub_category')) delete fallbackPayload.sub_category;
          if (error.message?.includes('hsn_code')) delete fallbackPayload.hsn_code;

          const retryRes = await supabase
            .from('products')
            .update(fallbackPayload)
            .eq('id', editingProduct.id)
            .eq('store_id', currentUser.id)
            .select('*')
            .single();

          data = retryRes.data;
          error = retryRes.error;
        }

        if (error) throw error;

        setProducts((prev) =>
          prev.map((item) => (item.id === editingProduct.id ? data : item))
        );
        setFeedback({ type: 'success', message: `Product "${name}" updated successfully!` });
      } else {
        // Insert new product
        let { data, error } = await supabase
          .from('products')
          .insert(payload)
          .select('*')
          .single();

        // Handle possible column schema fallback gracefully
        if (error && (error.message?.includes('image_url') || error.message?.includes('sub_category') || error.message?.includes('hsn_code'))) {
          const fallbackPayload = { ...payload };
          if (error.message?.includes('image_url')) delete fallbackPayload.image_url;
          if (error.message?.includes('sub_category')) delete fallbackPayload.sub_category;
          if (error.message?.includes('hsn_code')) delete fallbackPayload.hsn_code;

          const retryRes = await supabase
            .from('products')
            .insert(fallbackPayload)
            .select('*')
            .single();

          data = retryRes.data;
          error = retryRes.error;
        }

        if (error) throw error;

        setProducts((prev) => [data, ...prev]);
        setFeedback({ type: 'success', message: `Product "${name}" added to master catalog!` });
      }

      // Silently sync any newly created category / subcategory into product_categories & product_subcategories
      try {
        let catObj = storeCategories.find(
          (c) => c.name.trim().toLowerCase() === finalCategory.toLowerCase()
        );
        if (!catObj && finalCategory) {
          const nextOrder =
            storeCategories.reduce((m, c) => Math.max(m, Number(c.sort_order) || 0), 0) + 1;
          const { data: newCatRow } = await supabase
            .from('product_categories')
            .insert({
              store_id: currentUser.id,
              name: finalCategory,
              icon_key: guessCategoryIconKey(finalCategory),
              sort_order: nextOrder,
            })
            .select('id, store_id, name, icon_key, sort_order, created_at')
            .single();
          if (newCatRow) {
            catObj = newCatRow;
            setStoreCategories((prev) => [...prev, newCatRow]);
          }
        }
        if (catObj && finalSubCategory) {
          const subExists = storeSubcategories.some(
            (s) =>
              s.category_id === catObj!.id &&
              s.name.trim().toLowerCase() === finalSubCategory.toLowerCase()
          );
          if (!subExists) {
            const nextSubOrder =
              storeSubcategories.reduce((m, s) => Math.max(m, Number(s.sort_order) || 0), 0) + 1;
            const { data: newSubRow } = await supabase
              .from('product_subcategories')
              .insert({
                store_id: currentUser.id,
                category_id: catObj.id,
                name: finalSubCategory,
                sort_order: nextSubOrder,
              })
              .select('id, store_id, category_id, name, sort_order, created_at')
              .single();
            if (newSubRow) {
              setStoreSubcategories((prev) => [...prev, newSubRow]);
            }
          }
        }
      } catch (syncErr) {
        console.warn('[ProductMaster] Category table sync skipped:', syncErr);
      }

      setModalOpen(false);
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      console.error('[ProductMaster] Error saving product:', err);
      setFeedback({ type: 'error', message: err.message || 'Error saving product.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (id: string, prodName: string) => {
    if (!window.confirm(`Are you sure you want to delete "${prodName}" from catalog?`)) return;

    setDeletingId(id);
    try {
      const { error } = await supabase
        .from('products')
        .delete()
        .eq('id', id)
        .eq('store_id', currentUser.id);

      if (error) throw error;

      setProducts((prev) => prev.filter((p) => p.id !== id));
      setSelectedIds((prev) => prev.filter((selectedId) => selectedId !== id));
      setFeedback({ type: 'success', message: `Deleted "${prodName}" from catalog.` });
      setTimeout(() => setFeedback(null), 3000);
    } catch (err: any) {
      console.error('[ProductMaster] Error deleting product:', err);
      setFeedback({ type: 'error', message: err.message || 'Could not delete product.' });
    } finally {
      setDeletingId(null);
    }
  };

  // Filtered Products matching search query and category
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (p.hsn_code && p.hsn_code.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.sub_category && p.sub_category.toLowerCase().includes(q));

      const matchesCat =
        selectedCategory === 'all' || p.category === selectedCategory;

      return matchesSearch && matchesCat;
    });
  }, [products, searchQuery, selectedCategory]);

  // Bulk Selection Helpers & Handlers
  const visibleIds = useMemo(() => {
    return filteredProducts.map((p) => p.id).filter(Boolean) as string[];
  }, [filteredProducts]);

  const allVisibleSelected = useMemo(() => {
    return visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
  }, [visibleIds, selectedIds]);

  const someVisibleSelected = useMemo(() => {
    return visibleIds.some((id) => selectedIds.includes(id)) && !allVisibleSelected;
  }, [visibleIds, selectedIds, allVisibleSelected]);

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkUpdateCategory = async () => {
    if (selectedIds.length === 0 || !bulkCategory) return;

    setBulkUpdating(true);
    try {
      const { error } = await supabase
        .from('products')
        .update({ category: bulkCategory })
        .eq('store_id', currentUser.id)
        .in('id', selectedIds);

      if (error) throw error;

      setProducts((prev) =>
        prev.map((p) => (selectedIds.includes(p.id) ? { ...p, category: bulkCategory } : p))
      );
      setFeedback({
        type: 'success',
        message: `Updated category to "${bulkCategory}" for ${selectedIds.length} product${selectedIds.length > 1 ? 's' : ''}.`,
      });
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      console.error('[ProductMaster] Error updating bulk categories:', err);
      setFeedback({ type: 'error', message: err.message || 'Failed to update category for selected items.' });
    } finally {
      setBulkUpdating(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const count = selectedIds.length;
    if (!window.confirm(`Are you sure you want to delete ${count} selected product${count > 1 ? 's' : ''} from catalog? This action cannot be undone.`)) {
      return;
    }

    setBulkDeleting(true);
    try {
      const { error } = await supabase
        .from('products')
        .delete()
        .eq('store_id', currentUser.id)
        .in('id', selectedIds);

      if (error) throw error;

      setProducts((prev) => prev.filter((p) => !selectedIds.includes(p.id)));
      setSelectedIds([]);
      setFeedback({
        type: 'success',
        message: `Successfully deleted ${count} product${count > 1 ? 's' : ''} from catalog.`,
      });
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      console.error('[ProductMaster] Error deleting selected products:', err);
      setFeedback({ type: 'error', message: err.message || 'Failed to delete selected products.' });
    } finally {
      setBulkDeleting(false);
    }
  };

  const lowStockCount = useMemo(() => {
    return products.filter((p) => p.stock_qty <= (p.low_stock_alert || 0)).length;
  }, [products]);

  const totalInventoryValue = useMemo(() => {
    return products.reduce((acc, p) => acc + (Number(p.stock_qty || 0) * Number(p.selling_price || 0)), 0);
  }, [products]);

  return (
    <div className="w-full max-w-full overflow-x-hidden space-y-6">
      {/* ================= TOP BANNER & STORE KPI SUMMARY ================= */}
      <div className="w-full max-w-full p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] tracking-tight">Product Master & Inventory</h2>
            <span className="text-xs font-mono font-bold text-[#0D9488] bg-teal-50 px-2.5 py-0.5 rounded-full border border-teal-200">
              {products.length} Items Listed
            </span>
            <span className="text-xs font-mono font-semibold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
              Stock Value: ₹{totalInventoryValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </span>
            {lowStockCount > 0 && (
              <span className="text-xs font-mono font-bold text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                {lowStockCount} Low Stock
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Enterprise Item Catalog • HSN Codes • GST Rates • FMCG Category / Subcategory • Real-time Stock Tracking
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onNavigateToPos && (
            <button
              onClick={onNavigateToPos}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 transition-colors"
            >
              <span>POS Billing</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {canEditProducts && (
            <button
              onClick={openAddModal}
              className="px-4 py-2.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Add New Product</span>
            </button>
          )}
        </div>
      </div>

      {/* Notifications */}
      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${feedback.type === 'success'
            ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
            : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0D9488]" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          )}
          <span className="font-medium">{feedback.message}</span>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="w-full max-w-full flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-slate-200 shadow-sm">
        <div className="flex items-center gap-2 w-full sm:w-auto min-w-0 flex-1 max-w-md">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name, barcode, HSN code, category..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setScannerMode('search');
              setScannerOpen(true);
            }}
            className="px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-[#0D9488] text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
            title="Scan product barcode to search catalog"
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Scan</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <span className="text-xs text-slate-500 font-medium">Filter Category:</span>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="flex-1 sm:flex-initial min-w-0 bg-slate-50 border border-slate-200 text-xs text-slate-800 rounded-xl px-3 py-2 focus:outline-none focus:border-[#4338CA] focus:bg-white font-medium"
          >
            <option value="all">All Categories ({products.length})</option>
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ================= BULK ACTIONS BAR ================= */}
      {canEditProducts && selectedIds.length > 0 && (
        <div className="w-full max-w-full p-3.5 rounded-2xl bg-indigo-50/80 border border-indigo-200 flex flex-wrap items-center justify-between gap-3 shadow-sm animate-in fade-in duration-150">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#4338CA] text-white shadow-sm">
              <span>{selectedIds.length} selected</span>
            </span>
            <button
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold border border-slate-200 transition-colors flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5 text-slate-500" />
              <span>Clear</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 max-w-full">
            {/* Bulk Category Update */}
            <div className="flex flex-wrap items-center gap-1.5 bg-white border border-indigo-200 rounded-xl p-1 shadow-sm max-w-full">
              <span className="text-[11px] font-semibold text-slate-600 pl-2">Move Category:</span>
              <select
                value={bulkCategory}
                onChange={(e) => setBulkCategory(e.target.value)}
                className="min-w-0 max-w-full bg-transparent text-xs text-slate-800 font-medium px-2 py-1 focus:outline-none cursor-pointer"
              >
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <button
                onClick={handleBulkUpdateCategory}
                disabled={bulkUpdating}
                className="px-3 py-1 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold transition-colors flex items-center gap-1 shrink-0 disabled:opacity-60"
              >
                {bulkUpdating ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Updating...</span>
                  </>
                ) : (
                  <span>Apply</span>
                )}
              </button>
            </div>

            {/* Bulk Delete */}
            <button
              onClick={handleBulkDelete}
              disabled={bulkDeleting}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 disabled:opacity-60"
            >
              {bulkDeleting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Deleting...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Selected ({selectedIds.length})</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ================= PRODUCTS CATALOG TABLE ================= */}
      <div className="w-full max-w-full rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-16 text-center text-slate-500 text-xs flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
            <span>Loading store product master...</span>
          </div>
        ) : products.length === 0 ? (
          /* Empty state when 0 products exist in store */
          <div className="p-16 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] mx-auto">
              <Package className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">No products in your store master yet</h3>
              <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                Add your items to begin rapid 3-second counter barcode billing, stock management, and automatic GST calculation.
              </p>
            </div>
            <button
              onClick={openAddModal}
              className="px-5 py-2.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider inline-flex items-center gap-2 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Add Your First Product</span>
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs">
            No products match your search query "{searchQuery}".
          </div>
        ) : (
          <div className="w-full max-w-full overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[10px] font-semibold border-b border-slate-200">
                <tr>
                  <th className="w-10 px-2.5 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someVisibleSelected;
                      }}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA] cursor-pointer"
                      title={allVisibleSelected ? 'Deselect all visible' : 'Select all visible'}
                    />
                  </th>
                  <th className="px-3 py-3 min-w-[190px]">Product Name</th>
                  <th className="px-2.5 py-3 whitespace-nowrap">HSN Code</th>
                  <th className="px-2.5 py-3">Category / Subcategory</th>
                  <th className="px-2 py-3 text-center">Unit</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">MRP (₹)</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Selling Price (₹)</th>
                  <th className="px-2 py-3 text-right whitespace-nowrap">GST %</th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">Stock Qty</th>
                  {canEditProducts && (
                    <th className="px-3 py-3 text-center min-w-[175px] whitespace-nowrap">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((prod) => {
                  const isSelected = selectedIds.includes(prod.id);
                  const isLowStock = prod.stock_qty <= (prod.low_stock_alert || 0);
                  const parsedMrp = Number(prod.mrp) || 0;
                  const parsedSp = Number(prod.selling_price) || 0;
                  const discountDiff = parsedMrp > parsedSp ? parsedMrp - parsedSp : 0;

                  return (
                    <tr
                      key={prod.id}
                      onClick={() => canEditProducts && openEditModal(prod)}
                      className={
                        isSelected
                          ? `group bg-indigo-50/50 hover:bg-indigo-50/70 transition-colors ${canEditProducts ? 'cursor-pointer' : ''}`
                          : `group hover:bg-slate-50/80 transition-colors ${canEditProducts ? 'cursor-pointer' : ''}`
                      }
                    >
                      {/* Selection Checkbox */}
                      <td
                        className="w-10 px-2.5 py-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(prod.id)}
                          className="w-4 h-4 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA] cursor-pointer"
                        />
                      </td>

                      {/* Product Name + Barcode (Click row/name to Edit) */}
                      <td className="px-3 py-2.5 font-bold text-[#0F172A]">
                        <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 aspect-square bg-white border border-slate-200 rounded-lg p-1 overflow-hidden flex items-center justify-center shrink-0">
                            {prod.image_url ? (
                              <img
                                src={prod.image_url}
                                alt={prod.name}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <Package className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <span className="truncate block font-semibold text-slate-900 group-hover:text-[#4338CA] group-hover:underline text-xs transition-colors">
                              {prod.name}
                            </span>
                            {prod.barcode ? (
                              <span className="text-[10px] text-slate-400 font-mono flex items-center gap-1 mt-0.5">
                                <Barcode className="w-3 h-3 text-slate-400" />
                                {prod.barcode}
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400 italic">No barcode</span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* HSN CODE */}
                      <td className="px-2.5 py-2.5 font-mono text-slate-700 text-[11px]">
                        {prod.hsn_code ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-800 font-mono text-[11px] font-semibold">
                            <Tag className="w-3 h-3 text-slate-500" />
                            {prod.hsn_code}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-sans italic text-[11px]">—</span>
                        )}
                      </td>

                      {/* CATEGORY / SUBCATEGORY */}
                      <td className="px-2.5 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-[#4338CA] border border-indigo-100 max-w-[150px] truncate">
                            {prod.category || 'General Retail'}
                          </span>
                          {prod.sub_category ? (
                            <span className="text-[11px] text-slate-600 font-medium pl-0.5 max-w-[150px] truncate">
                              {prod.sub_category}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 pl-0.5 italic">—</span>
                          )}
                        </div>
                      </td>

                      {/* UNIT */}
                      <td className="px-2 py-2.5 text-center text-slate-600 font-mono text-[11px] uppercase font-bold">
                        <span>{prod.unit || 'PCS'}</span>
                        {prod.pcs_per_box && prod.pcs_per_box > 1 && (
                          <span className="block text-[9px] text-[#4338CA] font-medium tracking-tight">
                            ({prod.pcs_per_box} pcs/box)
                          </span>
                        )}
                      </td>

                      {/* MRP (₹) */}
                      <td className="px-2.5 py-2.5 text-right font-mono text-slate-600 font-medium text-[11px] whitespace-nowrap">
                        ₹{parsedMrp.toFixed(2)}
                      </td>

                      {/* SELLING PRICE (₹) */}
                      <td className="px-2.5 py-2.5 text-right font-mono font-bold text-[#4338CA] text-xs whitespace-nowrap">
                        ₹{parsedSp.toFixed(2)}
                        {discountDiff > 0 && (
                          <span className="block text-[10px] text-[#0D9488] font-semibold mt-0.5">
                            -₹{discountDiff.toFixed(2)} off
                          </span>
                        )}
                      </td>

                      {/* GST % */}
                      <td className="px-2 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold border border-slate-200">
                          {prod.gst_rate || 0}%
                        </span>
                      </td>

                      {/* STOCK QTY */}
                      <td className="px-2.5 py-2.5 text-right font-mono font-bold whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-1 rounded-lg text-[11px] ${isLowStock
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-slate-100 text-slate-800 border border-slate-200'
                            }`}
                        >
                          {prod.stock_qty} {(prod.unit || 'PCS').toUpperCase()}
                        </span>
                        {isLowStock && (
                          <span className="block text-[10px] text-amber-700 font-medium mt-0.5">
                            Low Stock Alert
                          </span>
                        )}
                      </td>

                      {/* ACTIONS */}
                      {canEditProducts && (
                        <td
                          className="px-3 py-2.5 text-center min-w-[175px] whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-center gap-1 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openWebSearchModal(prod, false)}
                              className="px-2 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 transition-colors inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
                              title="Find Web Image (1000×1000)"
                            >
                              <Globe className="w-3.5 h-3.5 shrink-0" />
                              <span>Find Web Image</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(prod)}
                              className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-[#4338CA] border border-slate-200 hover:border-indigo-200 transition-colors inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
                              title="Edit Product"
                            >
                              <Edit2 className="w-3 h-3 shrink-0" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(prod.id, prod.name)}
                              disabled={deletingId === prod.id}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition-colors shrink-0"
                              title="Delete Product"
                              aria-label={`Delete ${prod.name}`}
                            >
                              {deletingId === prod.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ================= MODAL: ADD / EDIT PRODUCT ================= */}
      {modalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 bg-slate-800/40 backdrop-blur-sm">
            <div className="relative w-full max-w-2xl max-h-[90dvh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[#0F172A]">
              {/* Pinned Modal Header */}
              <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shrink-0">
                    <Package className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#0F172A] truncate">
                      {editingProduct ? 'Edit Product Details' : 'Add New Product to Store'}
                    </h3>
                    <p className="text-[11px] text-slate-500 truncate">
                      Maintain accurate HSN, category, MRP, selling price, image, and stock levels
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 rounded-lg bg-white hover:bg-slate-200 text-slate-500 hover:text-slate-800 border border-slate-200 transition-colors shrink-0"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveProduct} className="flex flex-col flex-1 min-h-0 overflow-hidden">
                {/* Scrollable Body */}
                <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">
                  {/* Product Name */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                      Product Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Amul Butter Pasteurized 500g"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                    />
                  </div>

                  {/* Product Image (1000×1000 Cloudflare R2) */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                      Product Image (1000×1000 Studio Packshot)
                    </label>
                    <div className="flex items-center gap-3.5 p-3 rounded-xl border border-slate-200 bg-slate-50">
                      <div className="w-20 h-20 aspect-square bg-white border border-slate-200 rounded-xl p-1.5 overflow-hidden flex items-center justify-center shrink-0">
                        {imageUrl ? (
                          <img src={imageUrl} alt={name || 'Product'} className="w-full h-full object-contain" />
                        ) : (
                          <ImageIcon className="w-6 h-6 text-slate-300" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-[#4338CA] hover:bg-slate-100 shadow-xs transition-colors">
                            {uploadingImage ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>{uploadStatusLabel || 'Standardizing & Uploading...'}</span>
                              </>
                            ) : (
                              <>
                                <Upload className="w-3.5 h-3.5" />
                                <span>{imageUrl ? 'Replace Photo' : 'Upload Photo'}</span>
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*,.heic,.heif"
                              onChange={handleImageUpload}
                              disabled={uploadingImage}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => openWebSearchModal(editingProduct, true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs font-semibold text-[#4338CA] hover:bg-indigo-100 transition-colors"
                          >
                            <Globe className="w-3.5 h-3.5" />
                            <span>Find Web Image</span>
                          </button>
                          {imageUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setImageUrl('');
                                setImageStandardizedNote(null);
                              }}
                              className="text-[11px] text-rose-600 hover:underline font-medium"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 font-medium cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={removeBgStudioWhite}
                            onChange={(e) => setRemoveBgStudioWhite(e.target.checked)}
                            disabled={uploadingImage}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA]"
                          />
                          <Wand2 className="w-3 h-3 text-[#4338CA]" />
                          <span>Remove Background (Studio White)</span>
                        </label>
                        <p className="text-[10px] text-[#0D9488] font-medium">
                          {imageStandardizedNote || 'Auto-sized to 1000×1000 WebP (48px white padding)'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Row: Barcode & HSN Code */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        Barcode (EAN / UPC / SKU)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1">
                          <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                          <input
                            type="text"
                            value={barcode}
                            onChange={(e) => setBarcode(e.target.value)}
                            placeholder="e.g. 8901262010053"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setScannerMode('form');
                            setScannerOpen(true);
                          }}
                          className="px-2.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-[#0D9488] text-xs font-bold flex items-center gap-1 shrink-0 transition-colors"
                          title="Scan barcode using camera"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Scan</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        HSN / SAC Code
                      </label>
                      <div className="relative">
                        <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="text"
                          value={hsnCode}
                          onChange={(e) => setHsnCode(e.target.value)}
                          placeholder="e.g. 0405, 1901, 2106"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Row: Category & Subcategory */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                          Category *
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomCategory(!isCustomCategory);
                            if (!isCustomCategory) {
                              setCustomCategory('');
                            }
                          }}
                          className="text-[11px] font-semibold text-[#4338CA] hover:underline"
                        >
                          {isCustomCategory ? 'Choose Preset' : '+ Custom Category'}
                        </button>
                      </div>

                      {isCustomCategory ? (
                        <input
                          type="text"
                          required
                          value={customCategory}
                          onChange={(e) => setCustomCategory(e.target.value)}
                          placeholder="e.g. Ayurvedic, Cosmetics, Frozen Foods"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                        />
                      ) : (
                        <select
                          value={category}
                          onChange={(e) => {
                            if (e.target.value === '__custom__') {
                              setIsCustomCategory(true);
                              setCustomCategory('');
                            } else {
                              setCategory(e.target.value);
                            }
                            setSubCategory('');
                            setIsCustomSubCategory(false);
                            setCustomSubCategory('');
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white font-medium"
                        >
                          {availableCategories.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                          <option value="__custom__">+ Enter Custom Category...</option>
                        </select>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                          Subcategory
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomSubCategory(!isCustomSubCategory);
                            if (!isCustomSubCategory) {
                              setCustomSubCategory('');
                            }
                          }}
                          className="text-[11px] font-semibold text-[#4338CA] hover:underline"
                        >
                          {isCustomSubCategory ? 'Choose Preset' : '+ Custom Subcategory'}
                        </button>
                      </div>

                      {isCustomSubCategory ? (
                        <input
                          type="text"
                          value={customSubCategory}
                          onChange={(e) => setCustomSubCategory(e.target.value)}
                          placeholder="e.g. Butter, Fresh Cream, Wheat Atta"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                        />
                      ) : (
                        <select
                          value={subCategory}
                          onChange={(e) => {
                            if (e.target.value === '__custom__') {
                              setIsCustomSubCategory(true);
                              setCustomSubCategory('');
                            } else {
                              setSubCategory(e.target.value);
                            }
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white font-medium"
                        >
                          <option value="">— No Subcategory —</option>
                          {availableSubcategoriesForCategory.map((sc) => (
                            <option key={sc} value={sc}>
                              {sc}
                            </option>
                          ))}
                          <option value="__custom__">+ Enter Custom Subcategory...</option>
                        </select>
                      )}
                    </div>
                  </div>

                  {/* Row: Unit, MRP, Selling Price */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        Unit
                      </label>
                      <select
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white uppercase font-mono font-semibold"
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        MRP (₹) *
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={mrp}
                        onChange={(e) => setMrp(sanitizeDecimalInput(e.target.value))}
                        placeholder="275.00"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        Selling Price (₹) *
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        value={sellingPrice}
                        onChange={(e) => setSellingPrice(sanitizeDecimalInput(e.target.value))}
                        placeholder="260.00"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-[#4338CA] font-bold font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                      />
                    </div>
                  </div>

                  {/* Row: Purchase Price, GST %, Current Stock, Low Stock Alert */}
                  <div className={`grid ${canViewCost ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'} gap-3`}>
                    {canViewCost && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                          Purchase Price (₹)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={purchasePrice}
                          onChange={(e) => setPurchasePrice(sanitizeDecimalInput(e.target.value))}
                          placeholder="240.00"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        GST Rate (%)
                      </label>
                      <select
                        value={gstRate}
                        onChange={(e) => setGstRate(Number(e.target.value))}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white font-mono font-semibold"
                      >
                        {GST_RATES.map((r) => (
                          <option key={r} value={r}>
                            {r}% GST
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        Current Stock Qty
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={stockQty}
                        onChange={(e) => setStockQty(sanitizeDecimalInput(e.target.value))}
                        placeholder="50"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        Low Stock Alert
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={lowStockAlert}
                        onChange={(e) => setLowStockAlert(sanitizeDecimalInput(e.target.value))}
                        placeholder="10"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                      />
                    </div>
                  </div>
                </div>

                {/* Pinned Modal Actions Footer */}
                <div className="shrink-0 px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-sm disabled:opacity-50 transition-colors"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving Changes...</span>
                      </>
                    ) : (
                      <span>{editingProduct ? 'Save Changes' : 'Add to Catalog'}</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
      {/* ================= MODAL: FIND STUDIO PRODUCT IMAGE ================= */}
      {webSearchModalOpen &&
        createPortal(
          <div
            onPaste={handleModalPaste}
            className="fixed inset-0 z-[110] bg-slate-800/40 backdrop-blur-sm flex items-center justify-center p-4"
          >
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#4338CA] shrink-0" />
                  <span>Find Studio Image</span>
                </h3>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                  {webSearchTargetProduct?.name ||
                    name ||
                    'Shared Studio Pool + Indian Quick-Commerce Packshots (1000×1000 WebP)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWebSearchModalOpen(false)}
                disabled={savingWebImage}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-200/60"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
              {/* Editable Search Bar (Pre-cleaned of @ MRP / G/P codes) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void executeWebImageSearch(webSearchQuery, webSearchBarcode);
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={webSearchQuery}
                    onChange={(e) => setWebSearchQuery(e.target.value)}
                    placeholder="Edit product name (e.g., Amul Butter 500g)..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                  />
                </div>
                <input
                  type="text"
                  value={webSearchBarcode}
                  onChange={(e) => setWebSearchBarcode(e.target.value)}
                  placeholder="Barcode (optional)"
                  className="w-full sm:w-40 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={webSearchLoading || savingWebImage}
                  className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50 shrink-0 whitespace-nowrap"
                >
                  {webSearchLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Searching...</span>
                    </>
                  ) : (
                    <>
                      <Globe className="w-3.5 h-3.5" />
                      <span>Search E-Commerce</span>
                    </>
                  )}
                </button>
              </form>

              {(webSearchMissingApiKey || webSearchQuotaExhausted) && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {webSearchQuotaExhausted ? (
                      <>
                        <strong className="font-semibold">E-Commerce Search Quota Reached:</strong>{' '}
                        Use <strong className="font-semibold">Search Google Images ↗</strong> and{' '}
                        <strong className="font-semibold">Paste Image (Ctrl+V)</strong> below at ₹0 cost.
                      </>
                    ) : (
                      <>
                        <strong className="font-semibold">Serper API key not configured:</strong>{' '}
                        Add <code className="font-mono">SERPER_API_KEY</code> in Vercel env for automatic Blinkit/BigBasket/Amazon.in search, or use the ₹0 Paste/Google Images bar below.
                      </>
                    )}
                  </span>
                </div>
              )}

              {webSearchError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{webSearchError}</span>
                </div>
              )}

              {/* Step 1: Shared Nivo POS R2 Pool Matches */}
              {poolCandidates.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 text-[#0D9488] border border-teal-200 text-[11px] font-bold">
                      <Sparkles className="w-3 h-3" />
                      <span>Instant • Nivo Studio Pool</span>
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Zero API credits • Click to select or search web above
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {poolCandidates.map((candidate) => {
                      const isSelected =
                        !pastedPreview &&
                        selectedCandidate?.imageUrl === candidate.imageUrl &&
                        Boolean(selectedCandidate?.isPool);

                      return (
                        <button
                          key={`pool-${candidate.imageUrl}`}
                          type="button"
                          onClick={() => {
                            setSelectedCandidate(candidate);
                            setPastedPreview(null);
                          }}
                          className={`group relative text-left flex flex-col gap-1.5 p-2 rounded-xl border transition-all bg-white ${isSelected
                            ? 'border-[#0D9488] ring-2 ring-teal-200 shadow-sm'
                            : 'border-slate-200 hover:border-teal-300'
                            }`}
                        >
                          <div className="w-full aspect-square bg-white border border-slate-100 rounded-xl p-2 flex items-center justify-center overflow-hidden relative">
                            <img
                              src={candidate.imageUrl}
                              alt={candidate.title}
                              className="w-full h-full object-contain"
                            />
                            {isSelected && (
                              <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#0D9488] text-white flex items-center justify-center shadow-xs">
                                <Check className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-teal-50 text-[#0D9488] border border-teal-200 truncate max-w-full">
                              Instant • Pool
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                              1000×1000
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Step 2: Quick-Commerce Web Packshots Grid */}
              {webSearchLoading ? (
                <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[#4338CA]" />
                  <span>Searching Blinkit, Zepto, BigBasket, JioMart & Amazon.in packshots...</span>
                </div>
              ) : webSearchCandidates.length > 0 ? (
                <div className="space-y-2">
                  {poolCandidates.length > 0 && (
                    <p className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                      Quick-Commerce & E-Commerce Results
                    </p>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {webSearchCandidates.map((candidate) => {
                      const isSelected =
                        !pastedPreview &&
                        !selectedCandidate?.isPool &&
                        selectedCandidate?.imageUrl === candidate.imageUrl;
                      const hasDimensions =
                        typeof candidate.width === 'number' &&
                        candidate.width > 0 &&
                        typeof candidate.height === 'number' &&
                        candidate.height > 0;
                      const isHighRes =
                        hasDimensions &&
                        Math.min(candidate.width as number, candidate.height as number) >= 500;
                      const sourceBadgeLabel = formatRetailSourceLabel(
                        candidate.domain,
                        candidate.source
                      );

                      return (
                        <button
                          key={candidate.imageUrl}
                          type="button"
                          onClick={() => {
                            setSelectedCandidate(candidate);
                            setPastedPreview(null);
                          }}
                          className={`group relative text-left flex flex-col gap-1.5 p-2 rounded-xl border transition-all bg-white ${isSelected
                            ? 'border-[#4338CA] ring-2 ring-indigo-200 shadow-sm'
                            : 'border-slate-200 hover:border-indigo-300'
                            }`}
                        >
                          <div className="w-full aspect-square bg-white border border-slate-100 rounded-xl p-2 flex items-center justify-center overflow-hidden relative">
                            <img
                              src={candidate.thumbnailUrl || candidate.imageUrl}
                              alt={candidate.title}
                              onError={(e) => {
                                const img = e.currentTarget;
                                if (!img.dataset.proxied) {
                                  img.dataset.proxied = '1';
                                  img.src = `/api/proxy-image?url=${encodeURIComponent(
                                    candidate.imageUrl
                                  )}`;
                                }
                              }}
                              className="w-full h-full object-contain"
                            />
                            {isSelected && (
                              <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#4338CA] text-white flex items-center justify-center shadow-xs">
                                <Check className="w-3 h-3" />
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-1 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 text-[#4338CA] border border-indigo-200 truncate max-w-[90px]">
                              {sourceBadgeLabel}
                            </span>
                            {hasDimensions && (
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold border ${isHighRes
                                  ? 'bg-teal-50 text-[#0D9488] border-teal-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                                  }`}
                              >
                                {isHighRes
                                  ? `${candidate.width}×${candidate.height}`
                                  : `Low • ${candidate.width}×${candidate.height}`}
                              </span>
                            )}
                          </div>

                          <p className="text-[10px] text-slate-600 line-clamp-2 leading-snug">
                            {candidate.title}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : webSearchHasQueriedApi && poolCandidates.length === 0 ? (
                <div className="py-8 text-center border border-dashed border-slate-200 rounded-2xl bg-slate-50/60 space-y-1.5 px-4">
                  <ImageIcon className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="text-xs font-semibold text-[#0F172A]">No quick-commerce images found</p>
                  <p className="text-[11px] text-slate-500">
                    Try simplifying the query above, or paste any product image / URL below.
                  </p>
                </div>
              ) : null}

              {/* Pasted Image Standardized 1000x1000 Preview */}
              {pastedPreview && (
                <div className="p-3 rounded-xl border-2 border-[#4338CA] bg-indigo-50/30 flex items-center gap-3">
                  <div className="w-16 h-16 aspect-square bg-white border border-slate-200 rounded-xl p-1 flex items-center justify-center shrink-0 overflow-hidden">
                    <img
                      src={pastedPreview.standardized.dataUrl}
                      alt="Pasted studio preview"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-full bg-teal-50 text-[#0D9488] border border-teal-200 text-[10px] font-bold">
                        Ready: 1000×1000 {pastedPreview.standardized.mimeType === 'image/jpeg' ? 'JPEG' : 'WebP'} • {pastedPreview.standardized.sizeKB} KB
                      </span>
                      <span className="text-[10px] font-semibold text-[#4338CA]">
                        {pastedPreview.sourceLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1">
                      Selected for upload — click <strong className="text-[#0F172A]">Confirm &amp; Save (1000×1000)</strong> below.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPastedPreview(null)}
                    className="p-1 text-slate-400 hover:text-rose-600"
                    title="Discard pasted image"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Step 3: Always-Visible ₹0 Paste & Google Images Fallback Bar */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0F172A]">
                    <ClipboardPaste className="w-3.5 h-3.5 text-[#4338CA]" />
                    <span>Zero-Cost Fallback: Paste Image (Ctrl+V) or Image URL</span>
                  </div>
                  <a
                    href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(
                      (webSearchQuery || webSearchTargetProduct?.name || name || 'product') +
                      ' india product'
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4338CA] hover:underline"
                  >
                    <span>Search Google Images</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    data-paste-input="true"
                    value={pastedUrlInput}
                    onChange={(e) => setPastedUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleLoadPastedImageUrl();
                      }
                    }}
                    placeholder="Press Ctrl+V to paste a copied image or paste an https:// image URL..."
                    className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleLoadPastedImageUrl()}
                    disabled={pastingLoading || !pastedUrlInput.trim()}
                    className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    {pastingLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4338CA]" />
                        <span>Loading...</span>
                      </>
                    ) : (
                      <span>Load URL</span>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Standardized to <strong className="text-[#0F172A]">1000×1000 WebP</strong> on Cloudflare R2 before saving
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setWebSearchModalOpen(false)}
                  disabled={savingWebImage}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmAndSaveWebImage}
                  disabled={(!selectedCandidate && !pastedPreview) || savingWebImage}
                  className="px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50 transition-colors"
                >
                  {savingWebImage ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Standardizing &amp; Saving...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Confirm &amp; Save (1000×1000)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* Cross-Browser Camera Barcode Scanner Modal */}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(scannedCode) => {
          if (scannerMode === 'form') {
            setBarcode(scannedCode);
          } else {
            setSearchQuery(scannedCode);
          }
        }}
        title={scannerMode === 'form' ? 'Scan Product Barcode' : 'Scan Barcode to Filter Catalog'}
        subtitle="Autofills scanned EAN / UPC / Code-128 barcode immediately"
      />
    </div>
  );
};

// Backwards-compatible alias for existing imports
export const ProductsCatalog = ProductMaster;
