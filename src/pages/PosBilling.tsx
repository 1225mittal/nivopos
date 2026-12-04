import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  ScanLine,
  Search,
  Plus,
  Trash2,
  Printer,
  Share2,
  Smartphone,
  CreditCard,
  Banknote,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  X,
  ExternalLink,
  Loader2,
  Sparkles,
  ArrowRight,
  User,
  Phone,
  Receipt,
  RotateCcw,
  Copy,
  Check,
  Percent,
  Building2,
  MapPin,
  PauseCircle,
  Calendar,
  FileText,
  Package,
  Camera,
  LayoutGrid,
  Milk,
  Droplets,
  Cookie,
  CupSoda,
  Wheat,
  SprayCan,
  UtensilsCrossed,
  Minus,
  Truck,
  Pencil,
  Zap,
  ArrowUpDown,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import {
  Product,
  ProductCategory,
  StoreProfile,
  Invoice,
  InvoiceItem,
  StoreBankAccount,
} from '../types';
import { ThermalReceipt } from '../components/ThermalReceipt';
import { A4TaxInvoice } from '../components/A4TaxInvoice';
import { getCategoryIconComponent } from '../utils/categoryIcons';
import { useStorePermissions } from '../hooks/useStorePermissions';
import {
  PairAffinityMap,
  computeSmartVelocityScore,
  mergeCachedMetricsIntoProducts,
  loadPairAffinityMap,
  backfillStoreLearningIfNeeded,
  getCoPurchaseRecommendations,
  applyOptimisticCheckoutLearning,
  persistCheckoutLearningToSupabase,
} from '../utils/posLearningEngine';

export interface HeldBill {
  id: string;
  timestamp: string;
  createdAtFormatted: string;
  billNumber?: string;
  billDate?: string;
  printA4Format?: boolean;
  customerName: string;
  customerPhone: string;
  customerGstin: string;
  customerAddress: string;
  vehicleNumber?: string;
  ewayBillNumber?: string;
  cart: CartItem[];
  discountInput: number | '';
  taxMode: 'inclusive' | 'exclusive';
  paymentMode: 'UPI' | 'Cash' | 'Card' | 'Udhar Khata';
  bankAccountLabel?: string;
  itemCount: number;
  totalQty: number;
  totalAmount: number;
}

export interface CartItem {
  cart_id: string;
  product_id?: string | null;
  name: string;
  unit: string;
  price: number;
  qty: number;
  gst_rate: number;
  taxable_amount: number;
  gst_amount: number;
  line_total: number;
  hsn_code?: string;
  mrp?: number;
  image_url?: string | null;
}

interface PosBillingProps {
  currentUser: any;
  userProfile: StoreProfile | null;
  onNavigateToProducts: () => void;
  onNavigateToSettings: () => void;
  isSidebarCollapsed?: boolean;
}

const getCategoryVisual = (categoryName: string, iconKey?: string | null) => {
  const lower = categoryName.toLowerCase();
  const Icon = getCategoryIconComponent(iconKey, categoryName);
  if (categoryName === '__ALL__') {
    return { Icon, bgClass: 'bg-indigo-50', textClass: 'text-[#4338CA]' };
  }
  if (lower.includes('dairy') || lower.includes('milk') || lower.includes('bakery') || lower.includes('egg')) {
    return { Icon, bgClass: 'bg-sky-50', textClass: 'text-sky-700' };
  }
  if (lower.includes('oil') || lower.includes('ghee')) {
    return { Icon, bgClass: 'bg-amber-50', textClass: 'text-amber-700' };
  }
  if (lower.includes('snack') || lower.includes('biscuit') || lower.includes('confec') || lower.includes('sweet')) {
    return { Icon, bgClass: 'bg-rose-50', textClass: 'text-rose-600' };
  }
  if (lower.includes('beverage') || lower.includes('tea') || lower.includes('coffee') || lower.includes('drink')) {
    return { Icon, bgClass: 'bg-teal-50', textClass: 'text-[#0D9488]' };
  }
  if (lower.includes('grain') || lower.includes('rice') || lower.includes('atta') || lower.includes('staple') || lower.includes('grocery')) {
    return { Icon, bgClass: 'bg-amber-50', textClass: 'text-amber-700' };
  }
  if (lower.includes('clean') || lower.includes('household') || lower.includes('personal') || lower.includes('hygiene')) {
    return { Icon, bgClass: 'bg-indigo-50', textClass: 'text-[#4338CA]' };
  }
  if (lower.includes('spice') || lower.includes('masala') || lower.includes('food') || lower.includes('packaged')) {
    return { Icon, bgClass: 'bg-teal-50', textClass: 'text-[#0D9488]' };
  }
  return { Icon, bgClass: 'bg-slate-100', textClass: 'text-slate-700' };
};

const INITIAL_FALLBACK_STYLES = [
  'bg-indigo-50 text-[#4338CA] border-indigo-100',
  'bg-teal-50 text-[#0D9488] border-teal-100',
  'bg-amber-50 text-amber-700 border-amber-100',
  'bg-sky-50 text-sky-700 border-sky-100',
  'bg-rose-50 text-rose-600 border-rose-100',
];

const getProductInitialStyle = (productName: string) => {
  let hash = 0;
  for (let i = 0; i < productName.length; i += 1) {
    hash = (hash * 31 + productName.charCodeAt(i)) >>> 0;
  }
  return INITIAL_FALLBACK_STYLES[hash % INITIAL_FALLBACK_STYLES.length];
};

// Pure helper to compute line item values based on tax mode (zero allocations during re-renders)
const calculateItemValues = (
  price: number,
  qty: number,
  gstRate: number,
  mode: 'inclusive' | 'exclusive'
) => {
  const safePrice = Number(price) || 0;
  const safeQty = Number(qty) || 0;
  const safeGst = Number(gstRate) || 0;

  if (mode === 'inclusive') {
    const lineTotal = safePrice * safeQty;
    const taxable = safeGst > 0 ? lineTotal / (1 + safeGst / 100) : lineTotal;
    const gst = lineTotal - taxable;
    return {
      taxable_amount: Math.round(taxable * 100) / 100,
      gst_amount: Math.round(gst * 100) / 100,
      line_total: Math.round(lineTotal * 100) / 100,
    };
  } else {
    const taxable = safePrice * safeQty;
    const gst = (taxable * safeGst) / 100;
    const lineTotal = taxable + gst;
    return {
      taxable_amount: Math.round(taxable * 100) / 100,
      gst_amount: Math.round(gst * 100) / 100,
      line_total: Math.round(lineTotal * 100) / 100,
    };
  }
};

