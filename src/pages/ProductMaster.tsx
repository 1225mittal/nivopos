import React, { useState, useEffect, useMemo } from 'react';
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
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Product } from '../types';
import { uploadToR2 } from '../lib/r2Upload';
import { standardizeProductImage } from '../utils/standardizeProductImage';

interface WebImageCandidate {
  title: string;
  imageUrl: string;
  thumbnailUrl: string;
  width: number | null;
  height: number | null;
  source: string;
}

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
  const [products, setProducts] = useState<Product[]>([]);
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
  const [unit, setUnit] = useState('pcs');
  const [mrp, setMrp] = useState<string>('');
  const [sellingPrice, setSellingPrice] = useState<string>('');
  const [purchasePrice, setPurchasePrice] = useState<string>('');
  const [gstRate, setGstRate] = useState<number>(5);
  const [stockQty, setStockQty] = useState<string>('0');
  const [lowStockAlert, setLowStockAlert] = useState<string>('10');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageStandardizedNote, setImageStandardizedNote] = useState<string | null>(null);

  // Find Web Image Modal State
  const [webSearchModalOpen, setWebSearchModalOpen] = useState(false);
  const [webSearchTargetProduct, setWebSearchTargetProduct] = useState<Product | null>(null);
  const [webSearchFromEditModal, setWebSearchFromEditModal] = useState(false);
  const [webSearchQuery, setWebSearchQuery] = useState('');
  const [webSearchBarcode, setWebSearchBarcode] = useState('');
  const [webSearchLoading, setWebSearchLoading] = useState(false);
  const [webSearchCandidates, setWebSearchCandidates] = useState<WebImageCandidate[]>([]);
  const [webSearchMissingApiKey, setWebSearchMissingApiKey] = useState(false);
  const [webSearchError, setWebSearchError] = useState<string | null>(null);
  const [selectedWebCandidateUrl, setSelectedWebCandidateUrl] = useState<string | null>(null);
  const [savingWebImage, setSavingWebImage] = useState(false);

  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCategory, setBulkCategory] = useState<string>(DEFAULT_CATEGORIES[0]);
  const [bulkUpdating, setBulkUpdating] = useState<boolean>(false);
  const [bulkDeleting, setBulkDeleting] = useState<boolean>(false);

  // Fetch real products for this store
  const fetchProducts = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('store_id', currentUser.id)
        .order('name', { ascending: true });

      if (error) {
        throw error;
      }

      setProducts(data || []);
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

  // Dynamic categories available across existing products and defaults
  const availableCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    products.forEach((p) => {
      if (p.category && p.category.trim()) {
        set.add(p.category.trim());
      }
    });
    return Array.from(set);
  }, [products]);

  const openAddModal = () => {
    setEditingProduct(null);
    setName('');
    setBarcode('');
    setHsnCode('');
    setCategory(DEFAULT_CATEGORIES[0]);
    setIsCustomCategory(false);
    setCustomCategory('');
    setSubCategory('');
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
    setEditingProduct(p);
    setName(p.name || '');
    setBarcode(p.barcode || '');
    setHsnCode(p.hsn_code || '');

    const cat = p.category || DEFAULT_CATEGORIES[0];
    if (availableCategories.includes(cat)) {
      setCategory(cat);
      setIsCustomCategory(false);
      setCustomCategory('');
    } else {
      setCategory('__custom__');
      setIsCustomCategory(true);
      setCustomCategory(cat);
    }

    setSubCategory(p.sub_category || '');
    setUnit(p.unit || 'pcs');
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

  // Standardize manual/camera product photo to 1000x1000 WebP before uploading to Cloudflare R2
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImage(true);
    setImageStandardizedNote(null);
    try {
      const standardized = await standardizeProductImage(file);
      const ext = standardized.mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const baseName =
        file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'product';
      const stdFile = new File([standardized.blob], `${baseName}-1000x1000.${ext}`, {
        type: standardized.mimeType,
      });

      const { publicUrl, fileKey } = await uploadToR2({
        file: stdFile,
        storeId: currentUser.id,
        folder: 'products',
      });
      setImageUrl(publicUrl || fileKey);
      setImageStandardizedNote(
        `Auto-sized to 1000×1000 ${ext === 'webp' ? 'WebP' : 'JPEG'} (${standardized.sizeKB} KB)`
      );
    } catch (err: any) {
      console.error('[ProductMaster] Error standardizing/uploading product image:', err);
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to standardize and upload product image to Cloudflare R2.',
      });
    } finally {
      setUploadingImage(false);
    }
  };

  // Execute web product image search
  const executeWebImageSearch = async (queryText: string, barcodeText: string) => {
    const cleanQuery = queryText.trim();
    const cleanBarcode = barcodeText.trim();
    if (!cleanQuery && !cleanBarcode) {
      setWebSearchError('Enter a product name or barcode to search.');
      return;
    }

    setWebSearchLoading(true);
    setWebSearchError(null);
    setSelectedWebCandidateUrl(null);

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
    } catch (err: any) {
      console.error('[ProductMaster] Web image search error:', err);
      setWebSearchError(err?.message || 'Failed to fetch web product images.');
      setWebSearchCandidates([]);
    } finally {
      setWebSearchLoading(false);
    }
  };

  // Open Find Web Image Modal from product row or Edit Product modal
  const openWebSearchModal = (product: Product | null, fromEditModal = false) => {
    const initialQuery = product ? product.name || '' : name.trim();
    const initialBarcode = product ? product.barcode || '' : barcode.trim();

    setWebSearchTargetProduct(product);
    setWebSearchFromEditModal(fromEditModal);
    setWebSearchQuery(initialQuery);
    setWebSearchBarcode(initialBarcode);
    setWebSearchCandidates([]);
    setWebSearchMissingApiKey(false);
    setWebSearchError(null);
    setSelectedWebCandidateUrl(null);
    setWebSearchModalOpen(true);

    if (initialQuery.trim() || initialBarcode.trim()) {
      void executeWebImageSearch(initialQuery, initialBarcode);
    }
  };

  // Confirm selected web image: proxy download -> 1000x1000 WebP -> R2 upload -> scoped DB update
  const handleConfirmAndSaveWebImage = async () => {
    if (!selectedWebCandidateUrl || !currentUser?.id) return;

    setSavingWebImage(true);
    setWebSearchError(null);

    try {
      const proxyUrl = `/api/proxy-image?url=${encodeURIComponent(selectedWebCandidateUrl)}`;
      const proxyRes = await fetch(proxyUrl);
      if (!proxyRes.ok) {
        const errBody = await proxyRes.json().catch(() => null);
        throw new Error(
          errBody?.error || `Failed to download selected web image (HTTP ${proxyRes.status}).`
        );
      }

      const rawBlob = await proxyRes.blob();
      const standardized = await standardizeProductImage(rawBlob);
      const ext = standardized.mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const labelSource =
        webSearchTargetProduct?.name || webSearchQuery || webSearchBarcode || 'product';
      const slug = labelSource.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 40) || 'product';
      const stdFile = new File([standardized.blob], `${slug}-1000x1000.${ext}`, {
        type: standardized.mimeType,
      });

      const { publicUrl, fileKey } = await uploadToR2({
        file: stdFile,
        storeId: currentUser.id,
        folder: 'products',
      });
      const finalUrl = publicUrl || fileKey;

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
          `Auto-sized to 1000×1000 ${ext === 'webp' ? 'WebP' : 'JPEG'} (${standardized.sizeKB} KB)`
        );
      }

      setWebSearchModalOpen(false);
      setFeedback({
        type: 'success',
        message:
          standardized.mimeType === 'image/jpeg'
            ? `Saved 1000×1000 JPEG image (${standardized.sizeKB} KB)`
            : `Saved 1000×1000 WebP image (${standardized.sizeKB} KB)`,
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
    const buyVal = purchasePrice.trim() !== '' ? parseFloat(purchasePrice) || null : null;
    const stockVal = parseFloat(stockQty) || 0;
    const lowAlertVal = parseFloat(lowStockAlert) || 5;

    const finalCategory = isCustomCategory
      ? customCategory.trim() || 'General Retail'
      : category.trim();

    const payload: any = {
      store_id: currentUser.id,
      name: name.trim(),
      barcode: barcode.trim() || null,
      hsn_code: hsnCode.trim() || null,
      category: finalCategory,
      sub_category: subCategory.trim() || null,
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

          <button
            onClick={openAddModal}
            className="px-4 py-2.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Product</span>
          </button>
        </div>
      </div>

      {/* Notifications */}
      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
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
        <div className="relative w-full sm:w-96 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, barcode, HSN code, category..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
          />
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
      {selectedIds.length > 0 && (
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
                  <th className="w-10 px-3 py-3 text-center">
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
                  <th className="px-4 py-3">Product Name</th>
                  <th className="px-4 py-3">HSN Code</th>
                  <th className="px-4 py-3">Category / Subcategory</th>
                  <th className="px-4 py-3 text-center">Unit</th>
                  <th className="px-4 py-3 text-right">MRP (₹)</th>
                  <th className="px-4 py-3 text-right">Selling Price (₹)</th>
                  <th className="px-4 py-3 text-right">GST %</th>
                  <th className="px-4 py-3 text-right">Stock Qty</th>
                  <th className="px-4 py-3 text-center">Actions</th>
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
                      className={
                        isSelected
                          ? 'bg-indigo-50/50 hover:bg-indigo-50/70 transition-colors'
                          : 'hover:bg-slate-50/80 transition-colors'
                      }
                    >
                      {/* Selection Checkbox */}
                      <td className="w-10 px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(prod.id)}
                          className="w-4 h-4 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA] cursor-pointer"
                        />
                      </td>

                      {/* Product Name + Barcode */}
                      <td className="px-4 py-3 font-bold text-[#0F172A]">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <div className="w-12 h-12 aspect-square bg-white border border-slate-200 rounded-lg p-1 overflow-hidden flex items-center justify-center shrink-0">
                            {prod.image_url ? (
                              <img
                                src={prod.image_url}
                                alt={prod.name}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <Package className="w-5 h-5 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <span className="truncate block font-semibold text-slate-900 text-xs">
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
                      <td className="px-4 py-3 font-mono text-slate-700 text-[11px]">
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
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-[#4338CA] border border-indigo-100 max-w-[180px] truncate">
                            {prod.category || 'General Retail'}
                          </span>
                          {prod.sub_category ? (
                            <span className="text-[11px] text-slate-600 font-medium pl-0.5 max-w-[180px] truncate">
                              {prod.sub_category}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 pl-0.5 italic">—</span>
                          )}
                        </div>
                      </td>

                      {/* UNIT */}
                      <td className="px-4 py-3 text-center text-slate-600 font-mono text-[11px] uppercase font-bold">
                        <span>{prod.unit || 'PCS'}</span>
                        {prod.pcs_per_box && prod.pcs_per_box > 1 && (
                          <span className="block text-[9px] text-[#4338CA] font-medium tracking-tight">
                            ({prod.pcs_per_box} pcs/box)
                          </span>
                        )}
                      </td>

                      {/* MRP (₹) */}
                      <td className="px-4 py-3 text-right font-mono text-slate-600 font-medium text-[11px]">
                        ₹{parsedMrp.toFixed(2)}
                      </td>

                      {/* SELLING PRICE (₹) */}
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#4338CA] text-xs">
                        ₹{parsedSp.toFixed(2)}
                        {discountDiff > 0 && (
                          <span className="block text-[10px] text-[#0D9488] font-semibold mt-0.5">
                            -₹{discountDiff.toFixed(2)} off
                          </span>
                        )}
                      </td>

                      {/* GST % */}
                      <td className="px-4 py-3 text-right font-mono text-slate-700">
                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold border border-slate-200">
                          {prod.gst_rate || 0}%
                        </span>
                      </td>

                      {/* STOCK QTY */}
                      <td className="px-4 py-3 text-right font-mono font-bold">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-lg text-[11px] ${
                            isLowStock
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
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openWebSearchModal(prod, false)}
                            className="px-2 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 transition-colors inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap"
                            title="Find Web Image (1000×1000)"
                          >
                            <Globe className="w-3.5 h-3.5 shrink-0" />
                            <span className="hidden xl:inline">Find Web Image</span>
                          </button>
                          <button
                            onClick={() => openEditModal(prod)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-[#4338CA] border border-slate-200 hover:border-indigo-200 transition-colors"
                            title="Edit Product"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(prod.id, prod.name)}
                            disabled={deletingId === prod.id}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition-colors"
                            title="Delete Product"
                          >
                            {deletingId === prod.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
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

      {/* ================= MODAL: ADD / EDIT PRODUCT ================= */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm overflow-y-auto">
          <div className="relative w-full max-w-xl bg-white border border-slate-200 rounded-3xl p-6 sm:p-7 shadow-2xl z-10 my-auto text-slate-900 space-y-4">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA]">
                  <Package className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0F172A]">
                    {editingProduct ? 'Edit Catalog Product' : 'Add New Product to Store'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Maintain accurate HSN, category, MRP, selling price, and stock levels
                  </p>
                </div>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4">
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

              {/* Product Image (Cloudflare R2) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  Product Image (1000×1000 WebP on Cloudflare R2)
                </label>
                <div className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                  <div className="w-12 h-12 aspect-square bg-white border border-slate-200 rounded-lg p-1 overflow-hidden flex items-center justify-center shrink-0">
                    {imageUrl ? (
                      <img src={imageUrl} alt={name || 'Product'} className="w-full h-full object-contain" />
                    ) : (
                      <ImageIcon className="w-5 h-5 text-slate-300" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-[#4338CA] hover:bg-slate-100 shadow-xs transition-colors">
                        {uploadingImage ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Standardizing & Uploading...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-3.5 h-3.5" />
                            <span>{imageUrl ? 'Change Photo' : 'Upload Photo'}</span>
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
                  <div className="relative">
                    <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={barcode}
                      onChange={(e) => setBarcode(e.target.value)}
                      placeholder="e.g. 8901262010053"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                    />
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
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    Subcategory (Product Type)
                  </label>
                  <input
                    type="text"
                    value={subCategory}
                    onChange={(e) => setSubCategory(e.target.value)}
                    placeholder="e.g. Butter, Fresh Cream, Wheat Atta"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                  />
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

              {/* Row: Purchase Rate, GST %, Current Stock, Low Stock Alert */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    Purchase Rate (₹)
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

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                    GST Rate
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
                    Current Stock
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

              {/* Modal Actions */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors"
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
                      <span>Saving to Catalog...</span>
                    </>
                  ) : (
                    <span>{editingProduct ? 'Save Changes' : 'Add to Catalog'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ================= MODAL: FIND WEB PRODUCT IMAGE ================= */}
      {webSearchModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-800/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#4338CA] shrink-0" />
                  <span>Find Web Product Image</span>
                </h3>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                  {webSearchTargetProduct?.name || name || 'Clean internal codes and select a clean product shot (saved as 1000×1000 WebP)'}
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

            <div className="p-6 overflow-y-auto space-y-4">
              {/* Editable Search Bar */}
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
                    placeholder="Edit product query (e.g., Amul Butter 500g)..."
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
                  className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50 shrink-0"
                >
                  {webSearchLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Searching...</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-3.5 h-3.5" />
                      <span>Search</span>
                    </>
                  )}
                </button>
              </form>

              {webSearchMissingApiKey && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong className="font-semibold">Serper Google Images key not configured:</strong>{' '}
                    Showing barcode lookup results from OpenFoodFacts only. Add <code className="font-mono">SERPER_API_KEY</code> in Vercel environment variables for full India web search.
                  </span>
                </div>
              )}

              {webSearchError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{webSearchError}</span>
                </div>
              )}

              {webSearchLoading ? (
                <div className="py-14 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[#4338CA]" />
                  <span>Searching OpenFoodFacts & India retail imagery...</span>
                </div>
              ) : webSearchCandidates.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-slate-200 rounded-2xl bg-slate-50/60 space-y-1.5 px-4">
                  <ImageIcon className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="text-xs font-semibold text-[#0F172A]">No product images found</p>
                  <p className="text-[11px] text-slate-500">
                    Remove internal store codes (like G/P or @ 495 MRP) above and click Search again.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {webSearchCandidates.map((candidate) => {
                    const isSelected = selectedWebCandidateUrl === candidate.imageUrl;
                    const hasDimensions =
                      typeof candidate.width === 'number' &&
                      candidate.width > 0 &&
                      typeof candidate.height === 'number' &&
                      candidate.height > 0;
                    const isHighRes =
                      hasDimensions &&
                      Math.min(candidate.width as number, candidate.height as number) >= 500;

                    return (
                      <button
                        key={candidate.imageUrl}
                        type="button"
                        onClick={() => setSelectedWebCandidateUrl(candidate.imageUrl)}
                        className={`group relative text-left flex flex-col gap-1.5 p-2 rounded-xl border transition-all bg-white ${
                          isSelected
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
                                img.src = `/api/proxy-image?url=${encodeURIComponent(candidate.imageUrl)}`;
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
                          {hasDimensions ? (
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold border ${
                                isHighRes
                                  ? 'bg-teal-50 text-[#0D9488] border-teal-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                              }`}
                            >
                              {isHighRes
                                ? `${candidate.width}×${candidate.height}`
                                : `Low Res • ${candidate.width}×${candidate.height}`}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 truncate max-w-full">
                              {candidate.source}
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
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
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
                  disabled={!selectedWebCandidateUrl || savingWebImage}
                  className="px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50 transition-colors"
                >
                  {savingWebImage ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Standardizing & Saving...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Confirm & Save (1000×1000)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Backwards-compatible alias for existing imports
export const ProductsCatalog = ProductMaster;