export const PosBilling: React.FC<PosBillingProps> = ({
  currentUser,
  userProfile,
  onNavigateToProducts,
  onNavigateToSettings,
  isSidebarCollapsed = false,
}) => {
  const { hasPermission, staffSession } = useStorePermissions();
  const canEditPrice = hasPermission('pos_edit_price');
  const canApplyDiscount = hasPermission('pos_apply_discount');
  const canClearCart = hasPermission('pos_clear_cart');
  const canEnterVehicleEway = hasPermission('sales_vehicle_eway');

  // Store products & ordered categories from public.products / public.product_categories
  const [storeProducts, setStoreProducts] = useState<Product[]>([]);
  const [storeCategories, setStoreCategories] = useState<ProductCategory[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>('__ALL__');

  // Tax Mode: 'inclusive' (MRP includes GST) vs 'exclusive' (+GST on base price)
  const [taxMode, setTaxMode] = useState<'inclusive' | 'exclusive'>('inclusive');

  // Dispatch preference: 'print' (default for PAY & PRINT BILL) | 'both' | 'whatsapp'
  const [dispatchPref, setDispatchPref] = useState<'both' | 'print' | 'whatsapp'>('print');

  // Helper to format today's local date (YYYY-MM-DD)
  const getTodayLocalDate = () => {
    const d = new Date();
    const offset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - offset).toISOString().slice(0, 10);
  };

  // Helper to auto-increment bill number sequence (e.g. INV-2026-0001 -> INV-2026-0002)
  const getNextBillNumber = (currentNum: string) => {
    const match = currentNum.match(/^(.*?)(\d+)$/);
    if (match) {
      const prefix = match[1];
      const num = parseInt(match[2], 10) + 1;
      const padded = String(num).padStart(match[2].length, '0');
      return `${prefix}${padded}`;
    }
    const currentYear = new Date().getFullYear();
    return `INV-${currentYear}-${Date.now().toString().slice(-4)}`;
  };

  // Bill Metadata State (Bill / Invoice # & Bill Date)
  const [billNumber, setBillNumber] = useState<string>(() => {
    const currentYear = new Date().getFullYear();
    return `INV-${currentYear}-0001`;
  });
  const [billDate, setBillDate] = useState<string>(getTodayLocalDate());

  // A4 Print Checkbox & Modal Print Format Toggle
  const [printA4Format, setPrintA4Format] = useState<boolean>(false);
  const [modalPrintFormat, setModalPrintFormat] = useState<'thermal' | 'a4'>('thermal');

  // Fetch latest bill number from Supabase to auto-suggest next sequence
  useEffect(() => {
    if (!currentUser?.id) return;
    const fetchLatestInvoiceNumber = async () => {
      try {
        const { data, error } = await supabase
          .from('invoices')
          .select('invoice_number')
          .eq('store_id', currentUser.id)
          .order('created_at', { ascending: false })
          .limit(1);

        if (!error && data && data.length > 0 && data[0].invoice_number) {
          const next = getNextBillNumber(data[0].invoice_number);
          setBillNumber(next);
        }
      } catch (err) {
        console.warn('[PosBilling] Error fetching latest invoice number:', err);
      }
    };
    fetchLatestInvoiceNumber();
  }, [currentUser?.id]);

  // Active Bill State
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);
  const [editingPriceCartId, setEditingPriceCartId] = useState<string | null>(null);
  const [editingPriceValue, setEditingPriceValue] = useState<string>('');
  const [updateCatalogOnPriceEdit, setUpdateCatalogOnPriceEdit] = useState<boolean>(false);
  const [pairAffinityMap, setPairAffinityMap] = useState<PairAffinityMap>(new Map());
  const [sortMode, setSortMode] = useState<'smart' | 'az'>('smart');
  const [discountInput, setDiscountInput] = useState<number | ''>('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [ewayBillNumber, setEwayBillNumber] = useState('');
  const [showGstFields, setShowGstFields] = useState(false);
  const [isSearchingGstin, setIsSearchingGstin] = useState(false);
  const [paymentMode, setPaymentMode] = useState<'UPI' | 'Cash' | 'Card' | 'Udhar Khata'>('UPI');

  // Store Bank Accounts State for Deposit Selection
  const [bankAccounts, setBankAccounts] = useState<StoreBankAccount[]>(
    userProfile?.bank_accounts || []
  );
  const [selectedBankAccountLabel, setSelectedBankAccountLabel] = useState<string>(() => {
    const accounts = userProfile?.bank_accounts || [];
    const def = accounts.find((a) => a.is_default) || accounts[0];
    return def ? `${def.bank_name} - ••••${def.account_number.slice(-4)}` : '';
  });

  useEffect(() => {
    if (userProfile?.bank_accounts && Array.isArray(userProfile.bank_accounts)) {
      setBankAccounts(userProfile.bank_accounts);
      if (!selectedBankAccountLabel && userProfile.bank_accounts.length > 0) {
        const def = userProfile.bank_accounts.find((a) => a.is_default) || userProfile.bank_accounts[0];
        setSelectedBankAccountLabel(`${def.bank_name} - ••••${def.account_number.slice(-4)}`);
      }
    }
  }, [userProfile]);

  // Also fetch store_profiles bank_accounts on mount to ensure fresh state
  useEffect(() => {
    if (!currentUser?.id) return;
    const fetchFreshAccounts = async () => {
      try {
        const { data } = await supabase
          .from('store_profiles')
          .select('bank_accounts')
          .eq('id', currentUser.id)
          .maybeSingle();
        if (data?.bank_accounts && Array.isArray(data.bank_accounts) && data.bank_accounts.length > 0) {
          setBankAccounts(data.bank_accounts);
          setSelectedBankAccountLabel((prev) => {
            if (prev) return prev;
            const def = data.bank_accounts.find((a: any) => a.is_default) || data.bank_accounts[0];
            return def ? `${def.bank_name} - ••••${def.account_number.slice(-4)}` : '';
          });
        }
      } catch (e) {
        console.warn('[PosBilling] fetchFreshAccounts error:', e);
      }
    };
    fetchFreshAccounts();
  }, [currentUser?.id]);

  // Held / Parked Bills State (persisted to localStorage)
  const [heldBills, setHeldBills] = useState<HeldBill[]>(() => {
    try {
      const raw = localStorage.getItem('nivopos_held_bills');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('nivopos_held_bills', JSON.stringify(heldBills));
    } catch (err) {
      console.warn('[PosBilling] Error saving held bills to localStorage:', err);
    }
  }, [heldBills]);

  // Barcode / Search Input State
  const [searchInput, setSearchInput] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Live Camera Barcode Scanner Modal State
  const [cameraScannerOpen, setCameraScannerOpen] = useState(false);
  const [cameraScannerError, setCameraScannerError] = useState<string | null>(null);
  const [cameraScannerHint, setCameraScannerHint] = useState<string>(
    'Point mobile/counter camera at product barcode...'
  );
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // Quick Custom Item Modal State
  const [customItemModal, setCustomItemModal] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState<number | ''>('');
  const [customQty, setCustomQty] = useState<number | ''>(1);
  const [customGst, setCustomGst] = useState<number>(5);

  // Processing & Receipt Modal State
  const [isProcessing, setIsProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [completedInvoice, setCompletedInvoice] = useState<Invoice | null>(null);
  const [completedItems, setCompletedItems] = useState<CartItem[]>([]);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);

  // Modal WhatsApp Phone Input
  const [modalPhone, setModalPhone] = useState('');

  // Stop active camera stream helper
  const stopCameraStream = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
  }, []);

  // Live Camera Barcode Scanner lifecycle
  useEffect(() => {
    if (!cameraScannerOpen) {
      stopCameraStream();
      return;
    }

    let cancelled = false;
    let rafId: number | null = null;

    const startScanner = async () => {
      setCameraScannerError(null);
      setCameraScannerHint('Starting rear camera...');

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraScannerError(
          'Camera access is not supported in this browser or requires HTTPS.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        cameraStreamRef.current = stream;
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          await cameraVideoRef.current.play().catch(() => {});
        }

        const DetectorCtor = (window as any).BarcodeDetector;
        if (!DetectorCtor) {
          setCameraScannerHint(
            'Camera active. Live auto-decode requires Chrome/Android BarcodeDetector; enter barcode below or use USB scanner.'
          );
          return;
        }

        setCameraScannerHint('Align product barcode inside frame...');
        const detector = new DetectorCtor({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'],
        });

        const scanFrame = async () => {
          if (cancelled || !cameraVideoRef.current) return;
          try {
            if (cameraVideoRef.current.readyState >= 2) {
              const barcodes = await detector.detect(cameraVideoRef.current);
              if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
                const scannedCode = String(barcodes[0].rawValue).trim();
                const matched = storeProducts.find(
                  (p) =>
                    p.barcode && String(p.barcode).toLowerCase() === scannedCode.toLowerCase()
                );
                if (matched) {
                  addItemToCart(matched);
                  setFeedback({
                    type: 'success',
                    message: `Scanned "${matched.name}" (${scannedCode}) — added +1 to bill`,
                  });
                  setTimeout(() => setFeedback(null), 2500);
                  setCameraScannerOpen(false);
                  return;
                } else {
                  setSearchInput(scannedCode);
                  setCameraScannerHint(
                    `Read "${scannedCode}" — no exact SKU barcode match. Search populated.`
                  );
                }
              }
            }
          } catch {
            // Continue scanning next frame
          }
          if (!cancelled) {
            rafId = window.setTimeout(scanFrame, 250);
          }
        };

        rafId = window.setTimeout(scanFrame, 300);
      } catch (err: any) {
        if (!cancelled) {
          setCameraScannerError(
            err?.message || 'Unable to access camera. Please allow camera permission.'
          );
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      if (rafId !== null) clearTimeout(rafId);
      stopCameraStream();
    };
  }, [cameraScannerOpen, storeProducts, stopCameraStream]);

  // Fetch only this store's real products & initialize self-learning rankings/pair graph
  const fetchProducts = useCallback(async () => {
    if (!currentUser?.id) return;
    const storeId = currentUser.id;
    try {
      setLoadingProducts(true);
      const [{ data, error }, catRes, loadedPairMap] = await Promise.all([
        supabase
          .from('products')
          .select('*')
          .eq('store_id', storeId)
          .order('name', { ascending: true }),
        supabase
          .from('product_categories')
          .select('id, store_id, name, icon_key, sort_order, created_at')
          .eq('store_id', storeId)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
        loadPairAffinityMap(storeId),
      ]);

      if (error) throw error;

      const mergedProducts = mergeCachedMetricsIntoProducts(storeId, data || []);
      setStoreProducts(mergedProducts);
      if (!catRes.error && catRes.data) {
        setStoreCategories(catRes.data);
      }
      setPairAffinityMap(loadedPairMap);

      // Silent background backfill if store has past bills yet bill_appearances are all 0
      void backfillStoreLearningIfNeeded(storeId, mergedProducts).then((res) => {
        if (res.didBackfill) {
          setStoreProducts(res.products);
          if (res.pairMap.size > 0) {
            setPairAffinityMap(res.pairMap);
          }
        }
      });
    } catch (err: any) {
      console.error('[PosBilling] Error fetching products:', err);
    } finally {
      setLoadingProducts(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  // Open 1-tap inline price editor for a cart row
  const openInlinePriceEdit = useCallback((item: CartItem) => {
    setEditingPriceCartId(item.cart_id);
    setEditingPriceValue(String(item.price));
    setUpdateCatalogOnPriceEdit(false);
  }, []);

  // Confirm inline price edit & optionally update public.products.selling_price
  const commitInlinePriceEdit = useCallback(
    (cartId: string) => {
      const targetItem = cart.find((ci) => ci.cart_id === cartId);
      setEditingPriceCartId(null);

      if (!targetItem) return;
      const parsed = parseFloat(editingPriceValue);
      if (Number.isNaN(parsed) || parsed < 0) return;

      const nextPrice = Math.round(parsed * 100) / 100;
      const vals = calculateItemValues(nextPrice, targetItem.qty, targetItem.gst_rate, taxMode);

      setCart((prev) =>
        prev.map((item) =>
          item.cart_id === cartId
            ? {
                ...item,
                price: nextPrice,
                ...vals,
              }
            : item
        )
      );

      if (updateCatalogOnPriceEdit && targetItem.product_id && currentUser?.id) {
        const prodId = targetItem.product_id;
        setStoreProducts((prev) =>
          prev.map((p) => (p.id === prodId ? { ...p, selling_price: nextPrice } : p))
        );
        void supabase
          .from('products')
          .update({ selling_price: nextPrice })
          .eq('id', prodId)
          .eq('store_id', currentUser.id)
          .then(({ error }: any) => {
            if (error) {
              console.warn('[PosBilling] Failed updating catalog selling_price:', error.message);
            }
          });
      }
      setUpdateCatalogOnPriceEdit(false);
    },
    [cart, editingPriceValue, taxMode, updateCatalogOnPriceEdit, currentUser?.id]
  );

  // Update Item Qty
  const updateItemQty = useCallback(
    (cartId: string, newQty: number) => {
      if (newQty <= 0) {
        setCart((prev) => prev.filter((item) => item.cart_id !== cartId));
        return;
      }

      setCart((prev) =>
        prev.map((item) => {
          if (item.cart_id !== cartId) return item;
          const vals = calculateItemValues(item.price, newQty, item.gst_rate, taxMode);
          return {
            ...item,
            qty: newQty,
            ...vals,
          };
        })
      );
    },
    [taxMode]
  );

  // Remove Item
  const removeItemFromCart = useCallback((cartId: string) => {
    setCart((prev) => prev.filter((item) => item.cart_id !== cartId));
  }, []);

  // Reset current bill immediately without prompt (used after save or 1-tap mobile cancel)
  const clearBillNow = useCallback(() => {
    setCart([]);
    setDiscountInput('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerGstin('');
    setCustomerAddress('');
    setVehicleNumber('');
    setEwayBillNumber('');
    setShowGstFields(false);
    setEditingPriceCartId(null);
    setIsMobileCartOpen(false);
  }, []);

  // Clear Cart (with confirmation)
  const handleClearCart = useCallback(() => {
    if (cart.length === 0) return;
    if (window.confirm('Clear all items in the active bill?')) {
      clearBillNow();
    }
  }, [cart.length, clearBillNow]);

  // Toggle Tax Mode and recalculate all cart items
  const handleToggleTaxMode = useCallback(
    (newMode: 'inclusive' | 'exclusive') => {
      setTaxMode(newMode);
      setCart((prev) =>
        prev.map((item) => {
          const vals = calculateItemValues(item.price, item.qty, item.gst_rate, newMode);
          return {
            ...item,
            ...vals,
          };
        })
      );
    },
    []
  );

  // Decrement or remove product from cart directly by product_id
  const decrementProductInCart = useCallback(
    (productId: string) => {
      setCart((prev) => {
        const existingIndex = prev.findIndex((item) => item.product_id === productId);
        if (existingIndex === -1) return prev;
        const existing = prev[existingIndex];
        const newQty = existing.qty - 1;
        if (newQty <= 0) {
          return prev.filter((item) => item.product_id !== productId);
        }
        const vals = calculateItemValues(existing.price, newQty, existing.gst_rate, taxMode);
        return prev.map((item, idx) =>
          idx === existingIndex ? { ...item, qty: newQty, ...vals } : item
        );
      });
    },
    [taxMode]
  );

  // Add catalog product to cart
  const addItemToCart = useCallback(
    (p: Product) => {
      setCart((prev) => {
        const existingIndex = prev.findIndex((item) => item.product_id === p.id);

        if (existingIndex > -1) {
          const existing = prev[existingIndex];
          const newQty = existing.qty + 1;
          const vals = calculateItemValues(existing.price, newQty, existing.gst_rate, taxMode);
          const resolvedHsn = (existing.hsn_code || p.hsn_code || (p as any).hsn || '').trim();
          const resolvedImageUrl = existing.image_url || p.image_url || null;
          return prev.map((item, idx) =>
            idx === existingIndex
              ? { ...item, qty: newQty, hsn_code: resolvedHsn, image_url: resolvedImageUrl, ...vals }
              : item
          );
        } else {
          const price = Number(p.selling_price) || 0;
          const gstRate = Number(p.gst_rate) || 0;
          const vals = calculateItemValues(price, 1, gstRate, taxMode);

          const newItem: CartItem = {
            cart_id: Date.now().toString() + Math.random().toString().slice(-4),
            product_id: p.id,
            name: p.name || 'Unnamed Product',
            unit: p.unit || 'pcs',
            price: price,
            qty: 1,
            gst_rate: gstRate,
            hsn_code: (p.hsn_code || (p as any).hsn || '').trim(),
            mrp: p.mrp || price,
            image_url: p.image_url || null,
            ...vals,
          };

          return [newItem, ...prev];
        }
      });
    },
    [taxMode]
  );

  // Add custom unlisted item
  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customPrice) return;

    const price = Number(customPrice);
    const qty = Number(customQty) || 1;
    const gstRate = Number(customGst) || 0;
    const vals = calculateItemValues(price, qty, gstRate, taxMode);

    const newItem: CartItem = {
      cart_id: 'custom-' + Date.now().toString(),
      product_id: null,
      name: customName.trim(),
      unit: 'pcs',
      price: price,
      qty: qty,
      gst_rate: gstRate,
      ...vals,
    };

    setCart((prev) => [newItem, ...prev]);
    setCustomItemModal(false);
    setCustomName('');
    setCustomPrice('');
    setCustomQty(1);
  };

  // Handle Barcode Scan / Enter key
  const handleBarcodeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = searchInput.trim();
      if (!val) return;

      // Check if exact barcode matches
      const exactMatch = storeProducts.find(
        (p) => p.barcode && String(p.barcode).toLowerCase() === val.toLowerCase()
      );

      if (exactMatch) {
        addItemToCart(exactMatch);
        setSearchInput('');
        setShowDropdown(false);
      } else {
        // If not exact barcode, check if only 1 product matches search
        const matches = storeProducts.filter((p) =>
          p.name ? String(p.name).toLowerCase().includes(val.toLowerCase()) : false
        );
        if (matches.length === 1) {
          addItemToCart(matches[0]);
          setSearchInput('');
          setShowDropdown(false);
        } else {
          setShowDropdown(true);
        }
      }
    }
  };

  // Live Bill Calculations: Taxable Subtotal + GST - Discount = Grand Total in both modes
  const taxableSubtotal = useMemo(() => {
    const sum = cart.reduce((acc, item) => acc + (Number(item.taxable_amount) || 0), 0);
    return Math.round(sum * 100) / 100;
  }, [cart]);

  const totalGst = useMemo(() => {
    const sum = cart.reduce((acc, item) => acc + (Number(item.gst_amount) || 0), 0);
    return Math.round(sum * 100) / 100;
  }, [cart]);

  const discount = Number(discountInput) || 0;

  // Grand total = Taxable Subtotal + Total GST - Discount (matches line_total sum in inclusive & exclusive modes)
  const grandTotal = Math.round(Math.max(0, taxableSubtotal + totalGst - discount));
  const cgst = Math.round((totalGst / 2) * 100) / 100;
  const sgst = Math.round((totalGst - cgst) * 100) / 100;

  const businessName = userProfile?.business_name || userProfile?.store_name || 'Nivo Store';

  // Auto-fill repeat buyer details when 15-char GSTIN is entered
  const handleGstinChange = async (val: string) => {
    const cleanGstin = val.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
    setCustomerGstin(cleanGstin);

    if (cleanGstin.length === 15 && currentUser?.id) {
      try {
        setIsSearchingGstin(true);
        const { data, error } = await supabase
          .from('invoices')
          .select('customer_name, customer_phone, customer_address')
          .eq('store_id', currentUser.id)
          .eq('customer_gstin', cleanGstin)
          .order('created_at', { ascending: false })
          .limit(1);

        if (!error && data && data.length > 0) {
          const prev = data[0];
          if (prev.customer_name && (!customerName || customerName === 'Counter Customer')) {
            setCustomerName(prev.customer_name);
          }
          if (prev.customer_phone && !customerPhone) {
            setCustomerPhone(prev.customer_phone);
          }
          if (prev.customer_address && !customerAddress) {
            setCustomerAddress(prev.customer_address);
          }
          setFeedback({
            type: 'success',
            message: `Auto-filled details for repeat B2B buyer: ${prev.customer_name || cleanGstin}`,
          });
        }
      } catch (err: any) {
        console.warn('[PosBilling] GSTIN repeat-buyer lookup note:', err?.message);
      } finally {
        setIsSearchingGstin(false);
      }
    }
  };

  // Hold / Park Current Bill
  const handleHoldCurrentBill = () => {
    if (cart.length === 0) {
      setFeedback({ type: 'error', message: 'Cannot hold an empty bill. Add items first.' });
      return;
    }

    const now = new Date();
    const timeFormatted = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const custLabel = customerName.trim() || customerPhone.trim() || 'Walk-in';

    const newHeldBill: HeldBill = {
      id: `HOLD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now.toISOString(),
      createdAtFormatted: timeFormatted,
      billNumber: billNumber,
      billDate: billDate,
      printA4Format: printA4Format,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerGstin: customerGstin.trim(),
      customerAddress: customerAddress.trim(),
      vehicleNumber: vehicleNumber.trim().toUpperCase(),
      ewayBillNumber: ewayBillNumber.trim(),
      cart: [...cart],
      discountInput: discountInput,
      taxMode: taxMode,
      paymentMode: paymentMode,
      bankAccountLabel: selectedBankAccountLabel,
      itemCount: cart.length,
      totalQty: cart.reduce((a, b) => a + b.qty, 0),
      totalAmount: grandTotal,
    };

    setHeldBills((prev) => [newHeldBill, ...prev]);

    // Clear active bill screen for next customer
    setCart([]);
    setDiscountInput('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerGstin('');
    setCustomerAddress('');
    setVehicleNumber('');
    setEwayBillNumber('');
    setShowGstFields(false);
    setBillDate(getTodayLocalDate());
    const nextNum = getNextBillNumber(billNumber);
    setBillNumber(nextNum);

    setFeedback({
      type: 'success',
      message: `Bill for "${custLabel}" (₹${grandTotal}) held. Ready for next customer!`,
    });
  };

  // Resume / Restore a Held Bill
  const handleResumeHeldBill = (billId: string) => {
    const target = heldBills.find((b) => b.id === billId);
    if (!target) return;

    let updatedHeld = heldBills.filter((b) => b.id !== billId);

    // If current active cart has items, automatically park current cart first so nothing is lost!
    if (cart.length > 0) {
      const now = new Date();
      const timeFormatted = now.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
      const autoHeldBill: HeldBill = {
        id: `HOLD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: now.toISOString(),
        createdAtFormatted: timeFormatted,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerGstin: customerGstin.trim(),
        customerAddress: customerAddress.trim(),
        vehicleNumber: vehicleNumber.trim().toUpperCase(),
        ewayBillNumber: ewayBillNumber.trim(),
        cart: [...cart],
        discountInput: discountInput,
        taxMode: taxMode,
        paymentMode: paymentMode,
        bankAccountLabel: selectedBankAccountLabel,
        itemCount: cart.length,
        totalQty: cart.reduce((a, b) => a + b.qty, 0),
        totalAmount: grandTotal,
      };
      updatedHeld = [autoHeldBill, ...updatedHeld];
    }

    setHeldBills(updatedHeld);

    // Restore the selected bill
    setCart(target.cart);
    setDiscountInput(target.discountInput);
    setTaxMode(target.taxMode);
    setPaymentMode((target.paymentMode as any) === 'UPI QR' ? 'UPI' : (target.paymentMode || 'Cash'));
    if (target.bankAccountLabel) {
      setSelectedBankAccountLabel(target.bankAccountLabel);
    }
    setCustomerName(target.customerName || '');
    setCustomerPhone(target.customerPhone || '');
    setCustomerGstin(target.customerGstin || '');
    setCustomerAddress(target.customerAddress || '');
    setVehicleNumber(target.vehicleNumber || '');
    setEwayBillNumber(target.ewayBillNumber || '');
    setShowGstFields(Boolean(target.customerGstin || target.customerAddress || target.vehicleNumber || target.ewayBillNumber));
    if (target.billNumber) setBillNumber(target.billNumber);
    if (target.billDate) setBillDate(target.billDate);
    if (target.printA4Format !== undefined) setPrintA4Format(target.printA4Format);

    const custLabel = target.customerName || target.customerPhone || 'Walk-in';
    setFeedback({
      type: 'success',
      message: `Resumed bill for "${custLabel}" (${target.cart.length} items, ₹${target.totalAmount}).`,
    });
  };

  // Delete a Held Bill
  const handleDeleteHeldBill = (billId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setHeldBills((prev) => prev.filter((b) => b.id !== billId));
  };

  // Generate & Save Bill to database + Deduct Stock
  const handleGenerateAndSaveBill = async () => {
    if (cart.length === 0) {
      setFeedback({ type: 'error', message: 'Cart is empty. Add at least 1 item to bill.' });
      return;
    }

    setIsProcessing(true);
    setFeedback(null);

    try {
      const invNumberToUse = billNumber.trim() || `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;

      // Combine chosen billDate with current time for DB created_at sorting
      const nowTime = new Date().toTimeString().slice(0, 8);
      const chosenDateStr = billDate || getTodayLocalDate();
      const combinedDateTime = new Date(`${chosenDateStr}T${nowTime}`).toISOString();

      const bankLabel =
        (paymentMode === 'UPI' || paymentMode === 'Card') && selectedBankAccountLabel
          ? selectedBankAccountLabel
          : null;

      const gstinVal = customerGstin.trim().toUpperCase() || null;
      const addrVal = customerAddress.trim() || null;
      const vehicleVal = vehicleNumber.trim().toUpperCase() || null;
      const ewayVal = ewayBillNumber.trim() || null;

      // 1. Insert into public.invoices scoped strictly by store_id
      const invoicePayload: any = {
        store_id: currentUser.id,
        invoice_number: invNumberToUse,
        bill_number: invNumberToUse,
        invoice_date: chosenDateStr,
        bill_date: chosenDateStr,
        customer_name: customerName.trim() || 'Counter Customer',
        customer_phone: customerPhone.trim() || null,
        customer_gstin: gstinVal,
        buyer_gstin: gstinVal,
        customer_address: addrVal,
        buyer_address: addrVal,
        vehicle_number: canEnterVehicleEway ? vehicleVal : null,
        eway_bill_number: canEnterVehicleEway ? ewayVal : null,
        billed_by_staff_id: staffSession?.staff?.id || null,
        billed_by_staff_name: staffSession?.staff?.full_name || null,
        payment_mode: paymentMode,
        bank_account_label: bankLabel,
        subtotal: taxableSubtotal,
        total_gst: totalGst,
        discount_amount: canApplyDiscount ? discount : 0,
        grand_total: grandTotal,
        status: paymentMode === 'Udhar Khata' ? 'unpaid' : 'paid',
        created_at: combinedDateTime,
      };

      let { data: invoiceData, error: invoiceErr } = await supabase
        .from('invoices')
        .insert(invoicePayload)
        .select('*')
        .single();

      if (
        invoiceErr &&
        (invoiceErr.message?.includes('bank_account_label') ||
          invoiceErr.message?.includes('bill_number') ||
          invoiceErr.message?.includes('bill_date') ||
          invoiceErr.message?.includes('invoice_date') ||
          invoiceErr.message?.includes('vehicle_number') ||
          invoiceErr.message?.includes('eway_bill_number') ||
          invoiceErr.message?.includes('billed_by_staff'))
      ) {
        if (invoiceErr.message?.includes('bank_account_label')) delete invoicePayload.bank_account_label;
        if (invoiceErr.message?.includes('bill_number')) delete invoicePayload.bill_number;
        if (invoiceErr.message?.includes('bill_date')) delete invoicePayload.bill_date;
        if (invoiceErr.message?.includes('invoice_date')) delete invoicePayload.invoice_date;
        if (invoiceErr.message?.includes('vehicle_number')) delete invoicePayload.vehicle_number;
        if (invoiceErr.message?.includes('eway_bill_number')) delete invoicePayload.eway_bill_number;
        if (invoiceErr.message?.includes('billed_by_staff')) {
          delete invoicePayload.billed_by_staff_id;
          delete invoicePayload.billed_by_staff_name;
        }
        const retryRes = await supabase
          .from('invoices')
          .insert(invoicePayload)
          .select('*')
          .single();
        invoiceData = retryRes.data;
        invoiceErr = retryRes.error;
      }

      if (invoiceErr) throw invoiceErr;

      // 2. Insert line items into public.invoice_items
      const itemsPayload = cart.map((item) => ({
        invoice_id: invoiceData.id,
        store_id: currentUser.id,
        product_id: item.product_id || null,
        product_name: item.name,
        hsn_code: (item.hsn_code || (item as any).hsn || '').trim() || null,
        qty: item.qty,
        unit_price: item.price,
        gst_rate: item.gst_rate,
        gst_amount: item.gst_amount,
        line_total: item.line_total,
      }));

      let { error: itemsErr } = await supabase
        .from('invoice_items')
        .insert(itemsPayload);

      if (itemsErr && itemsErr.message?.includes('hsn_code')) {
        const fallbackItemsPayload = itemsPayload.map(({ hsn_code: _unused, ...rest }) => rest);
        const retryItems = await supabase.from('invoice_items').insert(fallbackItemsPayload);
        itemsErr = retryItems.error;
      }

      if (itemsErr) {
        console.warn('[PosBilling] invoice_items insert note:', itemsErr.message);
      }

      // 3. Deduct stock_qty from public.products in Supabase & update local state
      for (const item of cart) {
        if (item.product_id) {
          const currentProd = storeProducts.find((p) => p.id === item.product_id);
          if (currentProd) {
            const newStock = Math.max(0, currentProd.stock_qty - item.qty);
            await supabase
              .from('products')
              .update({ stock_qty: newStock })
              .eq('id', item.product_id)
              .eq('store_id', currentUser.id);
          }
        }
      }

      // Reactively update local product stock + self-learning velocity & co-purchase graph immediately
      const learningNowIso = new Date().toISOString();
      const billedItemsSnapshot = cart.map((ci) => ({
        product_id: ci.product_id,
        qty: ci.qty,
      }));
      const productsBeforeBill = storeProducts.map((p) => {
        const cartItem = cart.find((ci) => ci.product_id === p.id);
        return cartItem ? { ...p, stock_qty: Math.max(0, p.stock_qty - cartItem.qty) } : p;
      });
      const { updatedProducts: learnedProducts, updatedPairMap } = applyOptimisticCheckoutLearning(
        productsBeforeBill,
        pairAffinityMap,
        billedItemsSnapshot,
        learningNowIso
      );
      setStoreProducts(learnedProducts);
      setPairAffinityMap(updatedPairMap);

      // Persist incremental learning asynchronously without slowing receipt display
      void persistCheckoutLearningToSupabase(
        currentUser.id,
        billedItemsSnapshot,
        storeProducts,
        learningNowIso
      );

      // Set completed invoice for receipt modal
      const finalInvoiceObj: Invoice = {
        ...(invoiceData || invoicePayload),
        customer_gstin: gstinVal || undefined,
        buyer_gstin: gstinVal || undefined,
        customer_address: addrVal || undefined,
        buyer_address: addrVal || undefined,
        vehicle_number: vehicleVal || undefined,
        eway_bill_number: ewayVal || undefined,
        bill_number: invNumberToUse,
        bill_date: chosenDateStr,
        invoice_date: chosenDateStr,
      };
      setCompletedInvoice(finalInvoiceObj);
      setCompletedItems([...cart]);
      setModalPhone(customerPhone.trim());
      setModalPrintFormat(printA4Format ? 'a4' : 'thermal');
      setIsMobileCartOpen(false);
      setReceiptModalOpen(true);

      // Handle Dispatch Preference
      if (dispatchPref === 'print') {
        setTimeout(() => window.print(), 350);
      } else if (dispatchPref === 'whatsapp' && customerPhone.trim()) {
        setTimeout(() => handleShareWhatsApp(customerPhone.trim(), finalInvoiceObj, cart), 350);
      }

      // Auto-increment the next default Bill # after save
      const nextNum = getNextBillNumber(invNumberToUse);
      setBillNumber(nextNum);
      setBillDate(getTodayLocalDate());

      // Reset active bill cart
      setCart([]);
      setDiscountInput('');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerGstin('');
      setCustomerAddress('');
      setVehicleNumber('');
      setEwayBillNumber('');
      setShowGstFields(false);
    } catch (err: any) {
      console.error('[PosBilling] Error saving bill:', err);
      setFeedback({ type: 'error', message: err.message || 'Error saving invoice.' });
    } finally {
      setIsProcessing(false);
    }
  };

  // Keyboard Shortcuts: Enter outside inputs, or Ctrl+Enter anywhere to generate bill
  const handleSaveBillRef = useRef(handleGenerateAndSaveBill);
  handleSaveBillRef.current = handleGenerateAndSaveBill;

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Ignore if receipt modal, custom item modal, inline price editor is active, or cart is empty
      if (
        receiptModalOpen ||
        customItemModal ||
        isProcessing ||
        editingPriceCartId !== null ||
        cart.length === 0
      ) {
        return;
      }

      // 1. Ctrl + Enter from anywhere on the page (even inside inputs)
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSaveBillRef.current();
        return;
      }

      // 2. Plain Enter key outside inputs/textarea/select/modal
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const activeElem = document.activeElement as HTMLElement | null;
        const tag = (activeElem?.tagName || '').toLowerCase();
        const isTextInput =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          activeElem?.isContentEditable;

        if (!isTextInput) {
          e.preventDefault();
          handleSaveBillRef.current();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [receiptModalOpen, customItemModal, isProcessing, editingPriceCartId, cart.length]);

  // WhatsApp formatted receipt text generator
  const getWhatsAppMessage = (inv?: Invoice, itms?: CartItem[]) => {
    const currentInv = inv || completedInvoice;
    const currentItms = itms || completedItems;
    if (!currentInv) return '';

    const itemsList = currentItms
      .map((i) => `• ${i.name} (${i.qty} ${i.unit}) = ₹${i.line_total}`)
      .join('\n');

    return (
      `🧾 *TAX INVOICE - ${businessName}*\n` +
      `Bill #: ${currentInv.invoice_number}\n` +
      `Date: ${new Date(currentInv.created_at).toLocaleString('en-IN')}\n` +
      `Customer: ${currentInv.customer_name}\n` +
      (currentInv.customer_gstin ? `Buyer GSTIN: ${currentInv.customer_gstin}\n` : '') +
      (currentInv.customer_address ? `Buyer Address: ${currentInv.customer_address}\n` : '') +
      `--------------------------------\n` +
      `${itemsList}\n` +
      `--------------------------------\n` +
      `Subtotal: ₹${currentInv.subtotal.toFixed(2)}\n` +
      (currentInv.discount_amount > 0 ? `Discount: -₹${currentInv.discount_amount.toFixed(2)}\n` : '') +
      `GST (CGST+SGST): ₹${currentInv.total_gst.toFixed(2)}\n` +
      `*GRAND TOTAL: ₹${currentInv.grand_total.toLocaleString('en-IN')}*\n` +
      `Payment Mode: ${currentInv.payment_mode}${currentInv.bank_account_label ? ` (${currentInv.bank_account_label})` : ''}\n\n` +
      `Thank you for shopping with ${businessName}!\n` +
      `Powered by nivopos.in`
    );
  };

  const handleShareWhatsApp = (customPhoneNum?: string, inv?: Invoice, itms?: CartItem[]) => {
    const text = getWhatsAppMessage(inv, itms);
    const targetPhone = (customPhoneNum !== undefined ? customPhoneNum : modalPhone) || '';
    const phoneClean = targetPhone.replace(/\D/g, '');
    const phoneParam = phoneClean.length === 10 ? `91${phoneClean}` : phoneClean;
    const url = phoneParam
      ? `https://wa.me/${phoneParam}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  // Filtered product suggestions for search dropdown (null-safe and type-safe)
  const filteredProducts = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return [];
    return storeProducts
      .filter((p) => {
        const nameMatch = p?.name ? String(p.name).toLowerCase().includes(q) : false;
        const barcodeMatch = p?.barcode ? String(p.barcode).toLowerCase().includes(q) : false;
        return nameMatch || barcodeMatch;
      })
      .slice(0, 8);
  }, [storeProducts, searchInput]);

  // Dynamic Categories Sidebar entries ordered by product_categories.sort_order + icon_key
  const dynamicCategories = useMemo(() => {
    const counts = new Map<string, number>();
    const rawNameByLower = new Map<string, string>();
    for (const p of storeProducts) {
      const cat = String(p?.category || '').trim() || 'General Retail';
      const lower = cat.toLowerCase();
      counts.set(lower, (counts.get(lower) || 0) + 1);
      if (!rawNameByLower.has(lower)) {
        rawNameByLower.set(lower, cat);
      }
    }

    const orderedEntries: Array<{
      id: string;
      label: string;
      count: number;
      iconKey?: string | null;
    }> = [];
    const seenLower = new Set<string>();

    for (const sc of storeCategories) {
      const trimmed = (sc.name || '').trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      seenLower.add(lower);
      orderedEntries.push({
        id: rawNameByLower.get(lower) || trimmed,
        label: trimmed,
        count: counts.get(lower) || 0,
        iconKey: sc.icon_key || null,
      });
    }

    const remainingEntries: Array<{
      id: string;
      label: string;
      count: number;
      iconKey?: string | null;
    }> = [];
    rawNameByLower.forEach((rawName, lower) => {
      if (seenLower.has(lower)) return;
      remainingEntries.push({
        id: rawName,
        label: rawName,
        count: counts.get(lower) || 0,
        iconKey: null,
      });
    });
    remainingEntries.sort((a, b) => a.label.localeCompare(b.label));

    return [
      { id: '__ALL__', label: 'All Items', count: storeProducts.length, iconKey: null as string | null },
      ...orderedEntries,
      ...remainingEntries,
    ];
  }, [storeProducts, storeCategories]);

  // Smart Velocity Score per product & Top Seller rank map (store_id isolated)
  const { velocityScoreMap, topSellerBadgeMap } = useMemo(() => {
    const nowMs = Date.now();
    const scores = new Map<string, number>();
    const scoredList: Array<{ id: string; score: number; name: string }> = [];

    for (const p of storeProducts) {
      const score = computeSmartVelocityScore(p, nowMs);
      scores.set(p.id, score);
      if (score > 0) {
        scoredList.push({ id: p.id, score, name: p.name || '' });
      }
    }

    scoredList.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.name.localeCompare(b.name);
    });

    const badges = new Map<string, 'Top #1' | 'Fast Moving'>();
    scoredList.slice(0, 5).forEach((entry, idx) => {
      badges.set(entry.id, idx === 0 ? 'Top #1' : 'Fast Moving');
    });

    return { velocityScoreMap: scores, topSellerBadgeMap: badges };
  }, [storeProducts]);

  // Visual product cards filtered live across all store products when searching, or by active category,
  // sorted by Smart Velocity Score (Smart Rank) or alphabetically (A–Z)
  const gridProducts = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    const filtered = storeProducts.filter((p) => {
      if (q) {
        const nameMatch = p?.name ? String(p.name).toLowerCase().includes(q) : false;
        const barcodeMatch = p?.barcode ? String(p.barcode).toLowerCase().includes(q) : false;
        const hsnMatch = p?.hsn_code ? String(p.hsn_code).toLowerCase().includes(q) : false;
        return nameMatch || barcodeMatch || hsnMatch;
      }
      if (selectedCategory !== '__ALL__') {
        const cat = String(p?.category || '').trim() || 'General Retail';
        return cat.toLowerCase() === selectedCategory.toLowerCase();
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortMode === 'smart') {
        const diff = (velocityScoreMap.get(b.id) || 0) - (velocityScoreMap.get(a.id) || 0);
        if (diff !== 0) return diff;
      }
      return (a.name || '').localeCompare(b.name || '');
    });
    return sorted;
  }, [storeProducts, selectedCategory, searchInput, sortMode, velocityScoreMap]);

  // Live X → Y Co-Purchase ("Frequently Bought Together") recommendations for current active cart
  const coPurchaseRecs = useMemo(() => {
    const cartProductIds = cart
      .map((item) => item.product_id || '')
      .filter((id) => Boolean(id));
    return getCoPurchaseRecommendations({
      cartProductIds,
      storeProducts,
      pairMap: pairAffinityMap,
      limit: 4,
    });
  }, [cart, storeProducts, pairAffinityMap]);

  // O(1) lookup for live cart quantity badge per product card
  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      if (item.product_id) {
        map.set(item.product_id, (map.get(item.product_id) || 0) + item.qty);
      }
    }
    return map;
  }, [cart]);

  const totalCartQty = useMemo(
    () => cart.reduce((sum, item) => sum + item.qty, 0),
    [cart]
  );

  // Shared inline [ − | qty | + ] stepper (or single + button when qty === 0) for product cards
  const renderCardQtyControl = (p: Product, compact = false) => {
    const inCartQty = cartQtyMap.get(p.id) || 0;
    if (inCartQty === 0) {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            addItemToCart(p);
          }}
          aria-label={`Add ${p.name}`}
          className={`${
            compact ? 'h-8 w-8' : 'h-9 w-9'
          } rounded-xl bg-teal-600 hover:bg-teal-700 text-white flex items-center justify-center shrink-0 shadow-xs transition-colors`}
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
        </button>
      );
    }

    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${
          compact ? 'h-8' : 'h-9'
        } rounded-xl border border-teal-600 bg-teal-50 flex items-center overflow-hidden shrink-0 shadow-2xs`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            decrementProductInCart(p.id);
          }}
          aria-label={
            inCartQty === 1 ? `Remove ${p.name} from bill` : `Decrease quantity for ${p.name}`
          }
          className={`${
            compact ? 'h-8 w-7' : 'h-9 w-8'
          } flex items-center justify-center font-bold text-teal-800 hover:bg-teal-100 active:bg-teal-200 transition-colors`}
        >
          <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>
        <span className="px-1.5 min-w-[20px] text-center text-xs font-extrabold font-mono text-teal-900">
          {inCartQty}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            addItemToCart(p);
          }}
          aria-label={`Increase quantity for ${p.name}`}
          className={`${
            compact ? 'h-8 w-7' : 'h-9 w-8'
          } flex items-center justify-center font-bold bg-teal-600 hover:bg-teal-700 text-white transition-colors`}
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>
      </div>
    );
  };

  // Shared collapsible Customer / GSTIN / Vehicle / E-Way Bill accordion (Desktop & Mobile drawer)
  const renderCustomerGstAccordion = () => (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => setShowGstFields((prev) => !prev)}
        className={`w-full h-8 px-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 transition-colors ${
          customerName || customerPhone || customerGstin || vehicleNumber || showGstFields
            ? 'bg-indigo-50/70 border-indigo-200 text-[#4338CA]'
            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
        }`}
      >
        <span className="truncate font-semibold flex items-center gap-1.5 min-w-0">
          <User className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {customerName || customerPhone
              ? `${customerName || 'Customer'}${customerPhone ? ` (${customerPhone})` : ''}${
                  vehicleNumber ? ` • ${vehicleNumber}` : ''
                }`
              : customerGstin
                ? `GSTIN: ${customerGstin}`
                : '+ Customer / GST / Vehicle / E-Way'}
          </span>
        </span>
        <span className="text-[10px] font-bold shrink-0">{showGstFields ? 'Hide' : 'Edit'}</span>
      </button>

      {showGstFields && (
        <div className="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <div className="relative">
              <User className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer Name"
                className="w-full h-8 bg-white border border-slate-200 rounded-lg pl-7 pr-2 text-xs text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA]"
              />
            </div>
            <div className="relative">
              <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
              <input
                type="tel"
                maxLength={10}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, ''))}
                placeholder="10-digit Mobile"
                className="w-full h-8 bg-white border border-slate-200 rounded-lg pl-7 pr-2 text-xs text-[#0F172A] font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA]"
              />
            </div>
          </div>

          <div className="relative">
            <Building2 className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
            <input
              type="text"
              maxLength={15}
              value={customerGstin}
              onChange={(e) => handleGstinChange(e.target.value)}
              placeholder="Customer GSTIN (15-digit uppercase)"
              className="w-full h-8 bg-white border border-slate-200 rounded-lg pl-7 pr-7 text-xs text-[#0F172A] font-mono uppercase placeholder:normal-case placeholder-slate-400 focus:outline-none focus:border-[#4338CA]"
            />
            {isSearchingGstin && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4338CA] absolute right-2 top-2" />
            )}
          </div>

          <div className="relative">
            <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
            <input
              type="text"
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder="Billing Address"
              className="w-full h-8 bg-white border border-slate-200 rounded-lg pl-7 pr-2 text-xs text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA]"
            />
          </div>

          {canEnterVehicleEway && (
            <div className="grid grid-cols-2 gap-1.5">
              <div className="relative">
                <Truck className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
                <input
                  type="text"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                  placeholder="Vehicle No."
                  className="w-full h-8 bg-white border border-slate-200 rounded-lg pl-7 pr-2 text-xs text-[#0F172A] font-mono uppercase placeholder:normal-case placeholder-slate-400 focus:outline-none focus:border-[#4338CA]"
                />
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={12}
                value={ewayBillNumber}
                onChange={(e) => setEwayBillNumber(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="E-Way Bill (12d)"
                className="w-full h-8 bg-white border border-slate-200 rounded-lg px-2 text-xs text-[#0F172A] font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA]"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );

  // Shared Cart Items List with 1-tap inline unit rate editor (Desktop & Mobile billing sheet)
  const renderCartItemsList = () => (
    <div>
      {cart.map((item) => {
        const isEditingPrice = editingPriceCartId === item.cart_id;
        return (
          <div
            key={item.cart_id}
            className="py-2 px-2 border-b border-slate-100 hover:bg-slate-50/70 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#0F172A] truncate leading-tight">
                  {item.name}
                </p>
                {isEditingPrice && canEditPrice ? (
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-[10px] font-mono text-slate-500">₹</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      autoFocus
                      value={editingPriceValue}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                        setEditingPriceValue(cleaned);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          commitInlinePriceEdit(item.cart_id);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          setEditingPriceCartId(null);
                          setUpdateCatalogOnPriceEdit(false);
                        }
                      }}
                      onBlur={() => commitInlinePriceEdit(item.cart_id)}
                      className="h-6 w-16 px-1.5 rounded border border-[#4338CA] bg-white text-[11px] font-mono font-bold text-[#0F172A] focus:outline-none"
                      aria-label={`Edit unit selling price for ${item.name}`}
                    />
                    <span className="text-[10px] text-slate-400 font-mono truncate">
                      • {item.gst_rate}% GST
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 mt-0.5">
                    {canEditPrice ? (
                      <button
                        type="button"
                        onClick={() => openInlinePriceEdit(item)}
                        className="inline-flex items-center gap-1 text-[10px] text-slate-600 hover:text-[#4338CA] font-mono rounded px-1 -ml-1 py-0.5 hover:bg-indigo-50 transition-colors"
                        title="Tap to edit unit selling price"
                      >
                        <span>₹{item.price.toFixed(2)}</span>
                        <Pencil className="w-2.5 h-2.5 text-slate-400" />
                      </button>
                    ) : (
                      <span
                        className="text-[10px] text-slate-500 font-mono"
                        title="Selling price locked by Store Owner"
                      >
                        ₹{item.price.toFixed(2)}
                      </span>
                    )}
                    <span className="text-[10px] text-slate-400 font-mono truncate">
                      • {item.gst_rate}% GST
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => updateItemQty(item.cart_id, item.qty - 1)}
                  aria-label={`Decrease quantity for ${item.name}`}
                  className="h-7 w-7 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-[#0F172A] font-bold border border-slate-200 active:scale-95 transition-all"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-5 text-center text-xs font-bold font-mono text-[#0F172A]">
                  {item.qty}
                </span>
                <button
                  type="button"
                  onClick={() => updateItemQty(item.cart_id, item.qty + 1)}
                  aria-label={`Increase quantity for ${item.name}`}
                  className="h-7 w-7 rounded-md bg-indigo-50 hover:bg-indigo-100 flex items-center justify-center text-[#4338CA] font-bold border border-indigo-200 active:scale-95 transition-all"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <span className="text-xs font-bold text-[#0F172A] font-mono w-14 text-right">
                  ₹{item.line_total.toFixed(2)}
                </span>
                <button
                  type="button"
                  onClick={() => removeItemFromCart(item.cart_id)}
                  className="p-0.5 text-slate-400 hover:text-rose-600 transition-colors"
                  title="Remove Item"
                  aria-label={`Remove ${item.name}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {isEditingPrice && item.product_id && (
              <div className="mt-1 pt-1 border-t border-dashed border-slate-200">
                <label
                  onMouseDown={(e) => e.preventDefault()}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-50/80 border border-indigo-100 text-[10px] font-semibold text-[#4338CA] cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={updateCatalogOnPriceEdit}
                    onChange={(e) => setUpdateCatalogOnPriceEdit(e.target.checked)}
                    className="w-3 h-3 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA]"
                  />
                  <span>Update in Product Master too</span>
                </label>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="w-full max-w-full overflow-x-hidden flex flex-col gap-2.5 md:flex-1 md:min-h-0 md:h-full md:overflow-hidden">
      {/* Notifications */}
      {feedback && (
        <div
          className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 shrink-0 ${feedback.type === 'success'
            ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
            : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Held / Parked Bills Bar */}
      {heldBills.length > 0 && (
        <div className="w-full max-w-full flex flex-wrap items-center gap-2 overflow-x-auto py-2 px-3 bg-amber-50/80 border border-amber-200 rounded-2xl text-xs shrink-0">
          <div className="flex items-center gap-1.5 font-bold text-nivo-amber shrink-0">
            <PauseCircle className="w-4 h-4 text-nivo-amber" />
            <span>Held Bills ({heldBills.length}):</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {heldBills.map((hb) => (
              <div
                key={hb.id}
                onClick={() => handleResumeHeldBill(hb.id)}
                className="group flex items-center gap-2 px-3 py-1 rounded-xl bg-white border border-amber-200 hover:border-nivo-indigo hover:shadow-xs cursor-pointer transition-all text-xs"
                title={`Click to resume bill (${hb.itemCount} items, ₹${hb.totalAmount})`}
              >
                <span className="font-semibold text-nivo-ink">
                  {hb.customerName || hb.customerPhone || 'Walk-in'}
                </span>
                <span className="text-[10px] font-mono text-slate-500">
                  ₹{hb.totalAmount} ({hb.itemCount} itm)
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {hb.createdAtFormatted}
                </span>
                <button
                  type="button"
                  onClick={(e) => handleDeleteHeldBill(hb.id, e)}
                  className="p-0.5 rounded-full text-slate-400 hover:text-nivo-rose hover:bg-rose-50 transition-colors ml-0.5"
                  title="Delete this held bill"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= VISUAL 3-COLUMN TOUCH POS WORKSPACE ================= */}
      <div className="w-full max-w-full flex flex-col md:flex-row gap-3 lg:gap-4 items-stretch min-w-0 md:flex-1 md:min-h-0 md:overflow-hidden">
        {/* LEFT + CENTER AREA: CATEGORIES SIDEBAR + VISUAL PRODUCT GRID */}
        <div className="flex-1 min-w-0 w-full flex flex-col md:flex-row gap-3 items-stretch md:h-full md:min-h-0 md:overflow-hidden">
          {/* Mobile Categories Horizontal Touch Strip (< 768px) */}
          <div className="flex md:hidden items-stretch gap-2 overflow-x-auto pb-1.5 w-full max-w-full min-w-0 shrink-0">
            {dynamicCategories.map((cat) => {
              const isActive = selectedCategory === cat.id;
              const { Icon, bgClass, textClass } = getCategoryVisual(cat.id, cat.iconKey);
              return (
                <button
                  key={`mobile-cat-${cat.id}`}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`min-w-[88px] max-w-[104px] min-h-[78px] rounded-2xl bg-white p-2 flex flex-col items-center justify-center gap-1.5 shadow-sm transition-all shrink-0 ${
                    isActive
                      ? 'border-2 border-[#4338CA] bg-indigo-50/70'
                      : 'border border-slate-200 hover:border-indigo-200'
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      isActive ? 'bg-[#4338CA] text-white' : `${bgClass} ${textClass}`
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <span
                    className={`text-xs font-semibold leading-tight text-center line-clamp-2 ${
                      isActive ? 'text-[#4338CA]' : 'text-slate-800'
                    }`}
                  >
                    {cat.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Desktop / Tablet Vertical Categories Sidebar (md+) */}
          <aside
            aria-label="Product Categories"
            className="hidden md:flex flex-col w-24 lg:w-28 shrink-0 gap-2 h-full min-h-0 overflow-y-auto pr-0.5 pb-2"
          >
            {dynamicCategories.map((cat) => {
              const isActive = selectedCategory === cat.id;
              const { Icon, bgClass, textClass } = getCategoryVisual(cat.id, cat.iconKey);
              return (
                <button
                  key={`desktop-cat-${cat.id}`}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`w-full min-h-[78px] rounded-2xl bg-white p-2 flex flex-col items-center justify-center gap-1.5 shadow-sm transition-all shrink-0 ${
                    isActive
                      ? 'border-2 border-[#4338CA] bg-indigo-50/70'
                      : 'border border-slate-200 hover:border-indigo-200'
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      isActive ? 'bg-[#4338CA] text-white' : `${bgClass} ${textClass}`
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <span
                    className={`text-xs sm:text-sm font-semibold leading-tight text-center line-clamp-2 ${
                      isActive ? 'text-[#4338CA]' : 'text-slate-800'
                    }`}
                  >
                    {cat.label}
                  </span>
                </button>
              );
            })}
          </aside>

          {/* CENTER WORKSPACE: PINNED SEARCH + SCROLLABLE 1-TAP VISUAL PRODUCT GRID */}
          <div className="flex-1 min-w-0 w-full flex flex-col gap-3 md:h-full md:min-h-0 md:overflow-hidden">
            {/* Search, Camera Barcode Scanner & Tax Mode Bar (Pinned at Top) */}
            <div className="w-full max-w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
              <div className="flex-1 min-w-0 relative">
                <div className="w-full min-w-0 flex items-center gap-1.5 p-1.5 sm:p-2 rounded-2xl bg-white border border-slate-200 shadow-sm">
                  <ScanLine className="w-5 h-5 text-[#4338CA] ml-1.5 shrink-0" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchInput}
                    onChange={(e) => {
                      setSearchInput(e.target.value);
                      setShowDropdown(true);
                    }}
                    onKeyDown={handleBarcodeKeyDown}
                    placeholder="Scan barcode or search by name / HSN..."
                    className="w-full min-w-0 flex-1 bg-transparent text-xs sm:text-sm text-[#0F172A] placeholder-slate-400 focus:outline-none px-1"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        setShowDropdown(false);
                      }}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 shrink-0"
                      title="Clear search & restore category view"
                      aria-label="Clear search"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCameraScannerOpen(true)}
                    className="px-2.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#0D9488] border border-teal-200 text-xs font-bold transition-colors shrink-0 flex items-center gap-1.5"
                    title="Live Camera Barcode Scan"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">Scan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomItemModal(true)}
                    className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#4338CA] border border-indigo-200 text-xs font-bold transition-colors shrink-0 flex items-center gap-1"
                    title="Add unlisted custom item"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Custom</span>
                  </button>
                </div>

                {/* Mobile-only dropdown suggestions (< 768px). Hidden on desktop & tablet (md:hidden) so search filters the grid directly */}
                {showDropdown && searchInput.trim() && filteredProducts.length > 0 && (
                  <div className="md:hidden absolute top-full left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-30 divide-y divide-slate-100 overflow-hidden max-h-72 overflow-y-auto">
                    {filteredProducts.map((p) => {
                      const isLowStock = p.stock_qty <= (p.low_stock_alert || 5);
                      const isOutOfStock = p.stock_qty <= 0;
                      return (
                        <div
                          key={`drop-${p.id}`}
                          onClick={() => {
                            addItemToCart(p);
                            setSearchInput('');
                            setShowDropdown(false);
                          }}
                          className="p-2.5 hover:bg-slate-50 cursor-pointer flex items-center justify-between gap-3 text-xs transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-11 h-11 aspect-square bg-white border border-slate-200 rounded-lg p-1 overflow-hidden flex items-center justify-center shrink-0">
                              {p.image_url ? (
                                <img
                                  src={p.image_url}
                                  alt={p.name}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <Package className="w-5 h-5 text-slate-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="font-bold text-[#0F172A] truncate">{p.name}</p>
                                {isOutOfStock ? (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                                    Out
                                  </span>
                                ) : isLowStock ? (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                                    Low: {p.stock_qty}
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-[10px] text-slate-500 font-mono truncate">
                                {p.barcode ? `${p.barcode} • ` : ''}Stock: {p.stock_qty} {p.unit}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="font-bold text-[#4338CA] font-mono">
                              ₹{Number(p.selling_price).toFixed(2)}
                            </span>
                            <p className="text-[10px] text-slate-500">GST {p.gst_rate}%</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Smart Rank / A-Z Toggle Pill + Tax Mode Switcher */}
              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto max-w-full overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setSortMode((prev) => (prev === 'smart' ? 'az' : 'smart'))}
                  className={`px-2.5 py-2 rounded-2xl border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                    sortMode === 'smart'
                      ? 'bg-indigo-50 text-[#4338CA] border-indigo-200 shadow-xs'
                      : 'bg-white text-slate-600 border-slate-200 hover:text-[#0F172A]'
                  }`}
                  title={
                    sortMode === 'smart'
                      ? 'Sorted by Smart Velocity Score (Top Sellers First) — Click for A–Z'
                      : 'Sorted Alphabetically (A–Z) — Click for Smart Rank'
                  }
                >
                  <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                  <span>{sortMode === 'smart' ? 'Smart Rank' : 'A–Z'}</span>
                </button>

                <div className="flex items-center bg-slate-100 p-1 rounded-2xl border border-slate-200 text-xs shrink-0 flex-1 sm:flex-initial">
                  <button
                    type="button"
                    onClick={() => handleToggleTaxMode('inclusive')}
                    className={`flex-1 sm:flex-initial px-2.5 py-1.5 rounded-xl font-bold transition-all whitespace-nowrap ${
                      taxMode === 'inclusive'
                        ? 'bg-white text-[#4338CA] shadow-sm'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                    title="Selling price already includes GST"
                  >
                    Tax Incl.
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleTaxMode('exclusive')}
                    className={`flex-1 sm:flex-initial px-2.5 py-1.5 rounded-xl font-bold transition-all whitespace-nowrap ${
                      taxMode === 'exclusive'
                        ? 'bg-white text-[#4338CA] shadow-sm'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                    title="Add GST on top of item base price"
                  >
                    Tax Excl.
                  </button>
                </div>
              </div>
            </div>

            {/* Live X → Y Co-Purchase ("Often Bought Together") Touch Strip */}
            {coPurchaseRecs.length > 0 && (
              <div className="shrink-0 bg-white border border-indigo-200 rounded-2xl p-2 shadow-xs">
                <div className="flex items-center justify-between gap-2 px-1 mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4338CA]">
                      <Zap className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      <span>Often Bought Together</span>
                    </span>
                    <span className="text-[10px] text-slate-500 hidden sm:inline">
                      1-tap add from store basket history
                    </span>
                  </div>
                  <span className="text-[10px] font-mono font-semibold text-[#0D9488]">
                    Top {coPurchaseRecs.length} matches
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {coPurchaseRecs.map((rec) => {
                    const p = rec.product;
                    const priceNum = Number(p.selling_price) || 0;
                    const initialChar = (p.name || 'P').trim().charAt(0).toUpperCase();
                    const fallbackBadgeStyle = getProductInitialStyle(p.name || 'P');
                    return (
                      <div
                        key={`rec-${p.id}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => addItemToCart(p)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            addItemToCart(p);
                          }
                        }}
                        className="group flex items-center gap-2 p-1.5 rounded-xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-200 hover:border-[#4338CA] text-left transition-all active:scale-[0.98] cursor-pointer"
                      >
                        <div className="w-10 h-10 bg-white rounded-lg border border-slate-200 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.name}
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <span
                              className={`w-full h-full rounded flex items-center justify-center text-xs font-black ${fallbackBadgeStyle}`}
                            >
                              {initialChar}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-semibold text-[#0F172A] truncate leading-tight">
                            {p.name}
                          </p>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-xs font-extrabold font-mono text-[#0F172A]">
                              ₹{Number.isInteger(priceNum) ? priceNum : priceNum.toFixed(2)}
                            </span>
                            <span className="text-[9px] font-semibold px-1 py-0.5 rounded bg-teal-50 text-[#0D9488] border border-teal-200 truncate">
                              {rec.totalPairHits}× paired
                            </span>
                          </div>
                        </div>
                        {renderCardQtyControl(p, true)}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Scrollable 1-Tap Visual Product Grid Zone (Only this box scrolls on md+; bottom clearance on mobile for sticky bar) */}
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto pb-28 md:pb-4 pr-0.5">
              {loadingProducts ? (
                <div className="p-16 bg-white rounded-2xl border border-slate-200 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
                  <span>Loading store products...</span>
                </div>
              ) : storeProducts.length === 0 ? (
                <div className="p-12 bg-white rounded-2xl border border-slate-200 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] mx-auto">
                    <Package className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[#0F172A]">No products in your store catalog yet</h3>
                    <p className="text-xs text-slate-500">
                      Add products in Product Master to enable 1-tap visual counter billing.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onNavigateToProducts}
                    className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-sm"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Go to Product Master</span>
                  </button>
                </div>
              ) : gridProducts.length === 0 ? (
                <div className="p-12 bg-white rounded-2xl border border-slate-200 text-center space-y-2.5">
                  <p className="text-xs text-slate-500">
                    No products found
                    {searchInput.trim()
                      ? ` matching "${searchInput.trim()}"`
                      : selectedCategory !== '__ALL__'
                        ? ` in "${selectedCategory}"`
                        : ''}
                    .
                  </p>
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    {searchInput.trim() && (
                      <button
                        type="button"
                        onClick={() => setSearchInput('')}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                      >
                        Clear Search
                      </button>
                    )}
                    {!searchInput.trim() && selectedCategory !== '__ALL__' && (
                      <button
                        type="button"
                        onClick={() => setSelectedCategory('__ALL__')}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                      >
                        Show All Items
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCustomItemModal(true)}
                      className="px-3 py-1.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Custom Item</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className={
                    isSidebarCollapsed
                      ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5'
                      : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5'
                  }
                >
                  {gridProducts.map((p) => {
                    const inCartQty = cartQtyMap.get(p.id) || 0;
                    const priceNum = Number(p.selling_price) || 0;
                    const initialChar = (p.name || 'P').trim().charAt(0).toUpperCase();
                    const fallbackBadgeStyle = getProductInitialStyle(p.name || 'P');
                    const isOutOfStock = p.stock_qty <= 0;
                    const rankBadge = topSellerBadgeMap.get(p.id);

                    return (
                      <div
                        key={p.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => addItemToCart(p)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            addItemToCart(p);
                          }
                        }}
                        className={`group relative flex flex-col justify-between bg-white rounded-xl border p-2 text-left transition-all active:scale-[0.98] cursor-pointer shadow-xs hover:shadow-md ${
                          inCartQty > 0
                            ? 'border-[#0D9488] ring-1 ring-teal-200'
                            : 'border-slate-200 hover:border-[#4338CA]'
                        }`}
                      >
                        {/* Top-right Live Quantity Badge */}
                        {inCartQty > 0 && (
                          <span className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded-full bg-[#0D9488] text-white text-[11px] font-extrabold font-mono shadow-sm">
                            x{inCartQty}
                          </span>
                        )}

                        {/* Top-left Out Stock or Top Seller / Fast Moving Pill */}
                        {isOutOfStock ? (
                          <span className="absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-bold">
                            Out
                          </span>
                        ) : rankBadge ? (
                          <span
                            className={`absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded-md border text-[9px] font-bold ${
                              rankBadge === 'Top #1'
                                ? 'bg-indigo-50 text-[#4338CA] border-indigo-200'
                                : 'bg-teal-50 text-[#0D9488] border-teal-200'
                            }`}
                          >
                            {rankBadge}
                          </span>
                        ) : null}

                        {/* Compact Studio White Product Image Frame (h-24 xl:h-28) */}
                        <div className="h-24 xl:h-28 w-full bg-white rounded-lg p-1.5 flex items-center justify-center overflow-hidden border border-slate-100 mb-1.5">
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.name}
                              loading="lazy"
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <div
                              className={`w-14 h-14 rounded-xl border flex flex-col items-center justify-center ${fallbackBadgeStyle}`}
                            >
                              <span className="text-lg font-black leading-none">{initialChar}</span>
                              <Package className="w-3 h-3 opacity-70 mt-0.5" />
                            </div>
                          )}
                        </div>

                        {/* Product Title & Bottom Price + Inline Stepper */}
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-[#0F172A] line-clamp-2 leading-snug min-h-[2rem]">
                            {p.name}
                          </p>
                          <div className="flex items-end justify-between gap-1.5 pt-0.5">
                            <div className="min-w-0">
                              <span className="text-base font-extrabold text-[#0F172A] font-mono leading-none block">
                                ₹{Number.isInteger(priceNum) ? priceNum : priceNum.toFixed(2)}
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono">
                                {p.stock_qty} {p.unit || 'pcs'} • {p.gst_rate || 0}%
                              </span>
                            </div>
                            {renderCardQtyControl(p)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ================= RIGHT-HAND LOCKED ACTIVE BILL PANEL (Desktop / Tablet md+) ================= */}
        <div className="hidden md:flex w-full md:w-[310px] lg:w-[345px] xl:w-[360px] md:h-full shrink-0 bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex-col gap-2 md:overflow-hidden">
          {/* PINNED TOP: Active Bill Header + Single-Row Bill #/Date + Compact Collapsible Customer/GST/Vehicle */}
          <div className="shrink-0 space-y-1.5">
            {/* Cart Header & Hold / Clear Actions */}
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-100">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm font-bold text-[#0F172A]">Active Bill</span>
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-[#4338CA] border border-indigo-100 text-[10px] font-bold font-mono">
                  {totalCartQty} qty
                </span>
              </div>
              {cart.length > 0 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleHoldCurrentBill}
                    className="text-[#4338CA] hover:bg-indigo-50 px-2 py-0.5 rounded-lg flex items-center gap-1 text-[11px] font-bold transition-colors"
                    title="Hold / park current bill and bill next customer"
                  >
                    <PauseCircle className="w-3.5 h-3.5" />
                    <span>Hold</span>
                  </button>
                  {canClearCart && (
                    <button
                      type="button"
                      onClick={handleClearCart}
                      className="text-rose-600 hover:bg-rose-50 px-2 py-0.5 rounded-lg flex items-center gap-1 text-[11px] font-semibold transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Single-Row Bill # & Bill Date */}
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                placeholder="INV-2026-0001"
                title="Bill / Invoice Number"
                className="h-8 w-full bg-slate-50 border border-slate-200 rounded-lg px-2 text-xs text-[#0F172A] font-mono font-bold focus:outline-none focus:border-[#4338CA] focus:bg-white"
              />
              <input
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                title="Bill Date"
                className="h-8 w-full bg-slate-50 border border-slate-200 rounded-lg px-2 text-xs text-[#0F172A] font-mono font-bold focus:outline-none focus:border-[#4338CA] focus:bg-white"
              />
            </div>

            {/* Compact Single-Line Collapsible Customer / GST / Vehicle Pill */}
            {renderCustomerGstAccordion()}
          </div>

          {/* MIDDLE SCROLLABLE CART LINE ITEMS (Bulk of right column; fits 6-8 compact rows) */}
          <div className="flex-1 min-h-[240px] md:min-h-0 overflow-y-auto border border-slate-200 rounded-xl bg-white">
            {cart.length === 0 ? (
              <div className="h-full min-h-[140px] py-6 px-4 flex items-center justify-center text-center bg-slate-50/60">
                <p className="text-xs font-medium text-slate-500">
                  Tap any product card or scan a barcode to start billing.
                </p>
              </div>
            ) : (
              renderCartItemsList()
            )}
          </div>

          {/* PINNED BOTTOM: Streamlined Totals (Taxable Subtotal + GST = Total) & Checkout */}
          <div className="shrink-0 space-y-1.5 pt-2 border-t border-slate-200">
            <div className="space-y-0.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Taxable Subtotal</span>
                <span className="font-mono font-semibold text-[#0F172A]">
                  ₹{taxableSubtotal.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">GST (CGST+SGST)</span>
                <span className="font-mono font-semibold text-[#0D9488]">
                  +₹{totalGst.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Discount (₹)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={!canApplyDiscount}
                  value={canApplyDiscount ? (discountInput === '' ? '' : String(discountInput)) : '0'}
                  onChange={(e) => {
                    if (!canApplyDiscount) return;
                    const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                    setDiscountInput(cleaned === '' ? '' : parseFloat(cleaned) || 0);
                  }}
                  placeholder={canApplyDiscount ? '0' : 'Locked'}
                  title={canApplyDiscount ? 'Bill discount amount' : 'Discount permission disabled by Store Owner'}
                  className="h-6 w-16 text-right bg-slate-50 border border-slate-200 rounded-md px-1.5 text-xs text-[#0F172A] font-mono focus:outline-none focus:border-[#4338CA] focus:bg-white disabled:opacity-50 disabled:cursor-not-allowed"
                />
              </div>
              <div className="flex items-baseline justify-between pt-1 border-t border-slate-100">
                <span className="text-sm font-bold text-[#0F172A]">Total</span>
                <span className="text-xl font-black text-[#0F172A] font-mono">
                  ₹{grandTotal.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {/* Payment Mode Pills (Cash, UPI, Card) */}
            <div className="grid grid-cols-3 gap-1">
              {[
                { id: 'Cash', label: 'Cash', icon: Banknote },
                { id: 'UPI', label: 'UPI', icon: Smartphone },
                { id: 'Card', label: 'Card', icon: CreditCard },
              ].map((mode) => {
                const Icon = mode.icon;
                const isSelected = paymentMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setPaymentMode(mode.id as any)}
                    className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg border text-xs font-bold transition-all ${
                      isSelected
                        ? 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{mode.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Compact Utility Row: Udhar, A4 Checkbox, Print/Preview/WA */}
            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setPaymentMode('Udhar Khata')}
                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold flex items-center gap-1 transition-all ${
                  paymentMode === 'Udhar Khata'
                    ? 'bg-amber-50 text-amber-800 border-amber-400'
                    : 'bg-white text-slate-500 border-slate-200 hover:text-slate-800'
                }`}
              >
                <BookOpen className="w-3 h-3" />
                <span>Udhar</span>
              </button>

              <label className="flex items-center gap-1 cursor-pointer select-none text-[10px] font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={printA4Format}
                  onChange={(e) => setPrintA4Format(e.target.checked)}
                  className="rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA]"
                />
                <span>A4</span>
              </label>

              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[10px]">
                <button
                  type="button"
                  onClick={() => setDispatchPref('print')}
                  className={`px-1.5 py-0.5 rounded font-bold ${
                    dispatchPref === 'print' ? 'bg-white text-[#4338CA] shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setDispatchPref('both')}
                  className={`px-1.5 py-0.5 rounded font-bold ${
                    dispatchPref === 'both' ? 'bg-white text-[#4338CA] shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  Modal
                </button>
                <button
                  type="button"
                  onClick={() => setDispatchPref('whatsapp')}
                  className={`px-1.5 py-0.5 rounded font-bold ${
                    dispatchPref === 'whatsapp' ? 'bg-white text-[#0D9488] shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  WA
                </button>
              </div>
            </div>

            {/* Primary Full-Width PAY & PRINT BILL Button (h-11) */}
            <button
              type="button"
              onClick={handleGenerateAndSaveBill}
              disabled={isProcessing || cart.length === 0}
              className="w-full h-11 px-4 rounded-xl bg-[#0D9488] hover:bg-teal-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-sm disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving &amp; Printing...</span>
                </>
              ) : (
                <>
                  <Printer className="w-4 h-4" />
                  <span>PAY &amp; PRINT BILL</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ================= STICKY MOBILE BOTTOM CHECKOUT BAR (< 768px) ================= */}
      {cart.length > 0 && !isMobileCartOpen && !receiptModalOpen && (
        <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-8px_24px_rgba(15,23,42,0.10)] px-3.5 pt-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 truncate">
              {cart.length} {cart.length === 1 ? 'item' : 'items'} • {totalCartQty} qty
            </p>
            <p className="text-lg font-extrabold text-slate-900 font-mono leading-tight">
              ₹{grandTotal.toLocaleString('en-IN')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canClearCart && (
              <button
                type="button"
                onClick={clearBillNow}
                className="h-10 px-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 text-xs font-bold inline-flex items-center gap-1 active:scale-95 transition-transform"
                title="Cancel / Clear current bill"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsMobileCartOpen(true)}
              className="h-10 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-bold shadow-sm inline-flex items-center gap-1.5 active:scale-[0.98] transition-all"
            >
              <span>Review &amp; Pay</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ================= FULL-SCREEN MOBILE CART & BILLING SHEET (< 768px, z-[90]) ================= */}
      {isMobileCartOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[90] bg-white flex flex-col md:hidden text-[#0F172A]">
            {/* Pinned Mobile Sheet Header */}
            <div className="shrink-0 px-4 py-3 border-b border-slate-200 bg-white space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-base font-bold text-[#0F172A] truncate">
                    Active Bill ({totalCartQty} qty)
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {cart.length > 0 && canClearCart && (
                    <button
                      type="button"
                      onClick={clearBillNow}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Clear Bill</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsMobileCartOpen(false)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Items</span>
                  </button>
                </div>
              </div>

              {/* Editable Bill # & Date Row */}
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={billNumber}
                  onChange={(e) => setBillNumber(e.target.value)}
                  placeholder="INV-2026-0001"
                  title="Bill / Invoice Number"
                  className="h-8 w-full bg-slate-50 border border-slate-200 rounded-lg px-2 text-xs text-[#0F172A] font-mono font-bold focus:outline-none focus:border-[#4338CA] focus:bg-white"
                />
                <input
                  type="date"
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  title="Bill Date"
                  className="h-8 w-full bg-slate-50 border border-slate-200 rounded-lg px-2 text-xs text-[#0F172A] font-mono font-bold focus:outline-none focus:border-[#4338CA] focus:bg-white"
                />
              </div>
            </div>

            {/* Scrollable Middle Cart Items + Customer/GST/Vehicle Accordion */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2 space-y-3">
              {cart.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <p className="text-xs font-medium text-slate-500">
                    No items in this bill yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsMobileCartOpen(false)}
                    className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Items from Catalog</span>
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white overflow-hidden">
                  {renderCartItemsList()}
                </div>
              )}

              {renderCustomerGstAccordion()}
            </div>

            {/* Pinned Bottom Checkout Footer */}
            <div className="shrink-0 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-slate-200 bg-slate-50 space-y-2.5">
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Taxable Subtotal</span>
                  <span className="font-mono font-semibold text-[#0F172A]">
                    ₹{taxableSubtotal.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">GST (CGST+SGST)</span>
                  <span className="font-mono font-semibold text-[#0D9488]">
                    +₹{totalGst.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Discount (₹)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={!canApplyDiscount}
                    value={canApplyDiscount ? (discountInput === '' ? '' : String(discountInput)) : '0'}
                    onChange={(e) => {
                      if (!canApplyDiscount) return;
                      const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                      setDiscountInput(cleaned === '' ? '' : parseFloat(cleaned) || 0);
                    }}
                    placeholder={canApplyDiscount ? '0' : 'Locked'}
                    className="h-7 w-20 text-right bg-white border border-slate-200 rounded-md px-2 text-xs text-[#0F172A] font-mono focus:outline-none focus:border-[#4338CA] disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
                <div className="flex items-baseline justify-between pt-1.5 border-t border-slate-200">
                  <span className="text-sm font-bold text-[#0F172A]">Total</span>
                  <span className="text-2xl font-black text-[#0F172A] font-mono">
                    ₹{grandTotal.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {/* Touch Payment Mode Pills + A4 Toggle */}
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { id: 'Cash', label: 'Cash', icon: Banknote },
                  { id: 'UPI', label: 'UPI', icon: Smartphone },
                  { id: 'Card', label: 'Card', icon: CreditCard },
                  { id: 'Udhar Khata', label: 'Udhar', icon: BookOpen },
                ].map((mode) => {
                  const Icon = mode.icon;
                  const isSelected = paymentMode === mode.id;
                  return (
                    <button
                      key={`mob-pay-${mode.id}`}
                      type="button"
                      onClick={() => setPaymentMode(mode.id as any)}
                      className={`flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl border text-[11px] font-bold transition-all ${
                        isSelected
                          ? mode.id === 'Udhar Khata'
                            ? 'bg-amber-50 text-amber-800 border-amber-400'
                            : 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{mode.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer select-none font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={printA4Format}
                    onChange={(e) => setPrintA4Format(e.target.checked)}
                    className="rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA]"
                  />
                  <span>A4 Tax Invoice</span>
                </label>

                <div className="flex items-center bg-white p-0.5 rounded-lg border border-slate-200 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDispatchPref('print')}
                    className={`px-2 py-0.5 rounded font-bold ${
                      dispatchPref === 'print' ? 'bg-indigo-50 text-[#4338CA]' : 'text-slate-600'
                    }`}
                  >
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => setDispatchPref('both')}
                    className={`px-2 py-0.5 rounded font-bold ${
                      dispatchPref === 'both' ? 'bg-indigo-50 text-[#4338CA]' : 'text-slate-600'
                    }`}
                  >
                    Modal
                  </button>
                  <button
                    type="button"
                    onClick={() => setDispatchPref('whatsapp')}
                    className={`px-2 py-0.5 rounded font-bold ${
                      dispatchPref === 'whatsapp' ? 'bg-teal-50 text-[#0D9488]' : 'text-slate-600'
                    }`}
                  >
                    WA
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGenerateAndSaveBill}
                disabled={isProcessing || cart.length === 0}
                className="h-12 w-full rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-base shadow-md flex items-center justify-center gap-2 transition-all disabled:opacity-50"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Saving &amp; Printing...</span>
                  </>
                ) : (
                  <>
                    <Printer className="w-5 h-5" />
                    <span>PAY &amp; PRINT BILL</span>
                  </>
                )}
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* ================= MODAL: LIVE CAMERA BARCODE SCANNER ================= */}
      {cameraScannerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm">
          <div className="relative w-full max-w-md bg-white border border-slate-200 rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#0D9488]" />
                <span>Live Barcode Scanner</span>
              </h3>
              <button
                type="button"
                onClick={() => setCameraScannerOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cameraScannerError ? (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{cameraScannerError}</span>
              </div>
            ) : (
              <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-slate-100 border border-slate-200">
                <video
                  ref={cameraVideoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-6 border-2 border-dashed border-[#0D9488] rounded-xl pointer-events-none" />
              </div>
            )}

            <p className="text-xs text-slate-600 text-center">{cameraScannerHint}</p>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setCameraScannerOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Close Scanner
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: QUICK CUSTOM ITEM ================= */}
      {customItemModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm">
          <div className="relative w-full max-w-sm bg-white border border-slate-200 rounded-3xl p-6 shadow-2xl space-y-4 text-slate-900">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <h3 className="text-sm font-bold text-[#0F172A]">Add Custom Item to Bill</h3>
              <button
                onClick={() => setCustomItemModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddCustomItem} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 uppercase mb-1">
                  Item Description *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g. Loose Sugar 1kg"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 uppercase mb-1">
                    Price (₹) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={customPrice}
                    onChange={(e) =>
                      setCustomPrice(e.target.value === '' ? '' : parseFloat(e.target.value))
                    }
                    placeholder="45.00"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-[#4338CA] font-bold font-mono focus:outline-none focus:border-[#4338CA] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 uppercase mb-1">
                    Qty
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={customQty}
                    onChange={(e) =>
                      setCustomQty(e.target.value === '' ? '' : parseInt(e.target.value))
                    }
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono focus:outline-none focus:border-[#4338CA] focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 uppercase mb-1">
                  GST Rate
                </label>
                <select
                  value={customGst}
                  onChange={(e) => setCustomGst(Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                >
                  <option value={0}>0% GST</option>
                  <option value={5}>5% GST</option>
                  <option value={12}>12% GST</option>
                  <option value={18}>18% GST</option>
                  <option value={28}>28% GST</option>
                </select>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCustomItemModal(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs shadow-sm"
                >
                  + Add to Bill
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: PRINTABLE RECEIPT & WHATSAPP ================= */}
      {receiptModalOpen && completedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm overflow-y-auto">
          <div className={`relative w-full ${modalPrintFormat === 'a4' ? 'max-w-4xl' : 'max-w-md'} bg-white text-slate-900 rounded-3xl p-6 sm:p-8 shadow-2xl my-auto space-y-4 border border-slate-200 transition-all`}>
            {/* Action Bar (Hidden during print) */}
            <div className="no-print flex items-center justify-between pb-3 border-b border-slate-200">
              <span className="text-xs font-bold text-[#0D9488] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>Bill Finalized & Saved!</span>
              </span>
              <button
                onClick={() => {
                  setReceiptModalOpen(false);
                  setCompletedInvoice(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Toggle: 58mm Thermal vs A4 Tax Invoice */}
            <div className="no-print flex items-center justify-center p-1 bg-slate-100 rounded-xl border border-slate-200 text-xs font-bold gap-1">
              <button
                type="button"
                onClick={() => setModalPrintFormat('thermal')}
                className={`flex-1 py-1.5 px-3 rounded-lg text-center transition-all ${modalPrintFormat === 'thermal'
                  ? 'bg-white text-[#4338CA] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                58mm Thermal Receipt
              </button>
              <button
                type="button"
                onClick={() => setModalPrintFormat('a4')}
                className={`flex-1 py-1.5 px-3 rounded-lg text-center transition-all ${modalPrintFormat === 'a4'
                  ? 'bg-white text-[#4338CA] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                A4 Tax Invoice
              </button>
            </div>

            {/* On-Screen Receipt Preview Body (Strictly hidden during print via #nivo-print-root portal) */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 max-h-[60vh] overflow-y-auto">
              {modalPrintFormat === 'thermal' ? (
                <div className="w-full max-w-[280px] mx-auto bg-white p-3 rounded-xl shadow-xs border border-slate-200">
                  <ThermalReceipt
                    storeProfile={userProfile}
                    invoice={completedInvoice}
                    items={completedItems}
                    productsLookup={storeProducts}
                  />
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  <A4TaxInvoice
                    storeProfile={userProfile}
                    invoice={completedInvoice}
                    items={completedItems}
                    productsLookup={storeProducts}
                  />
                </div>
              )}
            </div>

            {/* Quick WhatsApp Phone Number Override */}
            <div className="no-print pt-2 space-y-2 border-t border-slate-200">
              <label className="block text-[10px] font-semibold text-slate-600 uppercase">
                Send WhatsApp Bill to Mobile:
              </label>
              <div className="flex gap-2">
                <input
                  type="tel"
                  maxLength={10}
                  value={modalPhone}
                  onChange={(e) => setModalPhone(e.target.value.replace(/\D/g, ''))}
                  placeholder="10-digit mobile number"
                  className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => handleShareWhatsApp(modalPhone)}
                  className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center gap-1.5 transition-colors shadow-sm shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </div>
            </div>

            {/* Working Action Buttons */}
            <div className="no-print pt-1 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => window.print()}
                  className="py-2.5 px-3 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                >
                  <Printer className="w-4 h-4" />
                  <span>{modalPrintFormat === 'a4' ? 'Print A4 Invoice' : 'Print Receipt'}</span>
                </button>

                <button
                  onClick={() => handleShareWhatsApp(modalPhone)}
                  className="py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                >
                  <Share2 className="w-4 h-4" />
                  <span>WhatsApp Bill</span>
                </button>
              </div>

              <button
                onClick={() => {
                  setReceiptModalOpen(false);
                  setCompletedInvoice(null);
                }}
                className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors"
              >
                + Start Next Bill
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single Dedicated React Portal Print Container (#nivo-print-root) directly under document.body */}
      {completedInvoice &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="nivo-print-root">
            <style>{
              modalPrintFormat === 'a4'
                ? `@page { size: A4 portrait; margin: 0; }`
                : `@page { size: 58mm auto; margin: 0; }`
            }</style>
            {modalPrintFormat === 'a4' ? (
              <A4TaxInvoice
                storeProfile={userProfile}
                invoice={completedInvoice}
                items={completedItems}
                productsLookup={storeProducts}
              />
            ) : (
              <ThermalReceipt
                storeProfile={userProfile}
                invoice={completedInvoice}
                items={completedItems}
                productsLookup={storeProducts}
              />
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
