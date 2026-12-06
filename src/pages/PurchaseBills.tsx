import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Upload,
  FileText,
  ScanLine,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  PackageCheck,
  Building2,
  Receipt,
  Calendar,
  Layers,
  ArrowRight,
  Sparkles,
  RefreshCw,
  ExternalLink,
  Eye,
  X,
  FileCode,
  Image as ImageIcon,
  Barcode,
  Phone,
  MapPin,
  Mail,
  ShieldCheck,
  Tag,
  QrCode,
  Smartphone,
  Copy,
  Check,
  ArrowUp,
  ArrowDown,
  Search,
  Users,
  RotateCcw,
  FileSpreadsheet,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Scissors,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Edit2,
  CreditCard,
  Landmark,
  Banknote,
  Printer,
  Camera,
} from 'lucide-react';
import { createPortal } from 'react-dom';
import * as pdfjsLib from 'pdfjs-dist';
import QRCode from 'react-qr-code';
import { supabase as rawSupabase } from '../lib/supabase';
import { storeDb as supabase } from '../lib/storeDb';
import { useStorePermissions } from '../hooks/useStorePermissions';
import { uploadToR2 } from '../lib/r2Upload';
import { convertToGroqJpeg } from '../utils/groqImageConverter';
import { ChequePrinter } from '../components/ChequePrinter';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import {
  StoreProfile,
  PurchaseBillItem,
  PurchaseBillData,
  PurchaseBillRecord,
  Product,
  Supplier,
  VendorPayment,
  StoreBankAccount,
  PurchaseDebitNote,
  PurchaseDebitNoteItem,
} from '../types';

// Configure pdfjs-dist worker using Vite's new URL
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

// Standard Retail Category & Sub-Category Hierarchy
export const RETAIL_CATEGORIES: Record<string, string[]> = {
  'Groceries & Staples': [
    'Atta & Flours',
    'Rice & Grains',
    'Pulses & Dal',
    'Spices & Masala',
    'Salt, Sugar & Jaggery',
    'Dry Fruits & Nuts',
    'Pooja Essentials',
    'Other Staples',
  ],
  'Edible Oils & Ghee': [
    'Refined Sunflower Oil',
    'Mustard Oil (Sarson)',
    'Soybean Oil',
    'Groundnut Oil',
    'Desi Ghee',
    'Vanaspati',
    'Olive Oil',
    'Other Cooking Oils',
  ],
  'Dairy, Bakery & Eggs': [
    'Milk & Curd (Dahi)',
    'Paneer & Butter',
    'Bread & Buns',
    'Eggs',
    'Cheese & Cream',
    'Toast & Rusk',
    'Other Dairy',
  ],
  'Snacks & Confectionery': [
    'Biscuits & Cookies',
    'Namkeen & Mixtures',
    'Chips & Crisps',
    'Noodles & Instant Pasta',
    'Chocolates & Candies',
    'Indian Sweets (Mithai)',
    'Other Snacks',
  ],
  'Beverages & Tea': [
    'Tea & Chai Patti',
    'Coffee & Premix',
    'Juices & Cold Drinks',
    'Health Drinks',
    'Packaged Mineral Water',
    'Syrups & Concentrates',
  ],
  'Personal Care': [
    'Soaps & Body Wash',
    'Shampoo & Hair Care',
    'Toothpaste & Oral Care',
    'Hair Oil',
    'Skin Care & Creams',
    'Deodorants & Talc',
    'Sanitary & Hygiene',
  ],
  'Cleaning & Household': [
    'Detergent Powder & Bars',
    'Dishwash Bars & Liquids',
    'Floor & Surface Cleaners',
    'Toilet Cleaners',
    'Mosquito & Pest Repellents',
    'Air Fresheners',
    'Garbage Bags & Foils',
  ],
  'Packaged & Instant Food': [
    'Sauces, Ketchups & Dips',
    'Jams, Spreads & Honey',
    'Pickles & Chutneys',
    'Breakfast Cereals & Oats',
    'Ready to Eat & Mixes',
    'Baking Ingredients',
  ],
  'Other Retail Goods': [
    'Stationery & Batteries',
    'General Merchandise',
    'Other Items',
  ],
};

interface SelectedFileInfo {
  file: File;
  id: string;
  name: string;
  size: number;
  type: 'pdf' | 'image';
  previewUrl?: string;
  r2PublicUrl?: string;
  r2FileKey?: string;
  groqDataUrl?: string;
  width?: number;
  height?: number;
  sizeKB?: number;
}

interface PurchaseBillsProps {
  currentUser: any;
  userProfile: StoreProfile | null;
  onNavigateToProducts: () => void;
  activeSubTab?: 'new' | 'new-purchase' | 'ledger' | 'vendors' | 'returns' | 'debit-note' | string;
  onSelectSubTab?: (tab: string) => void;
}

// Format file size nicely
const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

// Clean decimal input: allow digits and at most one decimal point without forcing 0 on backspace
const sanitizeDecimalInput = (val: string): string => {
  if (!val) return '';
  const cleaned = val.replace(/[^0-9.]/g, '');
  const firstDot = cleaned.indexOf('.');
  if (firstDot === -1) return cleaned;
  return cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, '');
};

export interface ItemPriceCalculations {
  grossLineExcl: number;
  discPct: number;
  discAmt: number;
  totalExclTax: number;
  totalInclTax: number;
  totalReceivedUnits: number;
  buyInclTaxPerUnit: number;
  marginPct: number | null;
}

export const computeItemPrices = (
  qtyVal: number | string | undefined | null,
  freeQtyVal: number | string | undefined | null,
  buyExclTaxVal: number | string | undefined | null,
  discAmtVal: number | string | undefined | null,
  discPctVal: number | string | undefined | null,
  gstRateVal: number | string | undefined | null,
  mrpVal: number | string | undefined | null,
  discMode?: 'amount' | 'percent'
): ItemPriceCalculations => {
  const qty = parseFloat(String(qtyVal ?? 0)) || 0;
  const freeQty = parseFloat(String(freeQtyVal ?? 0)) || 0;
  const buyExclTax = parseFloat(String(buyExclTaxVal ?? 0)) || 0;
  const gstRate = parseFloat(String(gstRateVal ?? 0)) || 0;
  const mrp = parseFloat(String(mrpVal ?? 0)) || 0;

  // 1. grossLineExcl = qty * buyExclTax
  const grossLineExcl = Math.round(qty * buyExclTax * 100) / 100;

  // 2. discAmt / discPct synchronized cleanly according to explicit discMode (or non-zero amount fallback)
  let discPct = 0;
  let discAmt = 0;

  const discPctStr = discPctVal !== undefined && discPctVal !== null ? String(discPctVal).trim() : '';
  const discAmtStr = discAmtVal !== undefined && discAmtVal !== null ? String(discAmtVal).trim() : '';
  const parsedDiscPct = parseFloat(discPctStr) || 0;
  const parsedDiscAmt = parseFloat(discAmtStr) || 0;

  const preferAmount =
    discMode === 'amount' ||
    (discMode !== 'percent' && parsedDiscAmt > 0 && parsedDiscPct <= 0);

  if (preferAmount && discAmtStr !== '') {
    discAmt = parsedDiscAmt;
    discPct = grossLineExcl > 0 ? Math.round(((discAmt / grossLineExcl) * 100) * 100) / 100 : 0;
  } else if (discPctStr !== '' && (discMode === 'percent' || parsedDiscPct > 0 || discAmtStr === '')) {
    discPct = parsedDiscPct;
    discAmt = grossLineExcl > 0 ? Math.round(((grossLineExcl * discPct) / 100) * 100) / 100 : 0;
  } else if (discAmtStr !== '') {
    discAmt = parsedDiscAmt;
    discPct = grossLineExcl > 0 ? Math.round(((discAmt / grossLineExcl) * 100) * 100) / 100 : 0;
  }

  // 3. totalExclTax = Math.max(0, grossLineExcl - discAmt)
  const totalExclTax = Math.max(0, Math.round((grossLineExcl - discAmt) * 100) / 100);

  // 4. totalInclTax = totalExclTax * (1 + gstRate / 100)
  const totalInclTax = Math.round(totalExclTax * (1 + gstRate / 100) * 100) / 100;

  // 5. totalReceivedUnits = qty + freeQty
  const totalReceivedUnits = qty + freeQty;

  // 6. buyInclTaxPerUnit = totalReceivedUnits > 0 ? totalInclTax / totalReceivedUnits : netPerUnit * (1 + gstRate / 100)
  let buyInclTaxPerUnit = 0;
  if (totalReceivedUnits > 0 && totalInclTax > 0) {
    buyInclTaxPerUnit = Math.round((totalInclTax / totalReceivedUnits) * 100) / 100;
  } else if (buyExclTax > 0) {
    const effectiveDiscRatio =
      grossLineExcl > 0 ? Math.min(1, Math.max(0, discAmt / grossLineExcl)) : discPct / 100;
    const unitDiscountedExcl = buyExclTax * (1 - effectiveDiscRatio);
    const unitIncl = unitDiscountedExcl * (1 + gstRate / 100);
    buyInclTaxPerUnit = Math.round(unitIncl * 100) / 100;
  }

  // Margin % = ((mrp - buyInclTaxPerUnit) / mrp) * 100
  const marginPct =
    mrp > 0
      ? Math.round((((mrp - buyInclTaxPerUnit) / mrp) * 100) * 10) / 10
      : null;

  return {
    grossLineExcl,
    discPct,
    discAmt,
    totalExclTax,
    totalInclTax,
    totalReceivedUnits,
    buyInclTaxPerUnit,
    marginPct,
  };
};

/**
 * Unified row recalculation helper used by both OCR hydration and interactive editing.
 * Guarantees discount_amount / disc_mode='amount' immediately updates Total Excl., GST, Total Incl., Cost/Pc, and Margin%.
 */
export const recalculatePurchaseItem = (item: PurchaseBillItem): PurchaseBillItem => {
  const buyRate =
    Number(item.price_without_tax ?? item.purchase_price ?? item.purchase_rate) || 0;
  const qty = item.quantity ?? item.qty ?? 0;
  const rawDiscAmt = parseFloat(String(item.discount ?? 0)) || 0;
  const rawDiscPct = parseFloat(String(item.discount_percent ?? 0)) || 0;

  const resolvedMode: 'amount' | 'percent' =
    item.disc_mode === 'amount' || item.disc_mode === 'percent'
      ? item.disc_mode
      : rawDiscAmt > 0 && rawDiscPct <= 0
        ? 'amount'
        : rawDiscPct > 0
          ? 'percent'
          : 'amount';

  const calcs = computeItemPrices(
    qty,
    item.free_qty,
    buyRate,
    resolvedMode === 'amount' ? item.discount : null,
    resolvedMode === 'percent' ? item.discount_percent : null,
    item.gst_rate,
    item.mrp,
    resolvedMode
  );

  const lineAmount =
    calcs.totalExclTax > 0
      ? calcs.totalExclTax
      : Number(item.amount ?? item.total_amount) || 0;

  return {
    ...item,
    disc_mode: resolvedMode,
    discount: resolvedMode === 'amount' ? (rawDiscAmt > 0 ? rawDiscAmt : 0) : calcs.discAmt,
    discount_percent: resolvedMode === 'percent' ? rawDiscPct : 0,
    price_after_tax: calcs.buyInclTaxPerUnit > 0 ? calcs.buyInclTaxPerUnit : '',
    total_amount: lineAmount,
    amount: lineAmount,
  };
};

export const reverseCalculateBuyExclTax = (
  buyInclTaxPerUnitVal: number | string,
  qtyVal: number | string | undefined | null,
  freeQtyVal: number | string | undefined | null,
  discPctVal: number | string | undefined | null,
  gstRateVal: number | string | undefined | null
): number => {
  const buyInclTaxPerUnit = parseFloat(String(buyInclTaxPerUnitVal)) || 0;
  if (buyInclTaxPerUnit <= 0) return 0;

  const qty = parseFloat(String(qtyVal ?? 0)) || 0;
  const freeQty = parseFloat(String(freeQtyVal ?? 0)) || 0;
  const totalUnits = qty + freeQty;
  const discPct = parseFloat(String(discPctVal ?? 0)) || 0;
  const gstRate = parseFloat(String(gstRateVal ?? 0)) || 0;

  const discFactor = Math.max(0, 1 - discPct / 100);
  const gstFactor = 1 + gstRate / 100;

  if (discFactor <= 0 || gstFactor <= 0) return 0;

  if (totalUnits > 0 && qty > 0) {
    const totalInclTax = buyInclTaxPerUnit * totalUnits;
    const totalExclTax = totalInclTax / gstFactor;
    const grossLineExcl = totalExclTax / discFactor;
    const buyExclTax = grossLineExcl / qty;
    return Math.round(buyExclTax * 100) / 100;
  } else {
    const buyExclTax = buyInclTaxPerUnit / (discFactor * gstFactor);
    return Math.round(buyExclTax * 100) / 100;
  }
};

// Helper: Render up to first 4 pages of a PDF file onto offscreen canvas at 1.5x scale
const renderPdfToImageUrls = async (file: File, maxPages = 4): Promise<string[]> => {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
  });
  const pdfDoc = await loadingTask.promise;
  const numPages = Math.min(pdfDoc.numPages, maxPages);
  const dataUrls: string[] = [];

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.5 });

    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const context = canvas.getContext('2d');

    if (context) {
      await page.render({
        canvasContext: context,
        viewport: viewport,
        canvas: canvas,
      }).promise;
      dataUrls.push(canvas.toDataURL('image/jpeg', 0.85));
    }
  }

  return dataUrls;
};

export const PurchaseBills: React.FC<PurchaseBillsProps> = ({
  currentUser,
  userProfile,
  onNavigateToProducts,
  activeSubTab,
  onSelectSubTab,
}) => {
  const { isOwner } = useStorePermissions();
  // Mode: File Upload vs Raw Text Input
  const [inputMode, setInputMode] = useState<'upload' | 'text'>('upload');
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileInfo[]>([]);
  const [rawText, setRawText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Parsing & State
  const [isParsing, setIsParsing] = useState(false);
  const [parsingStatusText, setParsingStatusText] = useState('');
  const [isSavingStock, setIsSavingStock] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info' | 'warning';
    message: string;
  } | null>(null);

  // Editable Seller Details State
  const [supplierName, setSupplierName] = useState('');
  const [supplierGstin, setSupplierGstin] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');
  const [supplierContact, setSupplierContact] = useState('');
  const [supplierEmail, setSupplierEmail] = useState('');
  const [supplierFssai, setSupplierFssai] = useState('');
  const [supplierBankName, setSupplierBankName] = useState('');
  const [supplierAccountNumber, setSupplierAccountNumber] = useState('');
  const [supplierIfscCode, setSupplierIfscCode] = useState('');
  const [supplierBankBranch, setSupplierBankBranch] = useState('');
  const [supplierUpiId, setSupplierUpiId] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');

  // Whole-Bill Adjustments State
  const [cashDiscountMode, setCashDiscountMode] = useState<string>('%');
  const [cashDiscountPercent, setCashDiscountPercent] = useState<string>('');
  const [cashDiscountAmount, setCashDiscountAmount] = useState<string>('');
  const [roundOff, setRoundOff] = useState<string>('');

  // Line items state
  const [items, setItems] = useState<PurchaseBillItem[]>([]);

  // Barcode Camera Scanner & Quick Create Item Modal State
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const [scanTargetRowId, setScanTargetRowId] = useState<string | null>(null);
  const [scanToast, setScanToast] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);
  const scanToastTimerRef = useRef<number | null>(null);

  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickCreateTargetRowId, setQuickCreateTargetRowId] = useState<string | null>(null);
  const [qcBarcode, setQcBarcode] = useState('');
  const [qcName, setQcName] = useState('');
  const [qcHsn, setQcHsn] = useState('');
  const [qcCategory, setQcCategory] = useState('');
  const [qcSubCategory, setQcSubCategory] = useState('');
  const [qcUnit, setQcUnit] = useState('pcs');
  const [qcMrp, setQcMrp] = useState('');
  const [qcSellingPrice, setQcSellingPrice] = useState('');
  const [qcPurchasePrice, setQcPurchasePrice] = useState('');
  const [qcGstRate, setQcGstRate] = useState<number>(5);
  const [isSavingQuickCreate, setIsSavingQuickCreate] = useState(false);
  const [quickCreateError, setQuickCreateError] = useState<string | null>(null);

  const triggerScanToast = useCallback(
    (type: 'success' | 'info' | 'error', message: string) => {
      if (scanToastTimerRef.current) {
        window.clearTimeout(scanToastTimerRef.current);
      }
      setScanToast({ type, message });
      scanToastTimerRef.current = window.setTimeout(() => {
        setScanToast(null);
      }, 3500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (scanToastTimerRef.current) {
        window.clearTimeout(scanToastTimerRef.current);
      }
    };
  }, []);

  // Category & Sub-Category Options (derived from Store Catalog + Retail Defaults)
  const [storeCategories, setStoreCategories] = useState<string[]>(Object.keys(RETAIL_CATEGORIES));
  const [storeSubCategories, setStoreSubCategories] =
    useState<Record<string, string[]>>(RETAIL_CATEGORIES);
  const [storeCatalogProducts, setStoreCatalogProducts] = useState<Product[]>([]);

  // Saved Inward Bills History
  const [savedBills, setSavedBills] = useState<PurchaseBillRecord[]>([]);
  const [loadingSavedBills, setLoadingSavedBills] = useState(false);

  // Bill Details Modal & Document Viewer State
  const [detailsModalBill, setDetailsModalBill] = useState<PurchaseBillRecord | null>(null);
  const [modalResolvedUrls, setModalResolvedUrls] = useState<
    Array<{ name: string; url: string; isPdf: boolean }>
  >([]);
  const [loadingSignedUrls, setLoadingSignedUrls] = useState(false);
  const [viewerZoom, setViewerZoom] = useState<number>(1);
  const [viewerRotation, setViewerRotation] = useState<number>(0);
  const [activeViewerDocIndex, setActiveViewerDocIndex] = useState<number>(0);

  // Phone QR Scan Modal State - Persistent session across entire Purchase Bills page lifetime
  const [phoneQrModalOpen, setPhoneQrModalOpen] = useState(false);
  const [phoneQrSessionId] = useState<string>(() => crypto.randomUUID());
  const [phoneQrUrl, setPhoneQrUrl] = useState<string>('');
  const [isReceivingFromPhone, setIsReceivingFromPhone] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [receivedPhoneCount, setReceivedPhoneCount] = useState(0);
  const phoneQrChannelRef = useRef<any>(null);

  // Multi-Page Bill Grouping State
  const [clubAsSingleBill, setClubAsSingleBill] = useState(true);
  const [activeSeparateFileIndex, setActiveSeparateFileIndex] = useState(0);
  const [activeExtractedQueueIds, setActiveExtractedQueueIds] = useState<string[]>([]);

  // Purchase Hub Sub-tabs: 'new-purchase' | 'ledger' | 'vendors' | 'payments' | 'debit-note'
  type PurchaseHubTab = 'new-purchase' | 'ledger' | 'vendors' | 'payments' | 'debit-note';
  const [hubTab, _setHubTab] = useState<PurchaseHubTab>(() => {
    if (activeSubTab === 'ledger') return 'ledger';
    if (activeSubTab === 'vendors') return 'vendors';
    if (activeSubTab === 'payments') return 'payments';
    if (activeSubTab === 'returns' || activeSubTab === 'debit-note') return 'debit-note';
    return 'new-purchase';
  });

  const setHubTab = useCallback(
    (tab: PurchaseHubTab) => {
      _setHubTab(tab);
      if (onSelectSubTab) {
        const mapped =
          tab === 'new-purchase' ? 'new' : tab === 'debit-note' ? 'returns' : tab;
        onSelectSubTab(mapped);
      }
    },
    [onSelectSubTab]
  );

  // Sync internal sub-tab when parent passes or updates activeSubTab
  useEffect(() => {
    if (!activeSubTab) return;
    if (activeSubTab === 'new' || activeSubTab === 'new-purchase') {
      _setHubTab('new-purchase');
    } else if (activeSubTab === 'ledger') {
      _setHubTab('ledger');
    } else if (activeSubTab === 'vendors') {
      _setHubTab('vendors');
    } else if (activeSubTab === 'payments') {
      _setHubTab('payments');
    } else if (activeSubTab === 'returns' || activeSubTab === 'debit-note') {
      _setHubTab('debit-note');
    }
  }, [activeSubTab]);

  // Suppliers Directory State
  const [suppliersList, setSuppliersList] = useState<Supplier[]>([]);
  const [loadingSuppliers, setLoadingSuppliers] = useState(false);
  const [vendorSearchQuery, setVendorSearchQuery] = useState('');

  // Supplier Edit Modal State
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [suppName, setSuppName] = useState('');
  const [suppGstin, setSuppGstin] = useState('');
  const [suppPhone, setSuppPhone] = useState('');
  const [suppEmail, setSuppEmail] = useState('');
  const [suppAddress, setSuppAddress] = useState('');
  const [suppFssai, setSuppFssai] = useState('');
  const [suppBankName, setSuppBankName] = useState('');
  const [suppAccountNumber, setSuppAccountNumber] = useState('');
  const [suppIfscCode, setSuppIfscCode] = useState('');
  const [suppBankBranch, setSuppBankBranch] = useState('');
  const [suppUpiId, setSuppUpiId] = useState('');
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);

  // Vendor Payments State
  const [payments, setPayments] = useState<VendorPayment[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paySupplierId, setPaySupplierId] = useState('');
  const [payBillId, setPayBillId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payMode, setPayMode] = useState('Cash');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [isSavingPayment, setIsSavingPayment] = useState(false);
  const [paymentSearchQuery, setPaymentSearchQuery] = useState('');

  // Store Settlement Bank Accounts State
  const [storeBankAccounts, setStoreBankAccounts] = useState<StoreBankAccount[]>(
    userProfile?.bank_accounts || []
  );
  const [payFromAccountLabel, setPayFromAccountLabel] = useState('');

  // Due Bills Alert & CTS-2010 Cheque Printing State
  const [selectedDueBillIds, setSelectedDueBillIds] = useState<string[]>([]);
  const [dueVendorFilter, setDueVendorFilter] = useState('');
  const [chequePrinterOpen, setChequePrinterOpen] = useState(false);
  const [paymentsSubView, setPaymentsSubView] = useState<'all' | 'cheque-register'>('all');
  const [chequeSearchQuery, setChequeSearchQuery] = useState('');
  const [updatingChequeStatusId, setUpdatingChequeStatusId] = useState<string | null>(null);

  // Inward Bill Edit & Delete State
  const [editingBillId, setEditingBillId] = useState<string | null>(null);

  // Invoices Ledger Search Filter
  const [ledgerSearchQuery, setLedgerSearchQuery] = useState('');

  // Sale Return / Debit Note State
  const [debitNotes, setDebitNotes] = useState<PurchaseDebitNote[]>([]);
  const [loadingDebitNotes, setLoadingDebitNotes] = useState(false);
  const [selectedDebitNoteId, setSelectedDebitNoteId] = useState<string | null>(null);
  const [expandedDebitNoteIds, setExpandedDebitNoteIds] = useState<Record<string, boolean>>({});

  const [debitNoteModalOpen, setDebitNoteModalOpen] = useState(false);
  const [debitNoteSupplier, setDebitNoteSupplier] = useState('');
  const [debitNoteInvoiceNo, setDebitNoteInvoiceNo] = useState('');
  const [debitNoteReason, setDebitNoteReason] = useState('Damaged Goods / Expiry');
  const [debitNoteAmount, setDebitNoteAmount] = useState('');
  const [debitNoteRemarks, setDebitNoteRemarks] = useState('');
  const [debitNoteDeductStock, setDebitNoteDeductStock] = useState(true);
  const [debitNoteProductId, setDebitNoteProductId] = useState('');
  const [debitNoteQty, setDebitNoteQty] = useState('');
  const [debitNoteRate, setDebitNoteRate] = useState('');
  const [debitNoteGstRate, setDebitNoteGstRate] = useState(0);

  // Inward Bill Remarks & Auto-Debit Note State
  const [billRemarks, setBillRemarks] = useState('');
  const [isAutoRemarkEdited, setIsAutoRemarkEdited] = useState(false);

  const moveSelectedFile = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= selectedFiles.length) return;
    setSelectedFiles((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIndex, 0, moved);
      return copy;
    });
  };

  const cleanupPhoneQrChannel = useCallback(() => {
    if (phoneQrChannelRef.current) {
      rawSupabase.removeChannel(phoneQrChannelRef.current);
      phoneQrChannelRef.current = null;
    }
  }, []);

  // Keep Supabase Realtime channel subscribed for the entire lifetime of the Purchase Bills page
  useEffect(() => {
    if (!phoneQrSessionId) return;

    // Pre-populate scan URL
    const storeId = currentUser?.id || '';
    if (typeof window !== 'undefined') {
      setPhoneQrUrl(`${window.location.origin}/mobile-scan?session=${phoneQrSessionId}&store=${storeId}`);
    }

    const channel = rawSupabase.channel(`bill-scan-${phoneQrSessionId}`);
    channel
      .on('broadcast', { event: 'files-uploaded' }, async ({ payload }) => {
        if (!payload?.files || !Array.isArray(payload.files) || payload.files.length === 0) return;
        setIsReceivingFromPhone(true);

        const incomingFiles: SelectedFileInfo[] = [];
        for (const item of payload.files) {
          try {
            const res = await fetch(item.publicUrl);
            const blob = await res.blob();
            const uniqueId = crypto.randomUUID();
            const itemName = item.name || `bill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
            const rawFile = new File([blob], itemName, {
              type: item.type || blob.type || 'image/jpeg',
            });
            const isPdf =
              item.type === 'application/pdf' || itemName.toLowerCase().endsWith('.pdf');

            if (isPdf) {
              incomingFiles.push({
                file: rawFile,
                id: uniqueId,
                name: itemName,
                size: rawFile.size,
                type: 'pdf',
                r2PublicUrl: item.publicUrl,
                r2FileKey: item.fileKey,
              });
            } else {
              const converted = await convertToGroqJpeg(rawFile);
              const jpegName = itemName.replace(/\.(heic|heif|png|webp|jpeg|jpg)$/i, '') + '.jpg';
              const jpegFile = new File([converted.blob], jpegName, { type: 'image/jpeg' });
              incomingFiles.push({
                file: jpegFile,
                id: uniqueId,
                name: jpegName,
                size: converted.blob.size,
                type: 'image',
                previewUrl: converted.dataUrl,
                r2PublicUrl: item.publicUrl,
                r2FileKey: item.fileKey,
                groqDataUrl: converted.dataUrl,
                width: converted.width,
                height: converted.height,
                sizeKB: converted.sizeKB,
              });
            }
          } catch (fetchErr: any) {
            console.error('[PurchaseBills] Failed to fetch/convert file from phone upload URL:', fetchErr);
            setFeedback({
              type: 'error',
              message:
                fetchErr?.message ||
                'Failed to process photo received from phone. Please recapture clearly.',
            });
          }
        }

        if (incomingFiles.length > 0) {
          // Functional state update appending every incoming photo with unique id, NEVER deduplicating by fileName
          setSelectedFiles((prev) => [...prev, ...incomingFiles]);
          setReceivedPhoneCount((c) => c + incomingFiles.length);
          setInputMode('upload');
          setFeedback({
            type: 'success',
            message: `Received ${incomingFiles.length} photo${incomingFiles.length > 1 ? 's' : ''
              } from phone! Added to queue.`,
          });
        }

        setIsReceivingFromPhone(false);
      })
      .subscribe((status) => {
        console.log(`[PurchaseBills] Realtime channel bill-scan-${phoneQrSessionId} status:`, status);
      });

    phoneQrChannelRef.current = channel;

    return () => {
      cleanupPhoneQrChannel();
    };
  }, [phoneQrSessionId, currentUser?.id, cleanupPhoneQrChannel]);

  const handleClosePhoneQrModal = () => {
    setPhoneQrModalOpen(false);
    setIsReceivingFromPhone(false);
    setCopiedLink(false);
    // Do NOT unsubscribe here: keep Realtime channel active for the page lifetime so subsequent snaps appear!
  };

  const handleOpenPhoneQrModal = () => {
    const storeId = currentUser?.id || '';
    setPhoneQrUrl(`${window.location.origin}/mobile-scan?session=${phoneQrSessionId}&store=${storeId}`);
    setPhoneQrModalOpen(true);
    setCopiedLink(false);
  };

  // Fetch store products to dynamically discover any existing custom categories and match pcs_per_box
  const loadExistingStoreCatalogCategories = useCallback(async () => {
    if (!currentUser?.id) return;
    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('store_id', currentUser.id);

      if (!error && data) {
        setStoreCatalogProducts(data as Product[]);
        const catSet = new Set<string>(Object.keys(RETAIL_CATEGORIES));
        const subCatMap: Record<string, Set<string>> = {};

        Object.entries(RETAIL_CATEGORIES).forEach(([cat, subs]) => {
          subCatMap[cat] = new Set(subs);
        });

        data.forEach((p: any) => {
          if (p.category && p.category.trim()) {
            const cat = p.category.trim();
            catSet.add(cat);
            if (!subCatMap[cat]) {
              subCatMap[cat] = new Set<string>();
            }
            if (p.sub_category && p.sub_category.trim()) {
              subCatMap[cat].add(p.sub_category.trim());
            }
          }
        });

        setStoreCategories(Array.from(catSet));
        const finalMap: Record<string, string[]> = {};
        Object.entries(subCatMap).forEach(([cat, subSet]) => {
          finalMap[cat] = Array.from(subSet);
        });
        setStoreSubCategories(finalMap);
      }
    } catch (err: any) {
      console.warn('[PurchaseBills] loadExistingStoreCatalogCategories:', err.message);
    }
  }, [currentUser?.id]);

  // Fetch saved purchase bills from Supabase
  const fetchSavedBills = useCallback(async () => {
    if (!currentUser?.id) return;
    try {
      setLoadingSavedBills(true);
      const { data, error } = await supabase
        .from('purchase_bills')
        .select('*')
        .eq('store_id', currentUser.id)
        .order('created_at', { ascending: false });

      if (!error && data) {
        setSavedBills(data);
      }
    } catch (err: any) {
      console.warn('[PurchaseBills] fetchSavedBills note:', err.message);
    } finally {
      setLoadingSavedBills(false);
    }
  }, [currentUser?.id]);

  // Fetch suppliers directory from Supabase
  const fetchSuppliers = useCallback(async () => {
    if (!currentUser?.id) return;
    try {
      setLoadingSuppliers(true);
      let { data, error } = await supabase
        .from('suppliers')
        .select(
          'id, store_id, name, gstin, address, contact, phone, email, fssai, fssai_number, bank_name, account_number, ifsc_code, branch_name, upi_id, created_at'
        )
        .eq('store_id', currentUser.id)
        .order('name', { ascending: true });

      if (error) {
        const retry = await supabase
          .from('suppliers')
          .select('*')
          .eq('store_id', currentUser.id)
          .order('name', { ascending: true });
        data = retry.data;
        error = retry.error;
      }

      if (!error && data) {
        setSuppliersList(
          data.map((row: any) => ({
            ...row,
            fssai: row.fssai ?? row.fssai_number ?? null,
            fssai_number: row.fssai_number ?? row.fssai ?? null,
            branch_name: row.branch_name ?? row.bank_branch ?? null,
            bank_branch: row.bank_branch ?? row.branch_name ?? null,
          }))
        );
      }
    } catch (err: any) {
      console.warn('[PurchaseBills] fetchSuppliers note:', err.message);
    } finally {
      setLoadingSuppliers(false);
    }
  }, [currentUser?.id]);

  // Fetch vendor payments from Supabase (with localStorage offline fallback)
  const fetchPayments = useCallback(async () => {
    if (!currentUser?.id) return;
    try {
      setLoadingPayments(true);
      const { data, error } = await supabase
        .from('vendor_payments')
        .select('*')
        .eq('store_id', currentUser.id)
        .order('payment_date', { ascending: false });

      if (!error && data) {
        setPayments(data);
        try {
          localStorage.setItem(`nivopos_vendor_payments_${currentUser.id}`, JSON.stringify(data));
        } catch { }
      } else {
        const cached = localStorage.getItem(`nivopos_vendor_payments_${currentUser.id}`);
        if (cached) {
          setPayments(JSON.parse(cached));
        }
      }
    } catch (err: any) {
      console.warn('[PurchaseBills] fetchPayments note:', err.message);
      const cached = localStorage.getItem(`nivopos_vendor_payments_${currentUser.id}`);
      if (cached) {
        setPayments(JSON.parse(cached));
      }
    } finally {
      setLoadingPayments(false);
    }
  }, [currentUser?.id]);

  // Fetch store settlement bank accounts from store_profiles (or staff storeProfile)
  const fetchStoreBankAccounts = useCallback(async () => {
    if (!currentUser?.id) return;
    if (!isOwner) {
      if (userProfile?.bank_accounts && Array.isArray(userProfile.bank_accounts)) {
        setStoreBankAccounts(userProfile.bank_accounts);
      }
      return;
    }
    try {
      const { data } = await rawSupabase
        .from('store_profiles')
        .select('bank_accounts')
        .eq('id', currentUser.id)
        .maybeSingle();
      if (data?.bank_accounts && Array.isArray(data.bank_accounts)) {
        setStoreBankAccounts(data.bank_accounts);
      }
    } catch (e: any) {
      console.warn('[PurchaseBills] fetchStoreBankAccounts note:', e.message);
    }
  }, [currentUser?.id, isOwner, userProfile?.bank_accounts]);

  // Fetch purchase debit notes from Supabase (with localStorage offline fallback)
  const fetchDebitNotes = useCallback(async () => {
    if (!currentUser?.id) return;
    try {
      setLoadingDebitNotes(true);
      const { data, error } = await supabase
        .from('purchase_debit_notes')
        .select('*')
        .eq('store_id', currentUser.id)
        .order('created_at', { ascending: false });

      if (!error && data) {
        const normalized: PurchaseDebitNote[] = data.map((d: any) => ({
          ...d,
          date: d.note_date || d.date || (d.created_at ? d.created_at.slice(0, 10) : ''),
          amount: Number(d.total_amount ?? d.amount ?? 0),
          supplierName: d.supplier_name || d.supplierName || '',
          invoiceNumber: d.invoice_number || d.invoiceNumber || '',
          items_json: Array.isArray(d.items_json) ? d.items_json : [],
        }));
        setDebitNotes(normalized);
        try {
          localStorage.setItem(`nivopos_debit_notes_${currentUser.id}`, JSON.stringify(normalized));
        } catch (_) { }
        return;
      }
    } catch (err: any) {
      console.warn('[PurchaseBills] fetchDebitNotes note:', err.message);
    } finally {
      setLoadingDebitNotes(false);
    }

    try {
      const cached = localStorage.getItem(`nivopos_debit_notes_${currentUser.id}`);
      if (cached) {
        setDebitNotes(JSON.parse(cached));
      }
    } catch (_) { }
  }, [currentUser?.id]);

  // Sync storeBankAccounts if userProfile prop updates
  useEffect(() => {
    if (userProfile?.bank_accounts && Array.isArray(userProfile.bank_accounts)) {
      setStoreBankAccounts(userProfile.bank_accounts);
    }
  }, [userProfile]);

  // Add / Edit Supplier Handlers
  const openAddSupplierModal = () => {
    setEditingSupplier(null);
    setSuppName('');
    setSuppGstin('');
    setSuppPhone('');
    setSuppEmail('');
    setSuppAddress('');
    setSuppFssai('');
    setSuppBankName('');
    setSuppAccountNumber('');
    setSuppIfscCode('');
    setSuppBankBranch('');
    setSuppUpiId('');
    setSupplierModalOpen(true);
  };

  const openEditSupplierModal = (s: Supplier) => {
    setEditingSupplier(s);
    setSuppName(s.name || '');
    setSuppGstin(s.gstin || '');
    setSuppPhone(s.phone || s.contact || '');
    setSuppEmail(s.email || '');
    setSuppAddress(s.address || '');
    setSuppFssai(s.fssai || s.fssai_number || '');
    setSuppBankName(s.bank_name || '');
    setSuppAccountNumber(s.account_number || '');
    setSuppIfscCode(s.ifsc_code || '');
    setSuppBankBranch(s.branch_name || s.bank_branch || '');
    setSuppUpiId(s.upi_id || '');
    setSupplierModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.id) return;
    if (!suppName.trim()) {
      alert('Vendor name is required');
      return;
    }
    setIsSavingSupplier(true);
    try {
      const fssaiVal = suppFssai.trim() || null;
      const branchVal = suppBankBranch.trim() || null;
      const payload: any = {
        name: suppName.trim(),
        gstin: suppGstin.trim().toUpperCase() || null,
        phone: suppPhone.trim() || null,
        contact: suppPhone.trim() || null,
        email: suppEmail.trim() || null,
        address: suppAddress.trim() || null,
        fssai: fssaiVal,
        fssai_number: fssaiVal,
        bank_name: suppBankName.trim() || null,
        account_number: suppAccountNumber.trim() || null,
        ifsc_code: suppIfscCode.trim().toUpperCase() || null,
        branch_name: branchVal,
        upi_id: suppUpiId.trim() || null,
      };

      if (editingSupplier?.id) {
        let { data: updatedRow, error } = await supabase
          .from('suppliers')
          .update(payload)
          .eq('id', editingSupplier.id)
          .eq('store_id', currentUser.id)
          .select('*')
          .single();

        if (error) {
          const fallback = { ...payload };
          if (error.message?.includes('fssai_number')) delete fallback.fssai_number;
          if (error.message?.includes('branch_name')) delete fallback.branch_name;
          if (error.message?.includes('upi_id')) delete fallback.upi_id;
          const retry = await supabase
            .from('suppliers')
            .update(fallback)
            .eq('id', editingSupplier.id)
            .eq('store_id', currentUser.id)
            .select('*')
            .single();
          updatedRow = retry.data;
          error = retry.error;
        }

        if (error) {
          alert(`Failed to update vendor: ${error.message}`);
          setIsSavingSupplier(false);
          return;
        }

        const merged = { ...(updatedRow || {}), ...payload, id: editingSupplier.id, store_id: currentUser.id };
        setSuppliersList((prev) =>
          prev.map((s) => (s.id === editingSupplier.id ? { ...s, ...merged } : s))
        );
      } else {
        const insertPayload = { store_id: currentUser.id, ...payload };
        let { data: insertedRow, error } = await supabase
          .from('suppliers')
          .insert(insertPayload)
          .select('*')
          .single();

        if (error) {
          const fallback = { ...insertPayload };
          if (error.message?.includes('fssai_number')) delete fallback.fssai_number;
          if (error.message?.includes('branch_name')) delete fallback.branch_name;
          if (error.message?.includes('upi_id')) delete fallback.upi_id;
          const retry = await supabase
            .from('suppliers')
            .insert(fallback)
            .select('*')
            .single();
          insertedRow = retry.data;
          error = retry.error;
        }

        if (error) {
          alert(`Failed to add vendor: ${error.message}`);
          setIsSavingSupplier(false);
          return;
        }

        if (insertedRow) {
          setSuppliersList((prev) =>
            [...prev, { ...insertedRow, branch_name: insertedRow.branch_name ?? branchVal }].sort((a, b) =>
              (a.name || '').localeCompare(b.name || '')
            )
          );
        }
      }

      setSupplierModalOpen(false);
      setEditingSupplier(null);
    } catch (err: any) {
      alert(`Error saving vendor: ${err.message}`);
    } finally {
      setIsSavingSupplier(false);
    }
  };

  const handleDeleteSupplier = async (s: Supplier) => {
    if (!s.id || !currentUser?.id) return;
    if (!window.confirm(`Are you sure you want to delete vendor "${s.name}"?`)) {
      return;
    }
    try {
      const { error } = await supabase
        .from('suppliers')
        .delete()
        .eq('id', s.id)
        .eq('store_id', currentUser.id);

      if (error) {
        alert(`Failed to delete vendor: ${error.message}`);
        return;
      }

      setSuppliersList((prev) => prev.filter((item) => item.id !== s.id));
    } catch (err: any) {
      alert(`Error deleting vendor: ${err.message}`);
    }
  };

  // Payment Recording & Management Handlers
  const getStoreDefaultBankLabel = (accounts: StoreBankAccount[]) => {
    if (!accounts || accounts.length === 0) return '';
    const def = accounts.find((a) => a.is_default) || accounts[0];
    return `${def.bank_name} - ••••${def.account_number.slice(-4)}`;
  };

  const openNewPaymentModal = () => {
    const firstSupp = suppliersList[0];
    setPaySupplierId(firstSupp?.id || '');
    setPayBillId('');
    setPayAmount('');
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayMode('Cash');
    setPayFromAccountLabel(getStoreDefaultBankLabel(storeBankAccounts));
    setPayRef('');
    setPayNotes('');
    setPaymentModalOpen(true);
  };

  const openRecordPaymentModalForBill = (bill: PurchaseBillRecord) => {
    const matchingSupp = suppliersList.find(
      (s) =>
        (s.id && bill.supplier_id && s.id === bill.supplier_id) ||
        (s.name?.toLowerCase() === bill.supplier_name?.toLowerCase())
    );
    setPaySupplierId(matchingSupp?.id || bill.supplier_id || '');
    setPayBillId(bill.id || '');
    const grandTotal = Number(bill.grand_total || 0);
    const paid = Number(bill.paid_amount || 0);
    const remaining = Math.max(0, grandTotal - paid);
    setPayAmount(remaining > 0 ? remaining.toFixed(2) : '');
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayMode('Cash');
    setPayFromAccountLabel(getStoreDefaultBankLabel(storeBankAccounts));
    setPayRef('');
    setPayNotes('');
    setPaymentModalOpen(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.id) return;
    const numAmt = parseFloat(payAmount);
    if (isNaN(numAmt) || numAmt <= 0) {
      alert('Please enter a valid payment amount greater than ₹0');
      return;
    }
    const supp = suppliersList.find((s) => s.id === paySupplierId);
    const suppName = supp?.name || 'Vendor';

    const linkedBill = savedBills.find((b) => b.id === payBillId);
    const billNum = linkedBill
      ? linkedBill.bill_number || (linkedBill as any).invoice_number || null
      : null;

    setIsSavingPayment(true);
    try {
      const bankLabel = payMode !== 'Cash' ? (payFromAccountLabel.trim() || null) : null;
      const newPayment: VendorPayment = {
        id: crypto.randomUUID(),
        store_id: currentUser.id,
        supplier_id: paySupplierId,
        supplier_name: suppName,
        purchase_bill_id: payBillId || null,
        bill_number: billNum,
        amount: Math.round(numAmt * 100) / 100,
        payment_date: payDate || new Date().toISOString().slice(0, 10),
        payment_mode: payMode || 'Cash',
        bank_account_label: bankLabel,
        reference_number: payRef.trim() || null,
        notes: payNotes.trim() || null,
        created_at: new Date().toISOString(),
      };

      // 1. Insert payment in Supabase vendor_payments
      try {
        const { error: insErr } = await supabase.from('vendor_payments').insert(newPayment);
        if (insErr && insErr.message?.includes('bank_account_label')) {
          const fallback = { ...newPayment };
          delete fallback.bank_account_label;
          await supabase.from('vendor_payments').insert(fallback);
        }
      } catch (err: any) {
        console.warn('[PurchaseBills] vendor_payments insert note:', err.message);
      }

      // 2. If linked to a bill, update purchase_bills in Supabase
      if (linkedBill && linkedBill.id) {
        const curPaid = Number(linkedBill.paid_amount || 0);
        const newPaid = Math.round((curPaid + numAmt) * 100) / 100;
        const gTotal = Number(linkedBill.grand_total || 0);
        const newStatus = newPaid >= gTotal ? 'paid' : 'partial';

        try {
          await supabase
            .from('purchase_bills')
            .update({
              paid_amount: newPaid,
              paid_date: payDate,
              payment_status: newStatus,
            })
            .eq('id', linkedBill.id)
            .eq('store_id', currentUser.id);
        } catch (bErr: any) {
          console.warn('[PurchaseBills] update bill paid_amount note:', bErr.message);
        }

        setSavedBills((prev) =>
          prev.map((b) =>
            b.id === linkedBill.id
              ? { ...b, paid_amount: newPaid, paid_date: payDate, payment_status: newStatus }
              : b
          )
        );
      }

      setPayments((prev) => {
        const updated = [newPayment, ...prev];
        try {
          localStorage.setItem(`nivopos_vendor_payments_${currentUser.id}`, JSON.stringify(updated));
        } catch { }
        return updated;
      });

      setPaymentModalOpen(false);
      setFeedback({
        type: 'success',
        message: `Recorded payment of ₹${numAmt.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
        })} to ${suppName}!`,
      });
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      setFeedback({ type: 'error', message: `Error recording payment: ${err.message}` });
    } finally {
      setIsSavingPayment(false);
    }
  };

  const handleDeletePayment = async (payment: VendorPayment) => {
    if (!currentUser?.id) return;
    if (
      !window.confirm(
        `Are you sure you want to delete payment of ₹${payment.amount} to ${payment.supplier_name}? This action will reverse the paid amount on the linked bill.`
      )
    ) {
      return;
    }

    try {
      // 1. Delete from Supabase vendor_payments scoped strictly by store_id
      try {
        await supabase
          .from('vendor_payments')
          .delete()
          .eq('id', payment.id)
          .eq('store_id', currentUser.id);
      } catch (err: any) {
        console.warn('[PurchaseBills] vendor_payments delete note:', err.message);
      }

      // 2. If linked to purchase_bill, reverse paid_amount
      if (payment.purchase_bill_id) {
        const bill = savedBills.find((b) => b.id === payment.purchase_bill_id);
        if (bill) {
          const curPaid = Number(bill.paid_amount || 0);
          const newPaid = Math.max(0, Math.round((curPaid - Number(payment.amount)) * 100) / 100);
          const newStatus =
            newPaid <= 0 ? 'unpaid' : newPaid >= Number(bill.grand_total || 0) ? 'paid' : 'partial';

          try {
            await supabase
              .from('purchase_bills')
              .update({
                paid_amount: newPaid,
                payment_status: newStatus,
              })
              .eq('id', bill.id)
              .eq('store_id', currentUser.id);
          } catch (bErr: any) {
            console.warn('[PurchaseBills] update bill reversal note:', bErr.message);
          }

          setSavedBills((prev) =>
            prev.map((b) =>
              b.id === bill.id ? { ...b, paid_amount: newPaid, payment_status: newStatus } : b
            )
          );
        }
      }

      // 3. Update local state & localStorage
      setPayments((prev) => {
        const updated = prev.filter((p) => p.id !== payment.id);
        try {
          localStorage.setItem(`nivopos_vendor_payments_${currentUser.id}`, JSON.stringify(updated));
        } catch { }
        return updated;
      });

      setFeedback({
        type: 'success',
        message: `Deleted payment of ₹${payment.amount}. Bill balance restored.`,
      });
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      setFeedback({ type: 'error', message: `Failed to delete payment: ${err.message}` });
    }
  };

  // Update cheque status in Supabase scoped by store_id
  const handleUpdateChequeStatus = async (paymentId: string, newStatus: string) => {
    if (!currentUser?.id) return;
    try {
      setUpdatingChequeStatusId(paymentId);
      const { error } = await supabase
        .from('vendor_payments')
        .update({ cheque_status: newStatus })
        .eq('id', paymentId)
        .eq('store_id', currentUser.id);

      if (error) throw error;

      setPayments((prev) =>
        prev.map((p) => (p.id === paymentId ? { ...p, cheque_status: newStatus } : p))
      );
      try {
        const cached = localStorage.getItem(`nivopos_vendor_payments_${currentUser.id}`);
        if (cached) {
          const list: VendorPayment[] = JSON.parse(cached);
          const updated = list.map((p) =>
            p.id === paymentId ? { ...p, cheque_status: newStatus } : p
          );
          localStorage.setItem(`nivopos_vendor_payments_${currentUser.id}`, JSON.stringify(updated));
        }
      } catch { }
    } catch (err: any) {
      console.error('Failed to update cheque status:', err);
      alert(`Failed to update cheque status: ${err.message}`);
    } finally {
      setUpdatingChequeStatusId(null);
    }
  };

  // Format ISO timestamp into Indian Standard Time (IST) e.g., "29 Nov 2026, 09:57 PM"
  const formatISTDateTime = (isoString?: string | null): string => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return String(isoString);
      return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return String(isoString);
    }
  };

  // Due & Upcoming Bills calculation with urgency sorting (Overdue first)
  const dueAndUpcomingBills = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const unpaidList = savedBills.filter((b) => {
      const grandTotal = Number(b.grand_total || 0);
      const paid = Number(b.paid_amount || 0);
      const linkedDn = debitNotes.find(
        (dn) =>
          dn.purchase_bill_id === b.id ||
          (b.linked_debit_note_id && dn.id === b.linked_debit_note_id) ||
          (dn.invoiceNumber && dn.invoiceNumber === b.bill_number)
      );
      const dnAmt = Number(linkedDn?.total_amount ?? linkedDn?.amount ?? b.short_claim_amount ?? 0);
      return grandTotal - paid - dnAmt > 0.01;
    });

    const filtered = dueVendorFilter
      ? unpaidList.filter(
        (b) =>
          b.supplier_id === dueVendorFilter ||
          (b.supplier_name && b.supplier_name.toLowerCase() === dueVendorFilter.toLowerCase())
      )
      : unpaidList;

    return filtered
      .map((b) => {
        const linkedDn = debitNotes.find(
          (dn) =>
            dn.purchase_bill_id === b.id ||
            (b.linked_debit_note_id && dn.id === b.linked_debit_note_id) ||
            (dn.invoiceNumber && dn.invoiceNumber === b.bill_number)
        );
        const dnAmt = Number(linkedDn?.total_amount ?? linkedDn?.amount ?? b.short_claim_amount ?? 0);
        const remaining = Math.max(
          0,
          Math.round((Number(b.grand_total || 0) - Number(b.paid_amount || 0) - dnAmt) * 100) / 100
        );
        let statusTag: 'overdue' | 'today' | 'upcoming' | 'unpaid' = 'unpaid';
        let daysDiff = 0;

        const dateToCheck = b.due_date || b.bill_date;
        if (dateToCheck) {
          const target = new Date(dateToCheck);
          target.setHours(0, 0, 0, 0);
          const diffMs = target.getTime() - today.getTime();
          daysDiff = Math.round(diffMs / 86400000);

          if (daysDiff < 0) {
            statusTag = 'overdue';
          } else if (daysDiff === 0) {
            statusTag = 'today';
          } else if (daysDiff <= 7) {
            statusTag = 'upcoming';
          } else {
            statusTag = 'unpaid';
          }
        }

        return {
          bill: b,
          remaining,
          statusTag,
          daysDiff,
        };
      })
      .sort((a, b) => {
        const rank = { overdue: 0, today: 1, upcoming: 2, unpaid: 3 };
        if (rank[a.statusTag] !== rank[b.statusTag]) {
          return rank[a.statusTag] - rank[b.statusTag];
        }
        if (a.statusTag === 'overdue') {
          return a.daysDiff - b.daysDiff;
        }
        if (a.statusTag === 'upcoming') {
          return a.daysDiff - b.daysDiff;
        }
        return 0;
      });
  }, [savedBills, dueVendorFilter, debitNotes]);

  const totalSelectedDueBalance = useMemo(() => {
    return savedBills
      .filter((b) => b.id && selectedDueBillIds.includes(b.id))
      .reduce((acc, b) => {
        const linkedDn = debitNotes.find(
          (dn) =>
            dn.purchase_bill_id === b.id ||
            (b.linked_debit_note_id && dn.id === b.linked_debit_note_id) ||
            (dn.invoiceNumber && dn.invoiceNumber === b.bill_number)
        );
        const dnAmt = Number(linkedDn?.total_amount ?? linkedDn?.amount ?? b.short_claim_amount ?? 0);
        return acc + Math.max(0, Number(b.grand_total || 0) - Number(b.paid_amount || 0) - dnAmt);
      }, 0);
  }, [savedBills, selectedDueBillIds, debitNotes]);

  const selectedChequeBills = useMemo(() => {
    return savedBills.filter((b) => b.id && selectedDueBillIds.includes(b.id));
  }, [savedBills, selectedDueBillIds]);

  const selectedChequeVendor = useMemo(() => {
    if (selectedChequeBills.length === 0) return null;
    const suppId = selectedChequeBills[0].supplier_id;
    const suppName = selectedChequeBills[0].supplier_name;
    return suppliersList.find((s) => (suppId && s.id === suppId) || s.name === suppName) || null;
  }, [selectedChequeBills, suppliersList]);

  const chequePaymentsList = useMemo(() => {
    return payments.filter((p) => p.payment_mode === 'Cheque');
  }, [payments]);

  // Edit / Delete Purchase Bill Handlers
  const handleEditBill = async (bill: PurchaseBillRecord) => {
    if (!bill.id || !currentUser?.id) return;
    try {
      setEditingBillId(bill.id);
      setBillNumber(bill.bill_number || (bill as any).invoice_number || '');
      setBillDate(
        bill.bill_date ||
        (bill as any).invoice_date ||
        bill.created_at?.slice(0, 10) ||
        new Date().toISOString().slice(0, 10)
      );
      setDueDate(bill.due_date || '');
      setSupplierName(bill.supplier_name || (bill as any).seller_name || '');
      setSupplierGstin(bill.supplier_gstin || (bill as any).gstin || '');
      setSupplierAddress(bill.supplier_address || (bill as any).address || '');
      setSupplierContact(bill.supplier_contact || (bill as any).phone || '');
      setSupplierEmail(bill.supplier_email || '');
      setSupplierFssai(bill.supplier_fssai || '');

      // Load bank details if stored on supplier
      const supp = suppliersList.find(
        (s) =>
          (bill.supplier_id && s.id === bill.supplier_id) ||
          s.name?.toLowerCase() === bill.supplier_name?.toLowerCase()
      );
      if (supp) {
        setSupplierBankName(supp.bank_name || '');
        setSupplierAccountNumber(supp.account_number || '');
        setSupplierIfscCode(supp.ifsc_code || '');
        setSupplierBankBranch(supp.branch_name || supp.bank_branch || '');
        setSupplierUpiId(supp.upi_id || '');
      }

      // Load whole-bill discount and round off
      if (bill.cash_discount_amount && Number(bill.cash_discount_amount) > 0) {
        setCashDiscountAmount(String(bill.cash_discount_amount));
        setCashDiscountMode('₹');
      } else if (bill.cash_discount_percent && Number(bill.cash_discount_percent) > 0) {
        setCashDiscountPercent(String(bill.cash_discount_percent));
        setCashDiscountMode('%');
      } else {
        setCashDiscountAmount('');
        setCashDiscountPercent('');
      }
      if (bill.round_off !== undefined && bill.round_off !== null) {
        setRoundOff(String(bill.round_off));
      } else {
        setRoundOff('');
      }

      if (bill.remarks) {
        setBillRemarks(bill.remarks);
        setIsAutoRemarkEdited(true);
      } else {
        setBillRemarks('');
        setIsAutoRemarkEdited(false);
      }

      // Fetch items from purchase_bill_items scoped strictly by store_id
      const { data: dbItems, error: itemsErr } = await supabase
        .from('purchase_bill_items')
        .select('*')
        .eq('purchase_bill_id', bill.id)
        .eq('store_id', currentUser.id);

      if (!itemsErr && dbItems && dbItems.length > 0) {
        const mappedItems: PurchaseBillItem[] = dbItems.map((row: any) => {
          const qty = Number(row.quantity ?? row.qty) || 1;
          const freeQty = Number(row.free_qty) || 0;
          const rate = Number(row.purchase_rate ?? row.rate) || 0;
          const disc = Number(row.discount) || 0;
          const gst = Number(row.gst_rate) || 0;
          const gross = qty * rate;
          const discPct = gross > 0 ? (disc / gross) * 100 : 0;
          return {
            id: row.id,
            name: row.item_name || row.name || 'Item',
            item_name: row.item_name || row.name || 'Item',
            qty: qty,
            quantity: qty,
            free_qty: freeQty > 0 ? freeQty : '',
            unit: row.unit || 'pcs',
            purchase_price: rate,
            purchase_rate: rate,
            selling_price: row.mrp || null,
            mrp: row.mrp || null,
            gst_rate: gst,
            discount: disc,
            discount_percent: Math.round(discPct * 100) / 100,
            total_amount: row.total || Math.round(Math.max(0, gross - disc) * (1 + gst / 100) * 100) / 100,
            hsn_code: row.hsn_code || '',
            category: row.category || 'General',
            sub_category: row.sub_category || 'General',
          };
        });
        setItems(mappedItems);
      } else if (bill.items_json && Array.isArray(bill.items_json) && bill.items_json.length > 0) {
        setItems(bill.items_json);
      }

      setHubTab('new-purchase');
      if (onSelectSubTab) {
        onSelectSubTab('new');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      console.error('[PurchaseBills] Error loading bill for edit:', err);
      setFeedback({ type: 'error', message: `Failed to load bill for editing: ${err.message}` });
    }
  };

  const handleCancelEditBill = () => {
    setEditingBillId(null);
    setItems([]);
    setActiveExtractedQueueIds([]);
    setBillNumber('');
    setBillDate(new Date().toISOString().slice(0, 10));
    setDueDate('');
    setSupplierName('');
    setSupplierGstin('');
    setSupplierAddress('');
    setSupplierContact('');
    setSupplierEmail('');
    setSupplierFssai('');
    setSupplierBankName('');
    setSupplierAccountNumber('');
    setSupplierIfscCode('');
    setSupplierBankBranch('');
    setSupplierUpiId('');
    setCashDiscountPercent('');
    setCashDiscountAmount('');
    setRoundOff('');
    setBillRemarks('');
    setIsAutoRemarkEdited(false);
  };

  const handleDeleteBill = async (bill: PurchaseBillRecord) => {
    if (!bill.id || !currentUser?.id) return;
    const invNo = bill.bill_number || (bill as any).invoice_number || 'this bill';
    if (!window.confirm(`Are you sure you want to delete purchase bill "${invNo}"? This action cannot be undone.`)) {
      return;
    }
    try {
      // 1. Delete child items scoped strictly by store_id
      await supabase
        .from('purchase_bill_items')
        .delete()
        .eq('purchase_bill_id', bill.id)
        .eq('store_id', currentUser.id);

      // 2. Delete the purchase bill record scoped strictly by store_id
      const { error } = await supabase
        .from('purchase_bills')
        .delete()
        .eq('id', bill.id)
        .eq('store_id', currentUser.id);

      if (error) {
        setFeedback({ type: 'error', message: `Failed to delete bill: ${error.message}` });
        return;
      }

      setSavedBills((prev) => prev.filter((b) => b.id !== bill.id));
      if (editingBillId === bill.id) {
        handleCancelEditBill();
      }
      setFeedback({ type: 'success', message: `Purchase bill "${invNo}" deleted successfully.` });
    } catch (err: any) {
      setFeedback({ type: 'error', message: `Error deleting bill: ${err.message}` });
    }
  };

  const handleDeleteDebitNote = async (dn: PurchaseDebitNote) => {
    if (!dn.id || !currentUser?.id) return;
    const noteNum = dn.note_number || (dn as any).id?.slice(0, 8) || 'this debit note';
    if (!window.confirm(`Are you sure you want to delete debit note "${noteNum}"? If stock was deducted, it will be restored to inventory.`)) {
      return;
    }
    try {
      // 1. If stock was deducted, restore items back into products.stock_qty
      if (dn.deduct_stock && dn.items_json && dn.items_json.length > 0) {
        for (const it of dn.items_json) {
          const restoreUnits = Number(it.stock_units_deducted || it.qty || 0);
          if (restoreUnits > 0) {
            let matchedProd = storeCatalogProducts.find((p) => it.product_id && p.id === it.product_id);
            if (!matchedProd && it.barcode) {
              matchedProd = storeCatalogProducts.find((p) => p.barcode && p.barcode.trim() === it.barcode!.trim());
            }
            if (!matchedProd && it.name) {
              matchedProd = storeCatalogProducts.find((p) => p.name.trim().toLowerCase() === it.name.trim().toLowerCase());
            }

            if (matchedProd) {
              const newStock = (Number(matchedProd.stock_qty) || 0) + restoreUnits;
              await supabase
                .from('products')
                .update({ stock_qty: newStock })
                .eq('id', matchedProd.id)
                .eq('store_id', currentUser.id);

              setStoreCatalogProducts((prev) =>
                prev.map((p) => (p.id === matchedProd!.id ? { ...p, stock_qty: newStock } : p))
              );
            }
          }
        }
      }

      // 2. Delete debit note from Supabase strictly scoped by store_id
      const { error } = await supabase
        .from('purchase_debit_notes')
        .delete()
        .eq('id', dn.id)
        .eq('store_id', currentUser.id);

      if (error) {
        console.warn('[PurchaseBills] Supabase delete debit note error:', error.message);
      }

      // 3. If linked to a purchase bill, clear linked_debit_note_id in purchase_bills
      if (dn.purchase_bill_id) {
        await supabase
          .from('purchase_bills')
          .update({ linked_debit_note_id: null, short_claim_amount: 0 })
          .eq('id', dn.purchase_bill_id)
          .eq('store_id', currentUser.id);

        setSavedBills((prev) =>
          prev.map((b) =>
            b.id === dn.purchase_bill_id
              ? { ...b, linked_debit_note_id: null, short_claim_amount: 0 }
              : b
          )
        );
      }

      // 4. Update local state and cache
      const updatedNotes = debitNotes.filter((d) => d.id !== dn.id);
      setDebitNotes(updatedNotes);
      try {
        localStorage.setItem(`nivopos_debit_notes_${currentUser.id}`, JSON.stringify(updatedNotes));
      } catch (_) { }

      setFeedback({
        type: 'success',
        message: `Debit note "${noteNum}" deleted successfully (stock restored if deducted).`,
      });
    } catch (err: any) {
      console.error('[PurchaseBills] Error deleting debit note:', err);
      setFeedback({ type: 'error', message: `Error deleting debit note: ${err.message}` });
    }
  };

  const openIssueDebitNoteModal = (prefillSupplier?: string, prefillInv?: string) => {
    setDebitNoteSupplier(prefillSupplier || (suppliersList[0]?.name || ''));
    setDebitNoteInvoiceNo(prefillInv || '');
    setDebitNoteReason('Damaged Goods / Expiry');
    setDebitNoteAmount('');
    setDebitNoteRemarks('');
    setDebitNoteProductId('');
    setDebitNoteQty('1');
    setDebitNoteRate('');
    setDebitNoteGstRate(0);
    setDebitNoteDeductStock(true);
    setDebitNoteModalOpen(true);
  };

  useEffect(() => {
    fetchSavedBills();
    loadExistingStoreCatalogCategories();
    fetchSuppliers();
    fetchPayments();
    fetchStoreBankAccounts();
    fetchDebitNotes();
  }, [fetchSavedBills, loadExistingStoreCatalogCategories, fetchSuppliers, fetchPayments, fetchStoreBankAccounts, fetchDebitNotes]);

  // Handle File Selection (multiple PDFs or images including HEIC/HEIF)
  const handleFiles = async (filesList: FileList | null) => {
    if (!filesList || filesList.length === 0) return;
    setFeedback(null);

    const newFiles: SelectedFileInfo[] = [];
    for (const file of Array.from(filesList)) {
      const lowerName = file.name.toLowerCase();
      const lowerType = (file.type || '').toLowerCase();
      const isPdf = lowerType === 'application/pdf' || lowerName.endsWith('.pdf');
      const isImage =
        lowerType.startsWith('image/') ||
        lowerName.endsWith('.heic') ||
        lowerName.endsWith('.heif') ||
        lowerName.endsWith('.jpg') ||
        lowerName.endsWith('.jpeg') ||
        lowerName.endsWith('.png') ||
        lowerName.endsWith('.webp');

      if (!isPdf && !isImage) {
        setFeedback({
          type: 'error',
          message: `Skipped "${file.name}": Only PDF documents or images (JPEG, PNG, WebP, HEIC/HEIF) are supported.`,
        });
        continue;
      }

      if (isPdf) {
        newFiles.push({
          file,
          id: `${file.name}-${Date.now()}-${Math.random()}`,
          name: file.name,
          size: file.size,
          type: 'pdf',
        });
      } else {
        try {
          const converted = await convertToGroqJpeg(file);
          const baseName = file.name.replace(/\.[^/.]+$/, '') || `bill-${Date.now()}`;
          const jpegName = `${baseName}.jpg`;
          const jpegFile = new File([converted.blob], jpegName, { type: 'image/jpeg' });

          newFiles.push({
            file: jpegFile,
            id: `${jpegName}-${Date.now()}-${Math.random()}`,
            name: jpegName,
            size: converted.blob.size,
            type: 'image',
            previewUrl: converted.dataUrl,
            groqDataUrl: converted.dataUrl,
            width: converted.width,
            height: converted.height,
            sizeKB: converted.sizeKB,
          });
        } catch (convErr: any) {
          console.error('[PurchaseBills] Image conversion error:', convErr);
          setFeedback({
            type: 'error',
            message:
              convErr?.message ||
              `Failed to prepare "${file.name}" as Groq-ready JPEG. Please capture another photo.`,
          });
        }
      }
    }

    if (newFiles.length > 0) {
      setSelectedFiles((prev) => [...prev, ...newFiles]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    void handleFiles(e.target.files);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeSelectedFile = (id: string) => {
    setSelectedFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl && target.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      const updated = prev.filter((f) => f.id !== id);
      if (activeSeparateFileIndex >= updated.length) {
        setActiveSeparateFileIndex(Math.max(0, updated.length - 1));
      }
      return updated;
    });
    setActiveExtractedQueueIds((prev) => prev.filter((qId) => qId !== id));
  };

  const clearAllSelectedFiles = () => {
    selectedFiles.forEach((f) => {
      if (f.previewUrl && f.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(f.previewUrl);
      }
    });
    setSelectedFiles([]);
    setActiveExtractedQueueIds([]);
    setActiveSeparateFileIndex(0);
    setReceivedPhoneCount(0);
  };

  // Sample Wholesaler Bill Demo Loader
  const handleLoadSampleBill = () => {
    setSupplierName('Metro Wholesale & Distribution Pvt Ltd');
    setSupplierGstin('27AABCM9876Q1Z8');
    setSupplierAddress('Plot 14, APMC Market Yard, Navi Mumbai, MH 400705');
    setSupplierContact('+91 98200 12345');
    setSupplierEmail('billing@metrowholesale.in');
    setSupplierFssai('10014022002345');
    setBillNumber(`WH-INV-${Math.floor(100000 + Math.random() * 900000)}`);
    setBillDate(new Date().toISOString().slice(0, 10));
    setItems([
      {
        id: '1',
        name: 'Fortune Sunlite Refined Sunflower Oil 1L Pouch',
        item_name: 'Fortune Sunlite Refined Sunflower Oil 1L Pouch',
        hsn_code: '15121910',
        qty: 24,
        quantity: 24,
        free_qty: 2,
        unit: 'pack',
        purchase_rate: 118,
        purchase_price: 118,
        price_without_tax: 118,
        price_after_tax: 114.37,
        discount: 0,
        discount_percent: 0,
        selling_price: 135,
        mrp: 135,
        gst_rate: 5,
        total_amount: 2832,
        amount: 2832,
        barcode: '8906007280145',
        category: 'Edible Oils & Ghee',
        sub_category: 'Refined Sunflower Oil',
      },
      {
        id: '2',
        name: 'Aashirvaad Shudh Chakki Atta 10kg',
        item_name: 'Aashirvaad Shudh Chakki Atta 10kg',
        hsn_code: '11010000',
        qty: 15,
        quantity: 15,
        unit: 'pack',
        purchase_rate: 365,
        purchase_price: 365,
        price_without_tax: 365,
        price_after_tax: 365,
        discount: 0,
        discount_percent: 0,
        selling_price: 420,
        mrp: 420,
        gst_rate: 0,
        total_amount: 5475,
        amount: 5475,
        barcode: '8901030383921',
        category: 'Groceries & Staples',
        sub_category: 'Atta & Flours',
      },
      {
        id: '3',
        name: 'Tata Salt Vaccum Evaporated 1kg',
        item_name: 'Tata Salt Vaccum Evaporated 1kg',
        hsn_code: '25010010',
        qty: 50,
        quantity: 50,
        unit: 'pack',
        purchase_rate: 22,
        purchase_price: 22,
        price_without_tax: 22,
        price_after_tax: 22,
        discount: 0,
        discount_percent: 0,
        selling_price: 28,
        mrp: 28,
        gst_rate: 0,
        total_amount: 1100,
        amount: 1100,
        barcode: '8901058852331',
        category: 'Groceries & Staples',
        sub_category: 'Salt, Sugar & Jaggery',
      },
      {
        id: '4',
        name: 'Amul Pure Ghee 1L Tin',
        item_name: 'Amul Pure Ghee 1L Tin',
        hsn_code: '04059020',
        qty: 12,
        quantity: 12,
        unit: 'pack',
        purchase_rate: 540,
        purchase_price: 540,
        price_without_tax: 540,
        price_after_tax: 604.8,
        discount: 0,
        discount_percent: 0,
        selling_price: 610,
        mrp: 610,
        gst_rate: 12,
        total_amount: 6480,
        amount: 6480,
        barcode: '8901262010052',
        category: 'Dairy, Bakery & Eggs',
        sub_category: 'Paneer & Butter',
      },
      {
        id: '5',
        name: 'Surf Excel Quick Wash Detergent Powder 1kg',
        item_name: 'Surf Excel Quick Wash Detergent Powder 1kg',
        hsn_code: '34029090',
        qty: 20,
        quantity: 20,
        unit: 'pack',
        purchase_rate: 132,
        purchase_price: 132,
        price_without_tax: 132,
        price_after_tax: 155.76,
        discount: 0,
        discount_percent: 0,
        selling_price: 155,
        mrp: 155,
        gst_rate: 18,
        total_amount: 2640,
        amount: 2640,
        barcode: '8901030012487',
        category: 'Cleaning & Household',
        sub_category: 'Detergent Powder & Bars',
      },
      {
        id: '6',
        name: 'Cadbury Dairy Milk Chocolate 13.2g (Box of 24 Pcs)',
        item_name: 'Cadbury Dairy Milk Chocolate 13.2g (Box of 24 Pcs)',
        hsn_code: '18063200',
        qty: 5,
        quantity: 5,
        free_qty: 0,
        unit: 'box',
        pcs_per_box: 24,
        sell_in_pcs: true,
        piece_selling_price: 20,
        purchase_rate: 360,
        purchase_price: 360,
        price_without_tax: 360,
        price_after_tax: 424.8,
        discount: 0,
        discount_percent: 0,
        selling_price: 480,
        mrp: 480,
        gst_rate: 18,
        total_amount: 1800,
        amount: 1800,
        barcode: '8901233024567',
        category: 'Snacks & Confectionery',
        sub_category: 'Chocolates & Candies',
      },
    ]);
    setFeedback({
      type: 'info',
      message: 'Sample wholesale distributor bill loaded. Review line items and click "+ Add to Store Master & Update Stock".',
    });
  };

  // Perform AI OCR via Groq serverless handler (supports PDFs and images)
  const handleParseBill = async (overrideFileIndex?: number) => {
    if (inputMode === 'upload' && selectedFiles.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Please choose or drag a PDF bill or image file first.',
      });
      return;
    }

    if (inputMode === 'text' && !rawText.trim()) {
      setFeedback({
        type: 'error',
        message: 'Please paste bill text or challan item details.',
      });
      return;
    }

    setIsParsing(true);
    setFeedback(null);
    setParsingStatusText('Processing files...');

    try {
      let pageDataUrls: string[] = [];

      if (inputMode === 'upload') {
        const filesToProcess =
          overrideFileIndex !== undefined
            ? [selectedFiles[overrideFileIndex]]
            : clubAsSingleBill || selectedFiles.length <= 1
              ? selectedFiles
              : [selectedFiles[Math.min(activeSeparateFileIndex, selectedFiles.length - 1)]];

        // Store active extracted queue IDs
        const extractedIds = filesToProcess.map((f) => f.id).filter(Boolean);
        setActiveExtractedQueueIds(extractedIds);

        for (const fileInfo of filesToProcess) {
          if (fileInfo.type === 'pdf') {
            setParsingStatusText(`Rendering PDF "${fileInfo.name}" to high-res images...`);
            try {
              const pdfPages = await renderPdfToImageUrls(fileInfo.file, 4);
              pageDataUrls = [...pageDataUrls, ...pdfPages];
            } catch (pdfErr: any) {
              console.error('[PurchaseBills] PDF rendering error:', pdfErr);
              throw new Error(`Failed to render PDF "${fileInfo.name}": ${pdfErr.message}`);
            }
          } else {
            setParsingStatusText(`Preparing Groq-ready JPEG for "${fileInfo.name}"...`);
            let imgDataUrl = fileInfo.groqDataUrl;
            if (!imgDataUrl) {
              const converted = await convertToGroqJpeg(fileInfo.file);
              imgDataUrl = converted.dataUrl;
            }
            pageDataUrls.push(imgDataUrl);
          }
        }
      }

      setParsingStatusText('Analyzing invoice layout with Groq AI Vision OCR...');

      const buyerStoreGstin = String(userProfile?.gstin || '').trim();
      const buyerStoreName = String(userProfile?.store_name || userProfile?.business_name || '').trim();

      const payload =
        inputMode === 'upload'
          ? {
            images: pageDataUrls.slice(0, 4),
            store_gstin: buyerStoreGstin,
            store_name: buyerStoreName,
          }
          : {
            text: rawText,
            store_gstin: buyerStoreGstin,
            store_name: buyerStoreName,
          };

      const res = await fetch('/api/extract-bill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        throw new Error(
          errorData?.error || `API returned status ${res.status}. Check GROQ_API_KEY.`
        );
      }

      const result = await res.json();
      if (!result.success || !result.data) {
        throw new Error(result.error || 'Failed to extract items from purchase bill.');
      }

      const data: any = result.data;
      const seller = data.seller_name || data.supplier_name || '';
      let gstin = String(data.gstin || data.supplier_gstin || '').trim();

      // Check if extracted supplier GSTIN matches the buyer's store GSTIN
      let isBuyerGstinDetected = false;
      if (buyerStoreGstin && gstin && gstin.toLowerCase() === buyerStoreGstin.toLowerCase()) {
        gstin = '';
        isBuyerGstinDetected = true;
      }

      const address = data.address || data.supplier_address || '';
      const phone = data.phone || data.supplier_contact || '';
      const email = data.email || data.supplier_email || '';
      const fssai = data.fssai || data.supplier_fssai || '';
      const invNumber = data.invoice_number || data.bill_number || `PB-${Date.now().toString().slice(-6)}`;
      const invDate = data.invoice_date || data.bill_date || new Date().toISOString().slice(0, 10);

      setSupplierName(seller);
      setSupplierGstin(gstin);
      setSupplierAddress(address);
      setSupplierContact(phone);
      setSupplierEmail(email);
      setSupplierFssai(fssai);

      if (isBuyerGstinDetected) {
        setFeedback({
          type: 'warning',
          message: 'Buyer GSTIN detected and ignored — please verify Supplier GSTIN.',
        });
      }
      setSupplierBankName(data.bank_name || '');
      setSupplierAccountNumber(data.account_number || '');
      setSupplierIfscCode((data.ifsc_code || '').toUpperCase());
      setSupplierBankBranch(data.branch_name || data.bank_branch || '');
      setSupplierUpiId(data.upi_id || '');
      setBillNumber(invNumber);
      setBillDate(invDate);
      setDueDate(data.due_date ? String(data.due_date).trim() : '');

      if (data.cash_discount_amount && Number(data.cash_discount_amount) > 0) {
        setCashDiscountAmount(String(data.cash_discount_amount));
        setCashDiscountMode('₹');
      } else if (data.cash_discount_percent && Number(data.cash_discount_percent) > 0) {
        setCashDiscountPercent(String(data.cash_discount_percent));
        setCashDiscountMode('%');
      } else {
        setCashDiscountAmount('');
        setCashDiscountPercent('');
      }
      if (data.round_off !== undefined && data.round_off !== null && Number(data.round_off) !== 0) {
        setRoundOff(String(data.round_off));
      } else {
        setRoundOff('');
      }

      setItems(
        (data.items || []).map((it: any, idx: number) => {
          const billedQty = Number(it.billed_qty ?? it.quantity ?? it.qty) || 1;
          const qty = billedQty;
          const freeQty = Math.max(0, Number(it.free_qty) || 0);
          const grossValue = Number(it.gross_value ?? it.amount ?? it.total_amount) || 0;
          const taxableValue = Number(it.taxable_value) || 0;
          const rawRate =
            Number(
              it.base_unit_price ??
                it.unit_price ??
                it.purchase_rate ??
                it.price_without_tax ??
                it.purchase_price
            ) || 0;
          const buyRate =
            rawRate > 0
              ? Number(rawRate.toFixed(4))
              : billedQty > 0 && grossValue > 0
                ? Number((grossValue / billedQty).toFixed(4))
                : 0;
          const gstRate = Number(it.gst_rate) || 0;
          let discount = Math.abs(Number(it.scheme_discount ?? it.discount) || 0);
          if (
            grossValue > 0 &&
            taxableValue > 0 &&
            grossValue >= taxableValue &&
            Math.abs(grossValue - taxableValue - discount) <= 0.15
          ) {
            discount = Number((grossValue - taxableValue).toFixed(2));
          }
          const rawDiscPct = it.discount_percent !== undefined && it.discount_percent !== null && it.discount_percent !== ''
            ? Number(it.discount_percent)
            : null;
          const hasAmountDiscount = discount > 0;
          const discMode: 'amount' | 'percent' = hasAmountDiscount
            ? 'amount'
            : rawDiscPct !== null && rawDiscPct > 0
              ? 'percent'
              : 'amount';
          const effectiveDiscPct = !hasAmountDiscount && rawDiscPct !== null && rawDiscPct > 0 ? rawDiscPct : 0;

          const mrp =
            it.mrp !== null &&
              it.mrp !== undefined &&
              !isNaN(Number(it.mrp)) &&
              Number(it.mrp) > 0
              ? Math.round(Number(it.mrp) * 100) / 100
              : null;

          const sellPrice =
            mrp !== null && mrp > 0
              ? mrp
              : it.selling_price !== null &&
                it.selling_price !== undefined &&
                !isNaN(Number(it.selling_price)) &&
                Number(it.selling_price) > 0
                ? Math.round(Number(it.selling_price) * 100) / 100
                : null;

          const rawBillLineTotal =
            it.bill_line_total !== undefined &&
              it.bill_line_total !== null &&
              it.bill_line_total !== '' &&
              !isNaN(Number(it.bill_line_total))
              ? Math.round(Number(it.bill_line_total) * 100) / 100
              : null;

          const hsn = String(it.hsn_code || '').replace(/\D/g, '');
          const cat = String(it.category || '').trim();
          const subCat = String(it.sub_category || '').trim();
          const barcode = String(it.barcode || '').trim();
          const itemName = String(it.name || it.item_name || '').trim();
          const rawUnit = String(it.unit || 'pcs').toLowerCase().trim();

          // Auto-fill pcs_per_box from matching existing product in store catalog if > 1
          const existingProd = storeCatalogProducts.find(
            (p) =>
              (barcode && p.barcode && p.barcode.trim().toLowerCase() === barcode.toLowerCase()) ||
              (p.name && p.name.trim().toLowerCase() === itemName.toLowerCase())
          );

          let pcsPerBox = 1;
          if (existingProd?.pcs_per_box && Number(existingProd.pcs_per_box) > 1) {
            pcsPerBox = Number(existingProd.pcs_per_box);
          } else if (it.pcs_per_box !== undefined && it.pcs_per_box !== null && Number(it.pcs_per_box) > 0) {
            pcsPerBox = Math.max(1, Math.round(Number(it.pcs_per_box)));
          }

          const isNonPcs = rawUnit !== 'pcs';
          const sellInPcs = isNonPcs ? pcsPerBox > 1 : false;
          const defaultPerPieceSell = mrp && mrp > 0 && pcsPerBox > 1 ? Math.round((mrp / pcsPerBox) * 100) / 100 : '';

          const recalculated = recalculatePurchaseItem({
            ...it,
            id: `${Date.now()}-${idx}`,
            name: itemName,
            item_name: itemName,
            hsn_code: hsn,
            qty: qty,
            quantity: qty,
            free_qty: freeQty > 0 ? freeQty : '',
            unit: rawUnit || 'pcs',
            pcs_per_box: isNonPcs ? (pcsPerBox > 1 ? pcsPerBox : 1) : 1,
            sell_in_pcs: sellInPcs,
            piece_selling_price: defaultPerPieceSell,
            is_cut_short: Boolean(it.is_struck_through === true || it.is_cut_short === true),
            purchase_rate: buyRate,
            purchase_price: buyRate,
            price_without_tax: buyRate,
            disc_mode: discMode,
            discount: hasAmountDiscount ? discount : 0,
            discount_percent: effectiveDiscPct,
            selling_price: sellPrice,
            mrp: mrp,
            gst_rate: gstRate,
            barcode: barcode,
            category: cat,
            sub_category: subCat,
          });

          return {
            ...recalculated,
            bill_line_total:
              rawBillLineTotal !== null ? rawBillLineTotal : recalculated.total_amount,
          };
        })
      );

      setFeedback({
        type: 'success',
        message: `Extracted ${data.items.length} line items successfully with Groq AI! All fields are editable below.`,
      });
    } catch (err: any) {
      console.warn('[PurchaseBills] Groq API notice:', err.message);
      setFeedback({
        type: 'error',
        message: `${err.message} You can also click "Load Sample Wholesaler Bill" to test instantly or edit items manually.`,
      });
    } finally {
      setIsParsing(false);
      setParsingStatusText('');
    }
  };

  // Update Line Item Field with Automatic Mathematical Synchronization
  const updateItem = (id: string, field: keyof PurchaseBillItem, value: any) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const updated: PurchaseBillItem = { ...item };

        if (field === 'item_name' || field === 'name') {
          const newName = String(value);
          updated.item_name = newName;
          updated.name = newName;
          const matched = storeCatalogProducts.find(
            (p) => p.name && p.name.trim().toLowerCase() === newName.trim().toLowerCase()
          );
          if (matched) {
            if (matched.pcs_per_box && Number(matched.pcs_per_box) > 1) {
              updated.pcs_per_box = Number(matched.pcs_per_box);
              updated.sell_in_pcs = true;
            }
            if (!updated.hsn_code && matched.hsn_code) {
              updated.hsn_code = matched.hsn_code;
            }
          }
        } else if (field === 'hsn_code') {
          updated.hsn_code = String(value);
        } else if (field === 'barcode') {
          const newBarcode = String(value);
          updated.barcode = newBarcode;
          const matched = storeCatalogProducts.find(
            (p) => p.barcode && p.barcode.trim().toLowerCase() === newBarcode.trim().toLowerCase()
          );
          if (matched) {
            if (matched.pcs_per_box && Number(matched.pcs_per_box) > 1) {
              updated.pcs_per_box = Number(matched.pcs_per_box);
              updated.sell_in_pcs = true;
            }
            if (!updated.hsn_code && matched.hsn_code) {
              updated.hsn_code = matched.hsn_code;
            }
          }
        } else if (field === 'category') {
          const newCat = String(value);
          updated.category = newCat;
          const availableSubs = newCat ? storeSubCategories[newCat] || [] : [];
          if (updated.sub_category && !availableSubs.includes(updated.sub_category)) {
            updated.sub_category = '';
          }
        } else if (field === 'sub_category') {
          updated.sub_category = String(value);
        } else if (field === 'unit') {
          const newUnit = String(value).toLowerCase().trim();
          updated.unit = newUnit;
          if (newUnit === 'pcs') {
            updated.sell_in_pcs = false;
          } else {
            const pcs = parseInt(String(updated.pcs_per_box || 1), 10) || 1;
            if (pcs > 1) {
              updated.sell_in_pcs = true;
            }
          }
        } else if (field === 'pcs_per_box') {
          const raw = sanitizeDecimalInput(String(value)).replace(/\..*$/, '');
          updated.pcs_per_box = raw;
          const pcsNum = parseInt(raw, 10) || 1;
          if (pcsNum > 1 && (updated.sell_in_pcs === undefined || updated.sell_in_pcs === false)) {
            updated.sell_in_pcs = true;
          } else if (pcsNum <= 1 && raw !== '') {
            updated.sell_in_pcs = false;
          }
        } else if (field === 'sell_in_pcs') {
          updated.sell_in_pcs = Boolean(value);
        } else if (field === 'piece_selling_price') {
          const raw = sanitizeDecimalInput(String(value));
          updated.piece_selling_price = raw;
        } else if (field === 'gst_rate') {
          const gst = Number(value) || 0;
          updated.gst_rate = gst;
          const calcs = computeItemPrices(
            updated.quantity ?? updated.qty,
            updated.free_qty,
            updated.purchase_rate ?? updated.price_without_tax ?? updated.purchase_price,
            updated.discount,
            updated.discount_percent,
            gst,
            updated.mrp,
            updated.disc_mode
          );
          updated.price_after_tax = calcs.buyInclTaxPerUnit > 0 ? calcs.buyInclTaxPerUnit : '';
        } else if (field === 'discount') {
          const raw = sanitizeDecimalInput(String(value));
          updated.disc_mode = 'amount';
          updated.discount = raw;
          const calcs = computeItemPrices(
            updated.quantity ?? updated.qty,
            updated.free_qty,
            updated.purchase_rate ?? updated.price_without_tax ?? updated.purchase_price,
            raw,
            null,
            updated.gst_rate,
            updated.mrp,
            'amount'
          );
          if (raw === '') {
            updated.discount_percent = '';
            updated.amount = calcs.grossLineExcl > 0 ? calcs.grossLineExcl : '';
            updated.total_amount = updated.amount;
          } else {
            updated.discount_percent = calcs.discPct > 0 ? String(calcs.discPct) : (parseFloat(raw) === 0 ? '0' : '');
            updated.amount = calcs.totalExclTax > 0 ? calcs.totalExclTax : '';
            updated.total_amount = updated.amount;
          }
          updated.price_after_tax = calcs.buyInclTaxPerUnit > 0 ? calcs.buyInclTaxPerUnit : '';
        } else if (field === 'discount_percent') {
          const raw = sanitizeDecimalInput(String(value));
          updated.disc_mode = 'percent';
          updated.discount_percent = raw;
          const calcs = computeItemPrices(
            updated.quantity ?? updated.qty,
            updated.free_qty,
            updated.purchase_rate ?? updated.price_without_tax ?? updated.purchase_price,
            null,
            raw,
            updated.gst_rate,
            updated.mrp,
            'percent'
          );
          if (raw === '') {
            updated.discount = '';
            updated.amount = calcs.grossLineExcl > 0 ? calcs.grossLineExcl : '';
            updated.total_amount = updated.amount;
          } else {
            updated.discount = calcs.discAmt > 0 ? String(calcs.discAmt) : (parseFloat(raw) === 0 ? '0' : '');
            updated.amount = calcs.totalExclTax > 0 ? calcs.totalExclTax : '';
            updated.total_amount = updated.amount;
          }
          updated.price_after_tax = calcs.buyInclTaxPerUnit > 0 ? calcs.buyInclTaxPerUnit : '';
        } else if (field === 'quantity' || field === 'qty') {
          const raw = sanitizeDecimalInput(String(value));
          updated.quantity = raw;
          updated.qty = raw;
          if (raw === '') {
            updated.amount = '';
            updated.total_amount = '';
            updated.price_after_tax = '';
          } else {
            const calcs = computeItemPrices(
              raw,
              updated.free_qty,
              updated.purchase_rate ?? updated.price_without_tax ?? updated.purchase_price,
              updated.discount,
              updated.discount_percent,
              updated.gst_rate,
              updated.mrp,
              updated.disc_mode
            );
            if (updated.disc_mode === 'percent' || (updated.disc_mode !== 'amount' && String(updated.discount_percent ?? '').trim() !== '' && (parseFloat(String(updated.discount_percent)) || 0) > 0)) {
              updated.discount = calcs.discAmt > 0 ? String(calcs.discAmt) : (calcs.discPct === 0 ? '0' : '');
            } else if (String(updated.discount ?? '').trim() !== '') {
              updated.discount_percent = calcs.discPct > 0 ? String(calcs.discPct) : (calcs.discAmt === 0 ? '0' : '');
            }
            updated.amount = calcs.totalExclTax > 0 ? calcs.totalExclTax : '';
            updated.total_amount = updated.amount;
            updated.price_after_tax = calcs.buyInclTaxPerUnit > 0 ? calcs.buyInclTaxPerUnit : '';
          }
        } else if (field === 'free_qty') {
          const raw = sanitizeDecimalInput(String(value));
          updated.free_qty = raw;
          const calcs = computeItemPrices(
            updated.quantity ?? updated.qty,
            raw,
            updated.purchase_rate ?? updated.price_without_tax ?? updated.purchase_price,
            updated.discount,
            updated.discount_percent,
            updated.gst_rate,
            updated.mrp,
            updated.disc_mode
          );
          updated.price_after_tax = calcs.buyInclTaxPerUnit > 0 ? calcs.buyInclTaxPerUnit : '';
        } else if (field === 'price_without_tax' || field === 'purchase_price' || field === 'purchase_rate') {
          const raw = sanitizeDecimalInput(String(value));
          updated.price_without_tax = raw;
          updated.purchase_price = raw;
          updated.purchase_rate = raw;
          if (raw === '') {
            updated.price_after_tax = '';
            updated.amount = '';
            updated.total_amount = '';
          } else {
            const calcs = computeItemPrices(
              updated.quantity ?? updated.qty,
              updated.free_qty,
              raw,
              updated.discount,
              updated.discount_percent,
              updated.gst_rate,
              updated.mrp,
              updated.disc_mode
            );
            if (updated.disc_mode === 'percent' || (updated.disc_mode !== 'amount' && String(updated.discount_percent ?? '').trim() !== '' && (parseFloat(String(updated.discount_percent)) || 0) > 0)) {
              updated.discount = calcs.discAmt > 0 ? String(calcs.discAmt) : (calcs.discPct === 0 ? '0' : '');
            } else if (String(updated.discount ?? '').trim() !== '') {
              updated.discount_percent = calcs.discPct > 0 ? String(calcs.discPct) : (calcs.discAmt === 0 ? '0' : '');
            }
            updated.amount = calcs.totalExclTax > 0 ? calcs.totalExclTax : '';
            updated.total_amount = updated.amount;
            updated.price_after_tax = calcs.buyInclTaxPerUnit > 0 ? calcs.buyInclTaxPerUnit : '';
          }
        } else if (field === 'price_after_tax') {
          const raw = sanitizeDecimalInput(String(value));
          updated.price_after_tax = raw;
          if (raw === '') {
            updated.price_without_tax = '';
            updated.purchase_price = '';
            updated.purchase_rate = '';
            updated.amount = '';
            updated.total_amount = '';
          } else {
            const buyRate = reverseCalculateBuyExclTax(
              raw,
              updated.quantity ?? updated.qty,
              updated.free_qty,
              updated.discount_percent,
              updated.gst_rate
            );
            updated.price_without_tax = buyRate > 0 ? buyRate : '';
            updated.purchase_price = buyRate > 0 ? buyRate : '';
            updated.purchase_rate = buyRate > 0 ? buyRate : '';
            const calcs = computeItemPrices(
              updated.quantity ?? updated.qty,
              updated.free_qty,
              buyRate,
              updated.discount,
              updated.discount_percent,
              updated.gst_rate,
              updated.mrp
            );
            if (String(updated.discount_percent ?? '').trim() !== '') {
              updated.discount = calcs.discAmt > 0 ? String(calcs.discAmt) : (calcs.discPct === 0 ? '0' : '');
            } else if (String(updated.discount ?? '').trim() !== '') {
              updated.discount_percent = calcs.discPct > 0 ? String(calcs.discPct) : (calcs.discAmt === 0 ? '0' : '');
            }
            updated.amount = calcs.totalExclTax > 0 ? calcs.totalExclTax : '';
            updated.total_amount = updated.amount;
          }
        } else if (field === 'mrp' || field === 'selling_price') {
          const raw = sanitizeDecimalInput(String(value));
          updated.mrp = raw;
          updated.selling_price = raw;
        } else if (field === 'amount' || field === 'total_amount') {
          const raw = sanitizeDecimalInput(String(value));
          updated.amount = raw;
          updated.total_amount = raw;
          const qtyStr = String(updated.quantity ?? updated.qty ?? '');
          if (raw !== '' && qtyStr !== '') {
            const amt = parseFloat(raw) || 0;
            const q = parseFloat(qtyStr) || 0;
            if (q > 0) {
              const buyRate = Math.round((amt / q) * 100) / 100;
              updated.price_without_tax = buyRate;
              updated.purchase_price = buyRate;
              updated.purchase_rate = buyRate;
              updated.discount = '0';
              updated.discount_percent = '0';
              const calcs = computeItemPrices(
                q,
                updated.free_qty,
                buyRate,
                0,
                0,
                updated.gst_rate,
                updated.mrp
              );
              updated.price_after_tax = calcs.buyInclTaxPerUnit > 0 ? calcs.buyInclTaxPerUnit : '';
            }
          }
        } else {
          (updated as any)[field] = value;
        }

        return updated;
      })
    );
  };

  // Add Empty Line Item Manually
  const handleAddManualItem = () => {
    const newItem: PurchaseBillItem = {
      id: Date.now().toString(),
      name: '',
      item_name: '',
      hsn_code: '',
      qty: 1,
      quantity: 1,
      free_qty: '',
      unit: 'pcs',
      purchase_rate: 0,
      purchase_price: 0,
      price_without_tax: 0,
      price_after_tax: 0,
      discount: 0,
      discount_percent: 0,
      selling_price: null,
      mrp: null,
      gst_rate: 5,
      total_amount: 0,
      amount: 0,
      barcode: '',
      category: '',
      sub_category: '',
      pcs_per_box: 1,
      sell_in_pcs: false,
      piece_selling_price: '',
    };
    setItems((prev) => [...prev, newItem]);
  };

  // Delete Line Item
  const handleDeleteItem = (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  /**
   * Build a PurchaseBillItem linked with a catalog Product (`item_id`, `name`, `hsn`, `gst_rate`, `mrp`).
   * When `existingRow` is passed (row-level scan), preserves bill-specific invoice qty/rate if already extracted.
   */
  const mapProductToBillItem = useCallback(
    (product: Product, existingRow?: PurchaseBillItem, scannedBarcode?: string): PurchaseBillItem => {
      const resolvedBarcode = (product.barcode || scannedBarcode || existingRow?.barcode || '').trim();
      const resolvedGst =
        product.gst_rate !== undefined && product.gst_rate !== null
          ? Number(product.gst_rate)
          : Number(existingRow?.gst_rate ?? 5) || 0;
      const resolvedMrp =
        product.mrp !== undefined && product.mrp !== null && Number(product.mrp) > 0
          ? Number(product.mrp)
          : existingRow?.mrp ?? null;
      const resolvedHsn = (product.hsn_code || existingRow?.hsn_code || '').trim();
      const resolvedPcsPerBox = Number(product.pcs_per_box || existingRow?.pcs_per_box || 1) || 1;
      const resolvedUnit = (existingRow ? existingRow.unit : product.unit) || product.unit || 'pcs';
      const existingRate = parseFloat(
        String(existingRow?.price_without_tax ?? existingRow?.purchase_price ?? existingRow?.purchase_rate ?? 0)
      ) || 0;
      const resolvedRate = existingRate > 0 ? existingRate : Number(product.purchase_price || 0) || 0;
      const resolvedQty = existingRow
        ? Math.max(1, parseFloat(String(existingRow.quantity ?? existingRow.qty ?? 1)) || 1)
        : 1;
      const resolvedFreeQty = parseFloat(String(existingRow?.free_qty ?? 0)) || 0;
      const resolvedDisc = parseFloat(String(existingRow?.discount ?? 0)) || 0;
      const resolvedDiscPct = parseFloat(String(existingRow?.discount_percent ?? 0)) || 0;

      const calcs = computeItemPrices(
        resolvedQty,
        resolvedFreeQty,
        resolvedRate,
        resolvedDisc,
        resolvedDiscPct,
        resolvedGst,
        resolvedMrp
      );

      return {
        ...(existingRow || {}),
        id: existingRow?.id || `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        item_id: product.id,
        product_id: product.id,
        name: product.name,
        item_name: product.name,
        barcode: resolvedBarcode,
        hsn_code: resolvedHsn,
        gst_rate: resolvedGst,
        mrp: resolvedMrp,
        selling_price:
          product.selling_price && Number(product.selling_price) > 0
            ? Number(product.selling_price)
            : existingRow?.selling_price ?? resolvedMrp,
        category: product.category || existingRow?.category || '',
        sub_category: product.sub_category || existingRow?.sub_category || '',
        unit: resolvedUnit,
        pcs_per_box: resolvedPcsPerBox,
        sell_in_pcs:
          resolvedUnit.toLowerCase().trim() !== 'pcs' && resolvedPcsPerBox > 1
            ? true
            : existingRow?.sell_in_pcs ?? false,
        qty: resolvedQty,
        quantity: resolvedQty,
        free_qty: existingRow?.free_qty ?? '',
        purchase_rate: resolvedRate,
        purchase_price: resolvedRate,
        price_without_tax: resolvedRate,
        price_after_tax: calcs.buyInclTaxPerUnit,
        discount: resolvedDisc,
        discount_percent: resolvedDiscPct,
        total_amount: calcs.totalInclTax,
        amount: calcs.totalInclTax,
      };
    },
    []
  );

  const openBarcodeScanner = useCallback((rowId: string | null) => {
    setScanTargetRowId(rowId);
    setBarcodeScannerOpen(true);
  }, []);

  const openQuickCreateForBarcode = useCallback(
    (scannedBarcode: string, rowId: string | null) => {
      const targetRow = rowId ? items.find((i) => i.id === rowId) : undefined;
      const existingRate = parseFloat(
        String(targetRow?.price_without_tax ?? targetRow?.purchase_price ?? targetRow?.purchase_rate ?? 0)
      ) || 0;
      const existingMrp = parseFloat(String(targetRow?.mrp ?? 0)) || 0;
      const existingSell = parseFloat(String(targetRow?.selling_price ?? 0)) || 0;

      setQuickCreateTargetRowId(rowId);
      setQcBarcode(scannedBarcode);
      setQcName((targetRow?.item_name || targetRow?.name || '').trim());
      setQcHsn((targetRow?.hsn_code || '').trim());
      setQcCategory(targetRow?.category || '');
      setQcSubCategory(targetRow?.sub_category || '');
      setQcUnit(targetRow?.unit || 'pcs');
      setQcMrp(existingMrp > 0 ? String(existingMrp) : '');
      setQcSellingPrice(existingSell > 0 ? String(existingSell) : existingMrp > 0 ? String(existingMrp) : '');
      setQcPurchasePrice(existingRate > 0 ? String(existingRate) : '');
      setQcGstRate(
        targetRow?.gst_rate !== undefined && targetRow?.gst_rate !== ''
          ? Number(targetRow.gst_rate) || 0
          : 5
      );
      setQuickCreateError(null);
      setQuickCreateOpen(true);
    },
    [items]
  );

  /**
   * Look up scanned barcode in `products` (scoped by store_id / effectiveStoreId) checking both
   * `barcode` and `carton_barcode`, and either map blank catalog metadata onto the target row
   * (preserving bill qty, buy_excl_tax, and disc_amount) or add/increment or open Quick Create Item.
   */
  const handleBarcodeDetected = useCallback(
    async (rawCode: string) => {
      const scannedCode = rawCode.trim();
      if (!scannedCode || !currentUser?.id) return;

      const targetRowId = scanTargetRowId;

      // Immediately populate target row's barcode field before async catalog lookup
      if (targetRowId) {
        setItems((prev) =>
          prev.map((row) => (row.id === targetRowId ? { ...row, barcode: scannedCode } : row))
        );
      }

      let matchedProduct: Product | null = null;

      try {
        // Check barcode or carton_barcode in products (fallback cleanly to barcode-only if carton_barcode column doesn't exist)
        let { data: matchedRows, error: lookupErr } = await supabase
          .from('products')
          .select('*')
          .eq('store_id', currentUser.id)
          .or(`barcode.eq.${scannedCode},carton_barcode.eq.${scannedCode}`)
          .limit(1);

        if (lookupErr && String(lookupErr.message || '').includes('carton_barcode')) {
          const retry = await supabase
            .from('products')
            .select('*')
            .eq('store_id', currentUser.id)
            .eq('barcode', scannedCode)
            .limit(1);
          matchedRows = retry.data;
          lookupErr = retry.error;
        }

        if (!lookupErr && matchedRows && matchedRows.length > 0) {
          matchedProduct = matchedRows[0] as Product;
        } else {
          // Case-insensitive / trimmed fallback from cached catalog
          const lower = scannedCode.toLowerCase();
          const fromCache = storeCatalogProducts.find(
            (p) =>
              (p.barcode && p.barcode.trim().toLowerCase() === lower) ||
              (p.carton_barcode && String(p.carton_barcode).trim().toLowerCase() === lower)
          );
          if (fromCache) {
            matchedProduct = fromCache;
          }
        }
      } catch (err) {
        console.warn('[PurchaseBills] Barcode lookup failed:', err);
      }

      if (!matchedProduct) {
        triggerScanToast('info', `Barcode ${scannedCode} populated — create item to save in catalog`);
        openQuickCreateForBarcode(scannedCode, targetRowId);
        return;
      }

      // Ensure local catalog includes latest fetched row
      setStoreCatalogProducts((prev) =>
        prev.some((p) => p.id === matchedProduct!.id) ? prev : [...prev, matchedProduct!]
      );

      if (targetRowId) {
        // Row-level scan: populate barcode immediately and auto-fill ONLY blank category, sub_category, hsn, mrp
        // without overwriting the scanned bill's qty, buy_excl_tax, or disc_amount.
        setItems((prev) =>
          prev.map((row) => {
            if (row.id !== targetRowId) return row;

            const cleanMatchedHsn = String(matchedProduct!.hsn_code || '').replace(/\D/g, '');
            const existingName = (row.item_name || row.name || '').trim();
            const existingHsn = String(row.hsn_code || '').trim();
            const existingCat = String(row.category || '').trim();
            const existingSubCat = String(row.sub_category || '').trim();
            const existingMrp =
              row.mrp !== null && row.mrp !== undefined && row.mrp !== '' && Number(row.mrp) > 0
                ? Number(row.mrp)
                : null;
            const resolvedMrp =
              existingMrp !== null
                ? existingMrp
                : matchedProduct!.mrp && Number(matchedProduct!.mrp) > 0
                  ? Number(matchedProduct!.mrp)
                  : null;

            const updatedRow: PurchaseBillItem = {
              ...row,
              item_id: matchedProduct!.id,
              product_id: matchedProduct!.id,
              barcode: scannedCode,
              name: existingName || matchedProduct!.name,
              item_name: existingName || matchedProduct!.name,
              hsn_code: existingHsn || cleanMatchedHsn,
              category: existingCat || matchedProduct!.category || '',
              sub_category: existingSubCat || matchedProduct!.sub_category || '',
              mrp: resolvedMrp,
              selling_price:
                row.selling_price && Number(row.selling_price) > 0
                  ? row.selling_price
                  : resolvedMrp ?? matchedProduct!.selling_price ?? null,
              pcs_per_box:
                Number(row.pcs_per_box || 1) > 1
                  ? row.pcs_per_box
                  : Number(matchedProduct!.pcs_per_box || 1),
            };

            return recalculatePurchaseItem(updatedRow);
          })
        );
        triggerScanToast(
          'success',
          `Matched "${matchedProduct.name}" (${scannedCode}) — blank details auto-filled`
        );
        return;
      }

      // Toolbar "Scan Item": increment existing row quantity if already present, else append new row
      const existingIdx = items.findIndex(
        (row) =>
          (row.item_id && row.item_id === matchedProduct!.id) ||
          (row.product_id && row.product_id === matchedProduct!.id) ||
          (row.barcode &&
            row.barcode.trim().toLowerCase() === scannedCode.toLowerCase())
      );

      if (existingIdx >= 0) {
        const currentQty = parseFloat(String(items[existingIdx].quantity ?? items[existingIdx].qty ?? 0)) || 0;
        const nextQty = currentQty + 1;

        setItems((prev) =>
          prev.map((row, i) => {
            if (i !== existingIdx) return row;
            const prevQty = parseFloat(String(row.quantity ?? row.qty ?? 0)) || 0;
            const updatedQty = prevQty + 1;
            return recalculatePurchaseItem({
              ...row,
              item_id: matchedProduct!.id,
              product_id: matchedProduct!.id,
              barcode: row.barcode || scannedCode,
              qty: updatedQty,
              quantity: updatedQty,
            });
          })
        );
        triggerScanToast('success', `+1 "${matchedProduct.name}" (Qty: ${nextQty})`);
      } else {
        const newRow = mapProductToBillItem(matchedProduct, undefined, scannedCode);
        setItems((prev) => [...prev, newRow]);
        triggerScanToast('success', `Matched & added "${matchedProduct.name}" (${scannedCode})`);
      }
    },
    [
      currentUser?.id,
      items,
      scanTargetRowId,
      storeCatalogProducts,
      mapProductToBillItem,
      openQuickCreateForBarcode,
      triggerScanToast,
    ]
  );

  const handleSaveQuickCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.id) return;

    const cleanName = qcName.trim();
    if (!cleanName) {
      setQuickCreateError('Product name is required.');
      return;
    }

    const mrpVal = parseFloat(qcMrp) || 0;
    const sellVal = parseFloat(qcSellingPrice) || mrpVal;
    const buyVal = parseFloat(qcPurchasePrice) || 0;
    const cleanBarcode = qcBarcode.trim() || null;
    const cleanHsn = qcHsn.trim() || null;
    const cleanCat = qcCategory.trim() || 'Other Items';
    const cleanSubCat = qcSubCategory.trim() || null;

    setIsSavingQuickCreate(true);
    setQuickCreateError(null);

    try {
      const insertPayload: any = {
        store_id: currentUser.id,
        name: cleanName,
        barcode: cleanBarcode,
        hsn_code: cleanHsn,
        category: cleanCat,
        sub_category: cleanSubCat,
        unit: qcUnit || 'pcs',
        mrp: mrpVal,
        selling_price: sellVal,
        purchase_price: buyVal,
        gst_rate: Number(qcGstRate) || 0,
        stock_qty: 0,
        low_stock_alert: 5,
      };

      let { data: createdData, error: createErr } = await supabase
        .from('products')
        .insert(insertPayload)
        .select('*')
        .single();

      if (
        createErr &&
        (createErr.message?.includes('hsn_code') ||
          createErr.message?.includes('sub_category') ||
          createErr.message?.includes('purchase_price'))
      ) {
        delete insertPayload.hsn_code;
        delete insertPayload.sub_category;
        delete insertPayload.purchase_price;
        const retryRes = await supabase
          .from('products')
          .insert(insertPayload)
          .select('*')
          .single();
        createdData = retryRes.data;
        createErr = retryRes.error;
      }

      if (createErr || !createdData) {
        setQuickCreateError(createErr?.message || 'Failed to save new item.');
        setIsSavingQuickCreate(false);
        return;
      }

      const createdProduct = createdData as Product;
      setStoreCatalogProducts((prev) => [...prev, createdProduct]);

      const rowIdToAttach = quickCreateTargetRowId;
      if (rowIdToAttach) {
        setItems((prev) =>
          prev.map((row) =>
            row.id === rowIdToAttach
              ? mapProductToBillItem(createdProduct, row, cleanBarcode || undefined)
              : row
          )
        );
      } else {
        setItems((prev) => [
          ...prev,
          mapProductToBillItem(createdProduct, undefined, cleanBarcode || undefined),
        ]);
      }

      setQuickCreateOpen(false);
      setQuickCreateTargetRowId(null);
      triggerScanToast(
        'success',
        `Saved "${createdProduct.name}" to inventory & attached to bill`
      );
    } catch (err: any) {
      setQuickCreateError(err?.message || 'Unexpected error creating item.');
    } finally {
      setIsSavingQuickCreate(false);
    }
  };

  // Live Totals Calculations (using unified computeItemPrices respecting disc_mode)
  const totalAmountWithoutTax = items.reduce(
    (acc, i) => {
      const c = computeItemPrices(
        i.quantity ?? i.qty,
        i.free_qty,
        i.price_without_tax ?? i.purchase_price ?? i.purchase_rate,
        i.discount,
        i.discount_percent,
        i.gst_rate,
        i.mrp,
        i.disc_mode
      );
      return acc + c.totalExclTax;
    },
    0
  );

  // Calculate GST breakdown by tax rate (0%, 5%, 12%, 18%, 28%)
  const GST_SLABS = [0, 5, 12, 18, 28];
  const gstBreakdown = GST_SLABS.map((rate) => {
    const taxableForRate = items
      .filter((i) => (Number(i.gst_rate) || 0) === rate)
      .reduce(
        (sum, i) => {
          const c = computeItemPrices(
            i.quantity ?? i.qty,
            i.free_qty,
            i.price_without_tax ?? i.purchase_price ?? i.purchase_rate,
            i.discount,
            i.discount_percent,
            i.gst_rate,
            i.mrp,
            i.disc_mode
          );
          return sum + c.totalExclTax;
        },
        0
      );
    const taxForRate = Math.round(((taxableForRate * rate) / 100) * 100) / 100;
    return {
      rate,
      taxable: Math.round(taxableForRate * 100) / 100,
      tax: taxForRate,
    };
  });

  const totalTaxAmount = gstBreakdown.reduce((acc, g) => acc + g.tax, 0);
  const totalAmountWithTax = Math.round((totalAmountWithoutTax + totalTaxAmount) * 100) / 100;

  // Whole-Bill Adjustments: Cash Discount & Round Off
  const rawSubtotalAndTax = totalAmountWithTax;
  const computedCashDiscountAmount =
    cashDiscountMode === '%'
      ? Math.round(((rawSubtotalAndTax * (parseFloat(cashDiscountPercent) || 0)) / 100) * 100) / 100
      : Math.round((parseFloat(cashDiscountAmount) || 0) * 100) / 100;

  const rawAfterCashDiscount = Math.max(0, rawSubtotalAndTax - computedCashDiscountAmount);
  const roundOffAmount = parseFloat(roundOff) || 0;
  const finalGrandTotal = Math.max(
    0,
    Math.round((rawAfterCashDiscount + roundOffAmount) * 100) / 100
  );

  const totalUnits = items.reduce(
    (acc, i) =>
      acc +
      (parseFloat(String(i.quantity ?? i.qty ?? 0)) || 0) +
      (parseFloat(String(i.free_qty ?? 0)) || 0),
    0
  );

  // Live Cut / Short Items Calculations
  const cutItems = useMemo(() => items.filter((it) => Boolean(it.is_cut_short)), [items]);
  const cutSummary = useMemo(() => {
    if (cutItems.length === 0) return null;
    let cutTaxable = 0;
    let cutGst = 0;
    let cutTotal = 0;
    let cutUnitsDeducted = 0;

    cutItems.forEach((it) => {
      const qNum = parseFloat(String(it.quantity ?? it.qty ?? 0)) || 0;
      const freeQtyNum = parseFloat(String(it.free_qty ?? 0)) || 0;
      const rNum = parseFloat(String(it.price_without_tax ?? it.purchase_price ?? it.purchase_rate ?? 0)) || 0;
      const dNum = parseFloat(String(it.discount ?? 0)) || 0;
      const dPct = parseFloat(String(it.discount_percent ?? 0)) || 0;
      const gstNum = Number(it.gst_rate) || 0;
      const pcsPerBox = Math.max(1, parseInt(String(it.pcs_per_box ?? 1), 10) || 1);
      const isNonPcs = (it.unit || '').toLowerCase().trim() !== 'pcs';
      const isSellingInPcs = isNonPcs && (it.sell_in_pcs !== undefined ? it.sell_in_pcs : pcsPerBox > 1);

      const calcs = computeItemPrices(qNum, freeQtyNum, rNum, dNum, dPct, gstNum, it.mrp);
      cutTaxable += calcs.totalExclTax;
      cutGst += Math.max(0, calcs.totalInclTax - calcs.totalExclTax);
      cutTotal += calcs.totalInclTax;

      const multiplier = isSellingInPcs && pcsPerBox > 1 ? pcsPerBox : 1;
      cutUnitsDeducted += (qNum + freeQtyNum) * multiplier;
    });

    return {
      count: cutItems.length,
      taxable: Math.round(cutTaxable * 100) / 100,
      gst: Math.round(cutGst * 100) / 100,
      total: Math.round(cutTotal * 100) / 100,
      unitsDeducted: cutUnitsDeducted,
    };
  }, [cutItems]);

  // Pre-fill Bill Remarks automatically when cut/short items exist
  useEffect(() => {
    if (cutItems.length > 0 && !isAutoRemarkEdited) {
      const autoText =
        'Cut / short delivered on invoice: ' +
        cutItems
          .map((ci) => {
            const qNum = parseFloat(String(ci.quantity ?? ci.qty ?? 0)) || 0;
            const freeQtyNum = parseFloat(String(ci.free_qty ?? 0)) || 0;
            const rNum = parseFloat(String(ci.price_without_tax ?? ci.purchase_price ?? ci.purchase_rate ?? 0)) || 0;
            const dNum = parseFloat(String(ci.discount ?? 0)) || 0;
            const dPct = parseFloat(String(ci.discount_percent ?? 0)) || 0;
            const gstNum = Number(ci.gst_rate) || 0;
            const calcs = computeItemPrices(qNum, freeQtyNum, rNum, dNum, dPct, gstNum, ci.mrp);
            return `${ci.item_name || ci.name || 'Item'} (${qNum} ${ci.unit || 'pcs'}) — ₹${calcs.totalInclTax.toFixed(2)} incl. GST`;
          })
          .join('; ');
      setBillRemarks(autoText);
    } else if (cutItems.length === 0 && !isAutoRemarkEdited) {
      setBillRemarks('');
    }
  }, [cutItems, isAutoRemarkEdited]);

  // Commit Items: Check/Insert public.suppliers -> Upsert public.products -> Save public.purchase_bills
  const handleSaveToStoreStock = async () => {
    if (items.length === 0) {
      setFeedback({
        type: 'error',
        message: 'No line items to add. Please extract or add items first.',
      });
      return;
    }

    const invalidItem = items.find((i) => !(i.item_name || i.name)?.trim());
    if (invalidItem) {
      setFeedback({
        type: 'error',
        message: 'All items must have a product name. Please fill in empty product names.',
      });
      return;
    }

    setIsSavingStock(true);
    setFeedback(null);

    try {
      // 0. Verify authenticated session before attempting any database operations
      const {
        data: { user: authUser },
      } = await rawSupabase.auth.getUser();

      const activeUser = authUser || currentUser;

      if (!activeUser || !activeUser.id) {
        setFeedback({
          type: 'error',
          message:
            'No authenticated session found. Please sign in to your store account before saving inventory.',
        });
        setIsSavingStock(false);
        return;
      }

      const verifiedStoreId: string = activeUser.id;

      // Ensure public.store_profiles has a row for this authenticated owner before product upsert
      if (isOwner && authUser?.id) {
        const storeName =
          userProfile?.business_name ||
          userProfile?.store_name ||
          activeUser.user_metadata?.business_name ||
          activeUser.user_metadata?.store_name ||
          'Mittal Departmental Store';

        try {
          await rawSupabase.from('store_profiles').upsert(
            {
              id: verifiedStoreId,
              business_name: storeName || 'Mittal Departmental Store',
              store_name: storeName || 'Mittal Departmental Store',
              email: activeUser.email || '',
              phone:
                activeUser.phone ||
                userProfile?.phone ||
                activeUser.user_metadata?.phone ||
                '',
              role: 'admin',
              is_approved: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'id' }
          );
        } catch (profileErr: any) {
          console.warn('[PurchaseBills] store_profiles upsert note:', profileErr?.message);
        }
      }

      // 1. First upsert the vendor into public.suppliers (store_id: user.id, name: sellerName, gstin, phone, address, bank details)
      let linkedSupplierId: string | null = null;
      const cleanGstin = supplierGstin.trim();
      const cleanSuppName = supplierName.trim() || 'Wholesale Supplier';

      let suppQuery = supabase
        .from('suppliers')
        .select('*')
        .eq('store_id', verifiedStoreId);

      if (cleanGstin) {
        suppQuery = suppQuery.or(`gstin.eq.${cleanGstin},name.ilike.${cleanSuppName}`);
      } else {
        suppQuery = suppQuery.ilike('name', cleanSuppName);
      }

      const { data: matchedSuppliers, error: suppFetchErr } = await suppQuery;

      if (suppFetchErr) {
        setFeedback({
          type: 'error',
          message: `Failed to query suppliers from database: ${suppFetchErr.message}`,
        });
        setIsSavingStock(false);
        return;
      }

      if (matchedSuppliers && matchedSuppliers.length > 0) {
        const existingSupp = matchedSuppliers[0];
        linkedSupplierId = existingSupp.id;

        const branchVal =
          supplierBankBranch.trim() ||
          existingSupp.branch_name ||
          existingSupp.bank_branch ||
          null;
        const updateSuppPayload: any = {
          name: cleanSuppName,
          phone: supplierContact.trim() || existingSupp.phone || existingSupp.contact || null,
          contact: supplierContact.trim() || existingSupp.contact || existingSupp.phone || null,
          address: supplierAddress.trim() || existingSupp.address || null,
          bank_name: supplierBankName.trim() || existingSupp.bank_name || null,
          account_number: supplierAccountNumber.trim() || existingSupp.account_number || null,
          ifsc_code: supplierIfscCode.trim().toUpperCase() || existingSupp.ifsc_code || null,
          branch_name: branchVal,
          upi_id: supplierUpiId.trim() || existingSupp.upi_id || null,
        };
        if (cleanGstin) updateSuppPayload.gstin = cleanGstin;
        if (supplierEmail.trim()) updateSuppPayload.email = supplierEmail.trim();
        if (supplierFssai.trim()) {
          updateSuppPayload.fssai = supplierFssai.trim();
          updateSuppPayload.fssai_number = supplierFssai.trim();
        }

        let { error: suppUpdErr } = await supabase
          .from('suppliers')
          .update(updateSuppPayload)
          .eq('id', existingSupp.id)
          .eq('store_id', verifiedStoreId);

        if (suppUpdErr) {
          const fallback = { ...updateSuppPayload };
          if (suppUpdErr.message?.includes('fssai_number')) delete fallback.fssai_number;
          if (suppUpdErr.message?.includes('branch_name')) delete fallback.branch_name;
          if (suppUpdErr.message?.includes('upi_id')) delete fallback.upi_id;
          if (suppUpdErr.message?.includes('bank_name')) delete fallback.bank_name;
          if (suppUpdErr.message?.includes('account_number')) delete fallback.account_number;
          if (suppUpdErr.message?.includes('ifsc_code')) delete fallback.ifsc_code;
          const retry = await supabase
            .from('suppliers')
            .update(fallback)
            .eq('id', existingSupp.id)
            .eq('store_id', verifiedStoreId);
          suppUpdErr = retry.error;
        }

        if (suppUpdErr) {
          setFeedback({
            type: 'error',
            message: `Failed to update supplier "${cleanSuppName}": ${suppUpdErr.message}`,
          });
          setIsSavingStock(false);
          return;
        }
      } else {
        const fssaiVal = supplierFssai.trim() || null;
        const newSuppPayload: any = {
          store_id: verifiedStoreId,
          name: cleanSuppName,
          gstin: cleanGstin || null,
          address: supplierAddress.trim() || null,
          contact: supplierContact.trim() || null,
          phone: supplierContact.trim() || null,
          email: supplierEmail.trim() || null,
          fssai: fssaiVal,
          fssai_number: fssaiVal,
          bank_name: supplierBankName.trim() || null,
          account_number: supplierAccountNumber.trim() || null,
          ifsc_code: supplierIfscCode.trim().toUpperCase() || null,
          branch_name: supplierBankBranch.trim() || null,
          upi_id: supplierUpiId.trim() || null,
        };

        let { data: insertedSupp, error: suppInsErr } = await supabase
          .from('suppliers')
          .insert(newSuppPayload)
          .select('id')
          .single();

        if (suppInsErr) {
          const fallback = { ...newSuppPayload };
          if (suppInsErr.message?.includes('fssai_number')) delete fallback.fssai_number;
          if (suppInsErr.message?.includes('branch_name')) delete fallback.branch_name;
          if (suppInsErr.message?.includes('upi_id')) delete fallback.upi_id;
          if (suppInsErr.message?.includes('bank_name')) delete fallback.bank_name;
          if (suppInsErr.message?.includes('account_number')) delete fallback.account_number;
          if (suppInsErr.message?.includes('ifsc_code')) delete fallback.ifsc_code;
          const retry = await supabase.from('suppliers').insert(fallback).select('id').single();
          insertedSupp = retry.data;
          suppInsErr = retry.error;
        }

        if (suppInsErr) {
          setFeedback({
            type: 'error',
            message: `Failed to register supplier "${cleanSuppName}": ${suppInsErr.message}`,
          });
          setIsSavingStock(false);
          return;
        }

        if (insertedSupp) {
          linkedSupplierId = insertedSupp.id;
        }
      }

      // 2. Upload original PDF and image files into Cloudflare R2 via uploadToR2
      const filesToSave =
        activeExtractedQueueIds.length > 0
          ? selectedFiles.filter((f) => activeExtractedQueueIds.includes(f.id))
          : clubAsSingleBill || selectedFiles.length <= 1
            ? selectedFiles
            : [selectedFiles[Math.min(activeSeparateFileIndex, selectedFiles.length - 1)]];

      const uploadedFilePaths: string[] = [];
      for (const fileInfo of filesToSave) {
        try {
          if (fileInfo.r2FileKey) {
            uploadedFilePaths.push(fileInfo.r2FileKey);
          } else {
            const { fileKey } = await uploadToR2({
              file: fileInfo.file,
              storeId: verifiedStoreId,
              folder: 'purchases',
            });
            uploadedFilePaths.push(fileKey);
          }
        } catch (r2Err: any) {
          console.warn('[PurchaseBills] Cloudflare R2 upload warning:', r2Err.message);
        }
      }

      const primaryFileUrl =
        filesToSave[0]?.r2PublicUrl ||
        (uploadedFilePaths.length > 0 ? uploadedFilePaths[0] : null);

      // 3. Upsert every line item into public.products with mrp, selling_price, hsn_code, category, sub_category
      const { data: existingProducts, error: fetchErr } = await supabase
        .from('products')
        .select('*')
        .eq('store_id', verifiedStoreId);

      if (fetchErr) {
        setFeedback({
          type: 'error',
          message: `Failed to fetch store catalog: ${fetchErr.message}`,
        });
        setIsSavingStock(false);
        return;
      }

      const catalog: Product[] = existingProducts || [];
      let updatedCount = 0;
      let createdCount = 0;

      for (const item of items) {
        const trimmedName = (item.item_name || item.name || '').trim();
        const trimmedBarcode = item.barcode?.trim() || null;
        const trimmedHsn = (item.hsn_code || '').trim() || null;
        const trimmedCategory = (item.category || '').trim();
        const trimmedSubCategory = item.sub_category?.trim() || null;
        const unit = item.unit || 'pcs';

        let existing: Product | undefined;
        const explicitProdId = item.item_id || item.product_id;
        if (explicitProdId) {
          existing = catalog.find((p) => p.id === explicitProdId);
        }
        if (!existing && trimmedBarcode) {
          existing = catalog.find(
            (p) => p.barcode && p.barcode.trim().toLowerCase() === trimmedBarcode.toLowerCase()
          );
        }
        if (!existing) {
          existing = catalog.find(
            (p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase()
          );
        }

        const buyPrice = Number(item.purchase_rate ?? item.price_without_tax ?? item.purchase_price) || 0;
        const parsedMrp =
          item.mrp !== null &&
            item.mrp !== undefined &&
            !isNaN(Number(item.mrp)) &&
            Number(item.mrp) > 0
            ? Math.round(Number(item.mrp) * 100) / 100
            : null;

        // Defaulting to mrp if > 0, else editable selling rate—never leaving 0 when MRP is present
        let sellPrice: number;
        if (parsedMrp !== null && parsedMrp > 0) {
          sellPrice = parsedMrp;
        } else if (
          item.selling_price !== null &&
          item.selling_price !== undefined &&
          !isNaN(Number(item.selling_price)) &&
          Number(item.selling_price) > 0
        ) {
          sellPrice = Math.round(Number(item.selling_price) * 100) / 100;
        } else if (item.price_after_tax && Number(item.price_after_tax) > 0) {
          sellPrice = Math.round(Number(item.price_after_tax) * 100) / 100;
        } else {
          sellPrice = buyPrice;
        }

        const mrpForDb = parsedMrp !== null && parsedMrp > 0 ? parsedMrp : sellPrice;
        const qty = Number(item.quantity ?? item.qty) || 1;
        const freeQty = Number(item.free_qty) || 0;
        const totalReceivedUnits = qty + freeQty;
        const gstRate = Number(item.gst_rate) || 0;
        const calcs = computeItemPrices(
          item.quantity ?? item.qty,
          item.free_qty,
          buyPrice,
          item.discount,
          item.discount_percent,
          item.gst_rate,
          mrpForDb,
          item.disc_mode
        );
        const effectiveLandingPrice = calcs.buyInclTaxPerUnit > 0 ? calcs.buyInclTaxPerUnit : buyPrice;

        const isNonPcs = (item.unit || '').toLowerCase().trim() !== 'pcs';
        const pcsPerBox = Math.max(1, parseInt(String(item.pcs_per_box ?? 1), 10) || 1);
        const isSellingInPcs = isNonPcs && (item.sell_in_pcs !== undefined ? item.sell_in_pcs : pcsPerBox > 1);

        // Calculate stock units to add to inventory:
        // If selling in pieces: totalReceivedUnits * pcsPerBox
        const stockUnitsToAdd = isSellingInPcs && pcsPerBox > 1
          ? totalReceivedUnits * pcsPerBox
          : totalReceivedUnits;

        // Effective landing cost per inventory unit:
        // If selling in pieces: totalInclTax / ((qty + freeQty) * pcsPerBox)
        const effectivePerUnitLandingPrice = isSellingInPcs && pcsPerBox > 1 && stockUnitsToAdd > 0
          ? Math.round((calcs.totalInclTax / stockUnitsToAdd) * 100) / 100
          : (effectiveLandingPrice > 0 ? effectiveLandingPrice : buyPrice);

        // Per-piece selling price & MRP:
        let effectiveUnitMrp = mrpForDb;
        let effectiveUnitSellPrice = sellPrice;
        if (isSellingInPcs && pcsPerBox > 1) {
          const defaultPerPieceSell = mrpForDb > 0 ? Math.round((mrpForDb / pcsPerBox) * 100) / 100 : Math.round((sellPrice / pcsPerBox) * 100) / 100;
          const overriddenPerPieceSell = item.piece_selling_price !== undefined && item.piece_selling_price !== null && item.piece_selling_price !== ''
            ? parseFloat(String(item.piece_selling_price)) || 0
            : 0;
          effectiveUnitSellPrice = overriddenPerPieceSell > 0 ? overriddenPerPieceSell : defaultPerPieceSell;
          effectiveUnitMrp = defaultPerPieceSell > 0 ? defaultPerPieceSell : effectiveUnitSellPrice;
        }

        const effectiveUnitName = isSellingInPcs && pcsPerBox > 1 ? 'pcs' : unit;

        if (existing) {
          // Increment stock_qty of existing product (including paid and free quantity, multiplied by pcsPerBox if selling in pcs)
          const newStock = (Number(existing.stock_qty) || 0) + stockUnitsToAdd;
          const updateData: any = {
            stock_qty: newStock,
            purchase_price: effectivePerUnitLandingPrice,
            gst_rate: gstRate,
            mrp: effectiveUnitMrp,
            selling_price: effectiveUnitSellPrice,
          };
          if (trimmedCategory) updateData.category = trimmedCategory;
          if (trimmedSubCategory) updateData.sub_category = trimmedSubCategory;
          if (trimmedBarcode) updateData.barcode = trimmedBarcode;
          if (trimmedHsn) updateData.hsn_code = trimmedHsn;
          if (isSellingInPcs && pcsPerBox > 1) {
            updateData.unit = 'pcs';
            updateData.pcs_per_box = pcsPerBox;
          }

          let { error: updateErr } = await supabase
            .from('products')
            .update(updateData)
            .eq('id', existing.id)
            .eq('store_id', verifiedStoreId);

          if (
            updateErr &&
            (updateErr.message?.includes('hsn_code') ||
              updateErr.message?.includes('sub_category') ||
              updateErr.message?.includes('purchase_price') ||
              updateErr.message?.includes('pcs_per_box'))
          ) {
            delete updateData.hsn_code;
            delete updateData.sub_category;
            delete updateData.purchase_price;
            delete updateData.pcs_per_box;
            const retryRes = await supabase
              .from('products')
              .update(updateData)
              .eq('id', existing.id)
              .eq('store_id', verifiedStoreId);
            updateErr = retryRes.error;
          }

          if (updateErr) {
            setFeedback({
              type: 'error',
              message: `Failed to update product "${trimmedName}": ${updateErr.message}`,
            });
            setIsSavingStock(false);
            return;
          }
          updatedCount++;
        } else {
          // Insert new product into public.products
          const insertData: any = {
            store_id: verifiedStoreId,
            name: trimmedName,
            unit: effectiveUnitName,
            mrp: effectiveUnitMrp,
            selling_price: effectiveUnitSellPrice,
            purchase_price: effectivePerUnitLandingPrice,
            gst_rate: gstRate,
            stock_qty: stockUnitsToAdd,
            low_stock_alert: 5,
            category: trimmedCategory,
            sub_category: trimmedSubCategory,
            barcode: trimmedBarcode,
            hsn_code: trimmedHsn,
            ...(isSellingInPcs && pcsPerBox > 1 ? { pcs_per_box: pcsPerBox } : {}),
          };

          let { error: insertErr } = await supabase.from('products').insert(insertData);

          if (
            insertErr &&
            (insertErr.message?.includes('hsn_code') ||
              insertErr.message?.includes('sub_category') ||
              insertErr.message?.includes('purchase_price') ||
              insertErr.message?.includes('pcs_per_box'))
          ) {
            delete insertData.hsn_code;
            delete insertData.sub_category;
            delete insertData.purchase_price;
            delete insertData.pcs_per_box;
            const retryRes = await supabase.from('products').insert(insertData);
            insertErr = retryRes.error;
          }

          if (insertErr) {
            setFeedback({
              type: 'error',
              message: `Failed to create product "${trimmedName}": ${insertErr.message}`,
            });
            setIsSavingStock(false);
            return;
          }
          createdCount++;
        }
      }

      // 4. Save purchase bill record in public.purchase_bills and rows in public.purchase_bill_items
      const invNo = billNumber.trim() || `PB-${Date.now().toString().slice(-6)}`;
      const invDate = billDate || new Date().toISOString().slice(0, 10);
      const taxAmt = Math.round(totalTaxAmount * 100) / 100;
      const subtotalAmt = Math.round(totalAmountWithoutTax * 100) / 100;
      const cdPct = parseFloat(cashDiscountPercent) || 0;
      const cdAmt = computedCashDiscountAmount;
      const roAmt = parseFloat(roundOff) || 0;
      const totalAmt = finalGrandTotal;

      const billPayload: any = {
        store_id: verifiedStoreId,
        supplier_id: linkedSupplierId,
        supplier_name: cleanSuppName,
        supplier_gstin: cleanGstin || null,
        supplier_address: supplierAddress.trim() || null,
        supplier_contact: supplierContact.trim() || null,
        supplier_email: supplierEmail.trim() || null,
        supplier_fssai: supplierFssai.trim() || null,
        invoice_number: invNo,
        bill_number: invNo,
        invoice_date: invDate,
        bill_date: invDate,
        due_date: dueDate.trim() || null,
        total_amount: totalAmt,
        grand_total: totalAmt,
        tax_amount: taxAmt,
        total_gst: taxAmt,
        subtotal: subtotalAmt,
        cash_discount_percent: cdPct,
        cash_discount_amount: cdAmt,
        round_off: roAmt,
        paid_amount: 0,
        payment_status: 'unpaid',
        file_url: primaryFileUrl,
        total_items: items.length,
        total_units: totalUnits,
        bill_photo_urls: uploadedFilePaths,
        items_json: items,
        remarks: billRemarks.trim() || null,
        short_claim_amount: cutSummary ? cutSummary.total : 0,
        created_at: new Date().toISOString(),
      };

      let savedBillData: any = null;

      if (editingBillId) {
        // Update existing purchase bill scoped by store_id
        const updatePayload: any = {
          supplier_id: linkedSupplierId,
          supplier_name: cleanSuppName,
          supplier_gstin: cleanGstin || null,
          supplier_address: supplierAddress.trim() || null,
          supplier_contact: supplierContact.trim() || null,
          supplier_email: supplierEmail.trim() || null,
          supplier_fssai: supplierFssai.trim() || null,
          invoice_number: invNo,
          bill_number: invNo,
          invoice_date: invDate,
          bill_date: invDate,
          due_date: dueDate.trim() || null,
          total_amount: totalAmt,
          grand_total: totalAmt,
          tax_amount: taxAmt,
          total_gst: taxAmt,
          subtotal: subtotalAmt,
          cash_discount_percent: cdPct,
          cash_discount_amount: cdAmt,
          round_off: roAmt,
          total_items: items.length,
          total_units: totalUnits,
          items_json: items,
          remarks: billRemarks.trim() || null,
          short_claim_amount: cutSummary ? cutSummary.total : 0,
        };
        if (primaryFileUrl) {
          updatePayload.file_url = primaryFileUrl;
        }
        if (uploadedFilePaths && uploadedFilePaths.length > 0) {
          updatePayload.bill_photo_urls = uploadedFilePaths;
        }

        const { data: updatedBill, error: updateErr } = await supabase
          .from('purchase_bills')
          .update(updatePayload)
          .eq('id', editingBillId)
          .eq('store_id', verifiedStoreId)
          .select('*')
          .single();

        if (updateErr) {
          console.warn('[PurchaseBills] update purchase_bills retry fallback:', updateErr.message);
          const fallbackUpdate = { ...updatePayload };
          delete fallbackUpdate.file_url;
          delete fallbackUpdate.invoice_number;
          delete fallbackUpdate.invoice_date;
          delete fallbackUpdate.total_amount;
          delete fallbackUpdate.tax_amount;
          delete fallbackUpdate.cash_discount_percent;
          delete fallbackUpdate.cash_discount_amount;
          delete fallbackUpdate.round_off;
          delete fallbackUpdate.paid_amount;
          delete fallbackUpdate.payment_status;
          if (updateErr.message?.includes('due_date')) {
            delete fallbackUpdate.due_date;
          }
          if (updateErr.message?.includes('remarks')) {
            delete fallbackUpdate.remarks;
          }
          if (updateErr.message?.includes('short_claim_amount')) {
            delete fallbackUpdate.short_claim_amount;
          }
          if (updateErr.message?.includes('supplier_id')) {
            delete fallbackUpdate.supplier_id;
            delete fallbackUpdate.supplier_gstin;
            delete fallbackUpdate.supplier_address;
            delete fallbackUpdate.supplier_contact;
            delete fallbackUpdate.supplier_email;
            delete fallbackUpdate.supplier_fssai;
          }
          const { data: retryUpdated, error: retryErr } = await supabase
            .from('purchase_bills')
            .update(fallbackUpdate)
            .eq('id', editingBillId)
            .eq('store_id', verifiedStoreId)
            .select('*')
            .single();

          if (retryErr) {
            setFeedback({
              type: 'error',
              message: `Failed to update purchase bill: ${retryErr.message}`,
            });
            setIsSavingStock(false);
            return;
          }
          savedBillData = retryUpdated || { id: editingBillId, ...fallbackUpdate };
        } else {
          savedBillData = updatedBill;
        }

        // Delete existing items for this bill scoped strictly by store_id
        await supabase
          .from('purchase_bill_items')
          .delete()
          .eq('purchase_bill_id', editingBillId)
          .eq('store_id', verifiedStoreId);
      } else {
        let { data: insertedBill, error: billErr } = await supabase
          .from('purchase_bills')
          .insert(billPayload)
          .select('*')
          .single();

        if (billErr) {
          // Fallback for column variances (file_url, invoice_number, etc.)
          const fallbackPayload = { ...billPayload };
          delete fallbackPayload.file_url;
          delete fallbackPayload.invoice_number;
          delete fallbackPayload.invoice_date;
          delete fallbackPayload.total_amount;
          delete fallbackPayload.tax_amount;
          delete fallbackPayload.cash_discount_percent;
          delete fallbackPayload.cash_discount_amount;
          delete fallbackPayload.round_off;
          delete fallbackPayload.paid_amount;
          delete fallbackPayload.payment_status;
          if (billErr.message?.includes('due_date')) {
            delete fallbackPayload.due_date;
          }
          if (billErr.message?.includes('remarks')) {
            delete fallbackPayload.remarks;
          }
          if (billErr.message?.includes('short_claim_amount')) {
            delete fallbackPayload.short_claim_amount;
          }
          if (billErr.message?.includes('supplier_id')) {
            delete fallbackPayload.supplier_id;
            delete fallbackPayload.supplier_gstin;
            delete fallbackPayload.supplier_address;
            delete fallbackPayload.supplier_contact;
            delete fallbackPayload.supplier_email;
            delete fallbackPayload.supplier_fssai;
          }

          const retryBill = await supabase
            .from('purchase_bills')
            .insert(fallbackPayload)
            .select('*')
            .single();

          if (retryBill.error) {
            setFeedback({
              type: 'error',
              message: `Failed to save purchase bill: ${retryBill.error.message}`,
            });
            setIsSavingStock(false);
            return;
          }
          savedBillData = retryBill.data;
        } else {
          savedBillData = insertedBill;
        }
      }

      if (savedBillData) {
        if (editingBillId) {
          setSavedBills((prev) =>
            prev.map((b) => (b.id === editingBillId ? savedBillData : b))
          );
        } else {
          setSavedBills((prev) => [savedBillData, ...prev]);
        }

        // Insert individual item rows into public.purchase_bill_items
        const savedBillId = savedBillData.id;
        if (savedBillId) {
          const billItemRows = items.map((it) => {
            const qty = Number(it.quantity ?? it.qty) || 1;
            const freeQty = Number(it.free_qty) || 0;
            const rate = Number(it.purchase_rate ?? it.price_without_tax ?? it.purchase_price) || 0;
            const gst = Number(it.gst_rate) || 0;
            const disc = Number(it.discount) || 0;
            const mrpVal = Number(it.mrp) > 0 ? Number(it.mrp) : null;
            const taxable = Math.max(0, qty * rate - disc);
            const total = Number(it.total_amount ?? it.amount) || Math.round(taxable * (1 + gst / 100) * 100) / 100;
            const hsn = (it.hsn_code || '').trim();

            const pcsPerBox = Math.max(1, parseInt(String(it.pcs_per_box ?? 1), 10) || 1);

            return {
              purchase_bill_id: savedBillId,
              store_id: verifiedStoreId,
              item_name: it.item_name || it.name || '',
              name: it.item_name || it.name || '',
              hsn_code: hsn,
              mrp: mrpVal,
              rate: rate,
              purchase_rate: rate,
              quantity: qty,
              free_qty: freeQty,
              pcs_per_box: pcsPerBox,
              unit: it.unit || 'pcs',
              gst_rate: gst,
              discount: disc,
              total: total,
            };
          });

          try {
            const { error: itemsErr } = await supabase
              .from('purchase_bill_items')
              .insert(billItemRows);
            if (itemsErr) {
              console.warn('[PurchaseBills] purchase_bill_items insert notice:', itemsErr.message);
              // Retry with core columns if extra columns differ
              const fallbackRows = billItemRows.map((r) => ({
                purchase_bill_id: r.purchase_bill_id,
                store_id: r.store_id,
                item_name: r.item_name,
                hsn_code: r.hsn_code,
                mrp: r.mrp,
                rate: r.rate,
                quantity: r.quantity,
                gst_rate: r.gst_rate,
                total: r.total,
              }));
              await supabase.from('purchase_bill_items').insert(fallbackRows);
            }
          } catch (itemsCatchErr: any) {
            console.warn('[PurchaseBills] purchase_bill_items exception:', itemsCatchErr?.message);
          }
        }
      }

      // STEP 2: Instant Auto-Debit Note & Immediate Stock Deduction if cut/short items exist
      let generatedDnNumber: string | null = null;
      if (cutSummary && cutSummary.total > 0 && savedBillData?.id) {
        // If editing an existing bill that previously had a linked debit note, reverse stock & delete old note
        if (editingBillId) {
          const existingDn = debitNotes.find(
            (dn) =>
              dn.purchase_bill_id === editingBillId ||
              (savedBillData.linked_debit_note_id && dn.id === savedBillData.linked_debit_note_id)
          );
          if (existingDn) {
            if (existingDn.deduct_stock && existingDn.items_json && existingDn.items_json.length > 0) {
              for (const prevItem of existingDn.items_json) {
                if (prevItem.product_id && prevItem.stock_units_deducted > 0) {
                  try {
                    const { data: curP } = await supabase
                      .from('products')
                      .select('stock_qty')
                      .eq('id', prevItem.product_id)
                      .eq('store_id', verifiedStoreId)
                      .single();
                    if (curP) {
                      const restoredStock = (Number(curP.stock_qty) || 0) + prevItem.stock_units_deducted;
                      await supabase
                        .from('products')
                        .update({ stock_qty: restoredStock })
                        .eq('id', prevItem.product_id)
                        .eq('store_id', verifiedStoreId);
                    }
                  } catch (e: any) {
                    console.warn('[PurchaseBills] Revert stock error:', e?.message);
                  }
                }
              }
            }
            try {
              await supabase
                .from('purchase_debit_notes')
                .delete()
                .eq('id', existingDn.id)
                .eq('store_id', verifiedStoreId);
            } catch (_) { }
          }
        }

        // Generate sequential Note Number: DN-YYYY-XXX
        const currentYear = new Date().getFullYear();
        const yearDns = debitNotes.filter((d) => (d.note_number || '').includes(String(currentYear)));
        const nextSeq = yearDns.length + 1;
        const generatedNoteNumber = `DN-${currentYear}-${String(nextSeq).padStart(3, '0')}`;
        generatedDnNumber = generatedNoteNumber;

        // Fetch fresh catalog products to get matched product IDs
        const { data: freshProducts } = await supabase
          .from('products')
          .select('id, name, barcode, stock_qty')
          .eq('store_id', verifiedStoreId);

        const cutItemsDetails: PurchaseDebitNoteItem[] = cutItems.map((ci) => {
          const qNum = parseFloat(String(ci.quantity ?? ci.qty ?? 0)) || 0;
          const freeQtyNum = parseFloat(String(ci.free_qty ?? 0)) || 0;
          const rNum = parseFloat(String(ci.price_without_tax ?? ci.purchase_price ?? ci.purchase_rate ?? 0)) || 0;
          const dNum = parseFloat(String(ci.discount ?? 0)) || 0;
          const dPct = parseFloat(String(ci.discount_percent ?? 0)) || 0;
          const gstNum = Number(ci.gst_rate) || 0;
          const pcsPerBox = Math.max(1, parseInt(String(ci.pcs_per_box ?? 1), 10) || 1);
          const isNonPcs = (ci.unit || '').toLowerCase().trim() !== 'pcs';
          const isSellingInPcs = isNonPcs && (ci.sell_in_pcs !== undefined ? ci.sell_in_pcs : pcsPerBox > 1);
          const multiplier = isSellingInPcs && pcsPerBox > 1 ? pcsPerBox : 1;
          const unitsDeducted = (qNum + freeQtyNum) * multiplier;

          const calcs = computeItemPrices(qNum, freeQtyNum, rNum, dNum, dPct, gstNum, ci.mrp);

          const ciName = (ci.item_name || ci.name || '').trim().toLowerCase();
          const ciBarcode = (ci.barcode || '').trim().toLowerCase();
          const matched = (freshProducts || []).find((p: any) =>
            (ciBarcode && p.barcode && p.barcode.toLowerCase() === ciBarcode) ||
            (p.name && p.name.toLowerCase() === ciName)
          );

          return {
            product_id: matched?.id || null,
            name: ci.item_name || ci.name || '',
            barcode: ci.barcode || '',
            hsn_code: ci.hsn_code || '',
            qty: qNum,
            unit: ci.unit || 'pcs',
            pcs_per_box: pcsPerBox,
            stock_units_deducted: unitsDeducted,
            rate: rNum,
            gst_rate: gstNum,
            taxable: calcs.totalExclTax,
            gst_amount: Math.round((calcs.totalInclTax - calcs.totalExclTax) * 100) / 100,
            total: calcs.totalInclTax,
          };
        });

        const newDebitNoteId = crypto.randomUUID();
        const debitNotePayload: any = {
          id: newDebitNoteId,
          store_id: verifiedStoreId,
          note_number: generatedNoteNumber,
          note_date: invDate,
          purchase_bill_id: savedBillData.id,
          invoice_number: invNo,
          supplier_id: linkedSupplierId || null,
          supplier_name: cleanSuppName,
          supplier_gstin: cleanGstin || null,
          reason: 'Short Delivery / Cut on Invoice',
          taxable_amount: cutSummary.taxable,
          gst_amount: cutSummary.gst,
          total_amount: cutSummary.total,
          deduct_stock: true,
          remarks: billRemarks.trim() || `Cut / short delivered on invoice ${invNo}`,
          items_json: cutItemsDetails,
          status: 'Issued',
          created_at: new Date().toISOString(),
        };

        try {
          const { error: dnErr } = await supabase
            .from('purchase_debit_notes')
            .insert(debitNotePayload);
          if (dnErr) {
            console.warn('[PurchaseBills] purchase_debit_notes insert retry:', dnErr.message);
            const fallbackDn = { ...debitNotePayload };
            delete fallbackDn.items_json;
            await supabase.from('purchase_debit_notes').insert(fallbackDn);
          }
        } catch (dnCatchErr: any) {
          console.warn('[PurchaseBills] purchase_debit_notes exception:', dnCatchErr?.message);
        }

        // Deduct stock for each cut item
        for (const itemDeduct of cutItemsDetails) {
          if (itemDeduct.product_id && itemDeduct.stock_units_deducted > 0) {
            try {
              const { data: curProduct } = await supabase
                .from('products')
                .select('stock_qty')
                .eq('id', itemDeduct.product_id)
                .eq('store_id', verifiedStoreId)
                .single();
              if (curProduct) {
                const currentStock = Number(curProduct.stock_qty || 0);
                const finalStock = Math.max(0, currentStock - itemDeduct.stock_units_deducted);
                await supabase
                  .from('products')
                  .update({ stock_qty: finalStock })
                  .eq('id', itemDeduct.product_id)
                  .eq('store_id', verifiedStoreId);
              }
            } catch (stockDeductErr: any) {
              console.warn('[PurchaseBills] stock deduction error:', stockDeductErr?.message);
            }
          }
        }

        // Update purchase_bills with linked_debit_note_id
        try {
          await supabase
            .from('purchase_bills')
            .update({
              linked_debit_note_id: newDebitNoteId,
              short_claim_amount: cutSummary.total,
              remarks: billRemarks.trim() || null,
            })
            .eq('id', savedBillData.id)
            .eq('store_id', verifiedStoreId);
        } catch (_) { }

        // Update local debit notes state & localStorage
        const normalizedDn: PurchaseDebitNote = {
          ...debitNotePayload,
          date: invDate,
          amount: cutSummary.total,
          supplierName: cleanSuppName,
          invoiceNumber: invNo,
        };
        setDebitNotes((prev) => [
          normalizedDn,
          ...prev.filter((d) => d.id !== newDebitNoteId && d.purchase_bill_id !== savedBillData.id),
        ]);
        try {
          const existingCached = localStorage.getItem(`nivopos_debit_notes_${verifiedStoreId}`);
          const list = existingCached ? JSON.parse(existingCached) : [];
          const updatedList = [normalizedDn, ...list.filter((d: any) => d.id !== newDebitNoteId)];
          localStorage.setItem(`nivopos_debit_notes_${verifiedStoreId}`, JSON.stringify(updatedList));
        } catch (_) { }
      }

      // Immediately refresh invoicesLedger, debitNotes and vendorsDirectory state
      fetchSavedBills();
      fetchSuppliers();
      fetchDebitNotes();
      loadExistingStoreCatalogCategories();

      if (cutSummary && cutSummary.total > 0 && generatedDnNumber) {
        setFeedback({
          type: 'success',
          message: `Purchase Bill #${invNo} saved and Auto-Debit Note ${generatedDnNumber} (-₹${cutSummary.total.toFixed(2)}) generated! Full stock inwarded, then ${cutSummary.unitsDeducted} cut units deducted. Net inventory change for cut items is 0.`,
        });
      } else {
        setFeedback({
          type: 'success',
          message: editingBillId
            ? `Purchase Bill #${invNo} updated successfully! Synchronized ${updatedCount} products and added ${createdCount} new products.`
            : `Inventory Synchronized! Added ${createdCount} new products and restocked ${updatedCount} existing products (${totalUnits} total units). Supplier and purchase bill records saved.`,
        });
      }

      // Reset state for next bill
      setEditingBillId(null);
      setItems([]);
      setBillRemarks('');
      setIsAutoRemarkEdited(false);

      // Remove only the items whose id is in activeExtractedQueueIds, keeping all other uploaded bills in the queue
      if (activeExtractedQueueIds.length > 0) {
        selectedFiles.forEach((f) => {
          if (activeExtractedQueueIds.includes(f.id) && f.previewUrl) {
            URL.revokeObjectURL(f.previewUrl);
          }
        });
        setSelectedFiles((prev) =>
          prev.filter((item) => !activeExtractedQueueIds.includes(item.id))
        );
      } else if (!clubAsSingleBill && selectedFiles.length > 1) {
        const fileToRemove = filesToSave[0];
        if (fileToRemove?.previewUrl) URL.revokeObjectURL(fileToRemove.previewUrl);
        setSelectedFiles((prev) => prev.filter((f) => f.id !== fileToRemove?.id));
      } else {
        clearAllSelectedFiles();
      }

      // Reset activeExtractedQueueIds and clear bill form fields so user can immediately click Extract on next queued bill
      setActiveExtractedQueueIds([]);
      setActiveSeparateFileIndex(0);
      setRawText('');
      setSupplierName('');
      setSupplierGstin('');
      setSupplierAddress('');
      setSupplierContact('');
      setSupplierEmail('');
      setSupplierFssai('');
      setSupplierBankName('');
      setSupplierAccountNumber('');
      setSupplierIfscCode('');
      setSupplierBankBranch('');
      setSupplierUpiId('');
      setBillNumber('');
      setBillDate(new Date().toISOString().slice(0, 10));
      setDueDate('');
      fetchSavedBills();
      loadExistingStoreCatalogCategories();
      fetchSuppliers();
    } catch (err: any) {
      console.error('[PurchaseBills] Error updating stock:', err);
      setFeedback({
        type: 'error',
        message: err.message || 'Failed to update stock in database.',
      });
    } finally {
      setIsSavingStock(false);
    }
  };

  // Inspect Bill Details & resolve viewing URLs for PDFs/images via Cloudflare R2
  const handleOpenBillDetails = async (bill: PurchaseBillRecord) => {
    setDetailsModalBill(bill);
    setModalResolvedUrls([]);
    setLoadingSignedUrls(true);
    setViewerZoom(1);
    setViewerRotation(0);
    setActiveViewerDocIndex(0);

    const paths: string[] = [];
    if ((bill as any).file_url) {
      paths.push((bill as any).file_url);
    }
    if (bill.bill_photo_urls && Array.isArray(bill.bill_photo_urls)) {
      bill.bill_photo_urls.forEach((p) => {
        if (!paths.includes(p)) paths.push(p);
      });
    }

    const resolvedList: Array<{ name: string; url: string; isPdf: boolean }> = [];

    for (const path of paths) {
      const isPdf = path.toLowerCase().endsWith('.pdf') || path.toLowerCase().includes('.pdf?');
      const cleanFileName = path.split('/').pop()?.split('?')[0] || 'Invoice Document';

      // 1. If it's already a full HTTP/HTTPS URL, use directly
      if (path.startsWith('http://') || path.startsWith('https://')) {
        resolvedList.push({ name: cleanFileName, url: path, isPdf });
        continue;
      }

      // 2. Otherwise request presigned viewing URL from Cloudflare R2
      try {
        const viewRes = await fetch('/api/r2-upload-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'view',
            key: path,
          }),
        });

        if (viewRes.ok) {
          const viewData = await viewRes.json();
          if (viewData?.url || viewData?.downloadUrl) {
            resolvedList.push({
              name: cleanFileName,
              url: viewData.url || viewData.downloadUrl,
              isPdf,
            });
            continue;
          }
        }
      } catch (r2ViewErr: any) {
        console.warn('[PurchaseBills] R2 presigned view URL error:', r2ViewErr.message);
      }

      // Fallback: push key directly so the link is not dead
      resolvedList.push({ name: cleanFileName, url: path, isPdf });
    }

    // If bill does not have items_json or it is empty, attempt to fetch from purchase_bill_items
    if ((!bill.items_json || bill.items_json.length === 0) && bill.id) {
      try {
        const { data: dbItems } = await supabase
          .from('purchase_bill_items')
          .select('*')
          .eq('purchase_bill_id', bill.id);
        if (dbItems && dbItems.length > 0) {
          bill.items_json = dbItems.map((di: any) => ({
            item_name: di.item_name,
            name: di.item_name,
            hsn_code: di.hsn_code,
            mrp: di.mrp,
            purchase_rate: di.rate,
            purchase_price: di.rate,
            price_without_tax: di.rate,
            quantity: di.quantity,
            qty: di.quantity,
            free_qty: di.free_qty || 0,
            discount: di.discount || 0,
            gst_rate: di.gst_rate,
            total_amount: di.total,
            amount: di.total,
            total: di.total,
            unit: di.unit || 'PCS',
          }));
          setDetailsModalBill({ ...bill });
        }
      } catch (e) {
        console.warn('[PurchaseBills] Error fetching bill line items:', e);
      }
    }

    setModalResolvedUrls(resolvedList);
    setLoadingSignedUrls(false);
  };

  // Determine GST Tax Regime: Inter-state (IGST) vs. Intra-state (CGST + SGST) based on 2-digit state code of GSTIN
  const storeGstin = String(userProfile?.gstin || '').trim();
  const currentSupplierGstin = String(supplierGstin || '').trim();
  const storeStateCode = storeGstin.length >= 2 ? storeGstin.slice(0, 2) : '';
  const suppStateCode = currentSupplierGstin.length >= 2 ? currentSupplierGstin.slice(0, 2) : '';
  const isInterState = Boolean(
    storeStateCode && suppStateCode && storeStateCode !== suppStateCode
  );

  return (
    <div className="w-full max-w-full overflow-x-hidden space-y-6">

      {/* Notifications / Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 shadow-xs ${feedback.type === 'success'
            ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
            : feedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : feedback.type === 'info'
                ? 'bg-indigo-50 border-indigo-200 text-[#4338CA]'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : feedback.type === 'warning' ? (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            ) : feedback.type === 'info' ? (
              <Sparkles className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="font-medium">{feedback.message}</span>
          </div>

          {feedback.type === 'success' && (
            <button
              onClick={onNavigateToProducts}
              className="px-2.5 py-1 rounded-lg bg-[#0D9488] text-white text-[11px] font-bold hover:bg-[#0F766E] shrink-0"
            >
              View in Catalog →
            </button>
          )}
        </div>
      )}

      {/* FULL-WIDTH ACTIVE PURCHASE VIEW (Driven by App.tsx sidebar activeSubTab) */}
      <div className="w-full max-w-full min-w-0 space-y-6">
        {hubTab === 'new-purchase' && (
          <div className="space-y-6">
            {/* Editing Inward Bill Banner */}
            {editingBillId && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-amber-50 border border-amber-200 rounded-2xl shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700 shrink-0">
                    <AlertCircle className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-amber-900">
                      Editing Inward Bill #{billNumber || editingBillId}
                    </h4>
                    <p className="text-[11px] text-amber-700">
                      Review or update line items and supplier details. Saving will update this bill and refresh inward inventory.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCancelEditBill}
                  className="px-3.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold rounded-xl border border-slate-300 transition-colors shadow-2xs self-start sm:self-auto shrink-0"
                >
                  Cancel Edit
                </button>
              </div>
            )}

            {/* TOP UPLOAD CARD: "Invoice Upload Drop-Zone & Mobile Camera Sync" */}
            <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shrink-0">
                    <ScanLine className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Invoice Upload Drop-Zone & Mobile Camera Sync
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Scan phone camera stream or drop multi-page wholesale PDF invoices into Cloudflare R2
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleLoadSampleBill}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200 text-[11px] font-semibold transition-colors flex items-center gap-1.5 shadow-2xs"
                    title="Load sample FMCG distributor bill"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#4338CA]" />
                    <span className="hidden sm:inline">Load Sample Bill</span>
                  </button>

                  <div className="flex bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setInputMode('upload')}
                      className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${inputMode === 'upload'
                        ? 'bg-white text-[#4338CA] shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                      Drop-Zone & QR
                    </button>
                    <button
                      type="button"
                      onClick={() => setInputMode('text')}
                      className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${inputMode === 'text'
                        ? 'bg-white text-[#4338CA] shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                      Paste Text
                    </button>
                  </div>
                </div>
              </div>

              {inputMode === 'upload' ? (
                <div className="space-y-4">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.heic,.heif,application/pdf"
                    multiple
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  {/* Side-by-side 2-column action boxes */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Left Box: Scan via Phone QR Code */}
                    <div
                      onClick={handleOpenPhoneQrModal}
                      className="p-5 rounded-2xl border-2 border-dashed border-teal-300 hover:border-[#0D9488] bg-teal-50/25 hover:bg-teal-50/50 cursor-pointer transition-all space-y-3 flex flex-col justify-between group shadow-2xs"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-[#0D9488] group-hover:scale-105 transition-transform shadow-2xs">
                            <Smartphone className="w-5 h-5" />
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-teal-50 text-[#0D9488] border border-teal-200 flex items-center gap-1 shadow-2xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#0D9488] animate-pulse" />
                            Live Sync
                          </span>
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-[#0F172A] group-hover:text-[#0D9488] transition-colors">
                            Scan via Phone QR Code
                          </h4>
                          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                            Open your mobile camera to snap multi-page bills. Photos queue and stream straight to desktop in real time.
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenPhoneQrModal();
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-white hover:bg-teal-50 text-[#0D9488] border border-teal-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>Scan via Phone QR</span>
                      </button>
                    </div>

                    {/* Right Box: Upload Bill Photos / PDF (Multi-File) */}
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragOver(true);
                      }}
                      onDragLeave={() => setIsDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDragOver(false);
                        handleFiles(e.dataTransfer.files);
                      }}
                      onClick={() => fileInputRef.current?.click()}
                      className={`p-5 rounded-2xl border-2 border-dashed cursor-pointer transition-all space-y-3 flex flex-col justify-between group shadow-2xs ${isDragOver
                        ? 'border-[#4338CA] bg-indigo-50/50'
                        : 'border-slate-300 hover:border-[#4338CA] bg-slate-50/50 hover:bg-slate-50'
                        }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] group-hover:scale-105 transition-transform shadow-2xs">
                            <Upload className="w-5 h-5" />
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-indigo-50 text-[#4338CA] border border-indigo-200 shadow-2xs">
                            Multi-File R2
                          </span>
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-[#0F172A] group-hover:text-[#4338CA] transition-colors">
                            Upload Bill Photos / PDF (Multi-File)
                          </h4>
                          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                            Drag & drop wholesale invoice PDFs, bill captures, or receipts into Cloudflare R2 storage (nivopos-media).
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-white hover:bg-indigo-50 text-[#4338CA] border border-indigo-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Browse Files from PC</span>
                      </button>
                    </div>
                  </div>

                  {/* Uploaded Bills Queue (X bills / X pages) bar */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[#0F172A]">
                          Uploaded Bills Queue ({selectedFiles.length} {selectedFiles.length === 1 ? 'bill/page' : 'bills/pages'})
                        </span>
                        {clubAsSingleBill && selectedFiles.length > 1 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-50 text-[#4338CA] border border-indigo-200">
                            {selectedFiles.length} pages clubbed
                          </span>
                        )}
                      </div>

                      {selectedFiles.length > 0 && (
                        <div className="flex items-center gap-2">
                          {/* Toggle: Club pages as 1 bill vs Separate bills */}
                          <div className="inline-flex rounded-xl p-0.5 bg-slate-200/80 border border-slate-200">
                            <button
                              type="button"
                              onClick={() => setClubAsSingleBill(true)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 ${clubAsSingleBill
                                ? 'bg-[#4338CA] text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                              title="Club all pages into a single multi-page bill"
                            >
                              <Layers className="w-3.5 h-3.5" />
                              <span>Club as 1 Bill</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setClubAsSingleBill(false)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 ${!clubAsSingleBill
                                ? 'bg-[#4338CA] text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                              title="Treat each page as a separate distinct bill"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Separate Bills</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={clearAllSelectedFiles}
                            className="text-[11px] text-rose-600 hover:underline font-semibold ml-1"
                          >
                            Clear All
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Mode Explainer Sub-Banner */}
                    {selectedFiles.length > 1 && (
                      <div className="flex items-center justify-between text-[11px] px-1 text-slate-600">
                        {clubAsSingleBill ? (
                          <span className="flex items-center gap-1.5 text-[#4338CA] font-medium">
                            <Layers className="w-3.5 h-3.5 shrink-0" />
                            <span>Multi-Page Clubbing: All {selectedFiles.length} pages will be extracted together under 1 bill record.</span>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5 text-slate-700 font-medium">
                            <FileText className="w-3.5 h-3.5 text-[#4338CA] shrink-0" />
                            <span>Separate Mode: Select a bill card below to extract, or click "Extract This Bill" directly on any item.</span>
                          </span>
                        )}
                      </div>
                    )}

                    {/* Queue List */}
                    {selectedFiles.length === 0 ? (
                      <div className="py-4 text-center text-xs text-slate-500">
                        Queue is empty. Drop wholesale invoices or scan via Phone QR above to queue bills.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {selectedFiles.map((fileInfo, idx) => {
                          const isSelectedSeparate = !clubAsSingleBill && activeSeparateFileIndex === idx;
                          const isExtracted = activeExtractedQueueIds.includes(fileInfo.id);

                          return (
                            <div
                              key={fileInfo.id}
                              onClick={() => {
                                if (!clubAsSingleBill) setActiveSeparateFileIndex(idx);
                              }}
                              className={`flex items-center justify-between p-2.5 rounded-xl border transition-all text-xs ${isExtracted
                                ? 'border-teal-300 bg-teal-50/40 ring-1 ring-teal-200 shadow-xs cursor-pointer'
                                : isSelectedSeparate
                                  ? 'border-[#4338CA] bg-indigo-50/50 ring-2 ring-indigo-200 shadow-xs cursor-pointer'
                                  : 'border-slate-200 bg-white hover:border-slate-300 shadow-xs cursor-pointer'
                                }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {fileInfo.type === 'pdf' ? (
                                  <div className="w-9 h-9 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                                    <FileText className="w-4 h-4" />
                                  </div>
                                ) : (
                                  <div className="w-9 h-9 rounded-lg border border-slate-200 overflow-hidden bg-slate-50 shrink-0 flex items-center justify-center">
                                    {fileInfo.previewUrl ? (
                                      <img
                                        src={fileInfo.previewUrl}
                                        alt="thumb"
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <ImageIcon className="w-4 h-4 text-slate-400" />
                                    )}
                                  </div>
                                )}

                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {clubAsSingleBill ? (
                                      <span className="px-1.5 py-0.2 rounded font-mono font-bold text-[9px] bg-[#4338CA] text-white">
                                        Page {idx + 1}
                                      </span>
                                    ) : (
                                      <span className="px-1.5 py-0.2 rounded font-mono font-bold text-[9px] bg-slate-100 text-slate-700 border border-slate-200">
                                        Bill #{idx + 1}
                                      </span>
                                    )}
                                    <p className="font-semibold text-[#0F172A] truncate max-w-[150px] sm:max-w-xs md:max-w-md">
                                      {fileInfo.name}
                                    </p>
                                    {isExtracted && (
                                      <span className="px-1.5 py-0.2 rounded font-mono font-bold text-[9px] bg-teal-50 text-[#0D9488] border border-teal-200 flex items-center gap-1 shadow-2xs">
                                        <CheckCircle2 className="w-2.5 h-2.5 text-[#0D9488]" />
                                        <span>Extracted</span>
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5">
                                    <span
                                      className={`px-1.5 py-0.2 rounded font-mono font-bold ${fileInfo.type === 'pdf'
                                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                        : 'bg-indigo-50 text-[#4338CA] border border-indigo-200'
                                        }`}
                                    >
                                      {fileInfo.type === 'pdf' ? 'PDF' : 'IMAGE'}
                                    </span>
                                    <span>{formatFileSize(fileInfo.size)}</span>
                                    {fileInfo.type === 'image' &&
                                      fileInfo.width &&
                                      fileInfo.height &&
                                      fileInfo.sizeKB && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-teal-50 text-[#0D9488] border border-teal-200 font-semibold text-[9px]">
                                          Groq Ready: JPEG • {fileInfo.width}×{fileInfo.height} • {fileInfo.sizeKB} KB
                                        </span>
                                      )}
                                    {fileInfo.r2PublicUrl && (
                                      <span className="text-[#0D9488] font-mono font-semibold">
                                        Synced (R2)
                                      </span>
                                    )}
                                    {!clubAsSingleBill && (
                                      <span
                                        className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${isSelectedSeparate
                                          ? 'bg-[#4338CA] text-white'
                                          : 'text-slate-400 bg-slate-100'
                                          }`}
                                      >
                                        {isSelectedSeparate ? '● Selected for Extraction' : 'Click to select'}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 ml-2">
                                {/* Per-card Extract action */}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveSeparateFileIndex(idx);
                                    setActiveExtractedQueueIds([fileInfo.id]);
                                    handleParseBill(idx);
                                  }}
                                  disabled={isParsing}
                                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors shadow-2xs disabled:opacity-50 ${isExtracted
                                    ? 'bg-teal-50 hover:bg-teal-100 text-[#0D9488] border-teal-200'
                                    : 'bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200'
                                    }`}
                                  title={clubAsSingleBill ? "Extract this page only" : "Extract this bill"}
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">
                                    {isExtracted ? 'Re-extract' : (clubAsSingleBill ? 'Extract This Page' : 'Extract This Bill')}
                                  </span>
                                </button>

                                {/* Page reordering when clubbed */}
                                {clubAsSingleBill && selectedFiles.length > 1 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        moveSelectedFile(idx, 'up');
                                      }}
                                      disabled={idx === 0}
                                      className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-20 transition-colors"
                                      title="Move up"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        moveSelectedFile(idx, 'down');
                                      }}
                                      disabled={idx === selectedFiles.length - 1}
                                      className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-20 transition-colors"
                                      title="Move down"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}

                                {/* Discard / Remove unwanted page */}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeSelectedFile(fileInfo.id);
                                  }}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors"
                                  title="Discard / Remove this page from queue"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Primary Extraction Button */}
                    <button
                      type="button"
                      onClick={() => {
                        const targetFiles =
                          clubAsSingleBill || selectedFiles.length <= 1
                            ? selectedFiles
                            : [selectedFiles[Math.min(activeSeparateFileIndex, selectedFiles.length - 1)]];
                        setActiveExtractedQueueIds(targetFiles.map((f) => f.id));
                        handleParseBill();
                      }}
                      disabled={isParsing || selectedFiles.length === 0}
                      className="w-full py-3.5 px-4 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-md hover:shadow-lg disabled:opacity-50"
                    >
                      {isParsing ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{parsingStatusText || 'Extracting Bill Items (Groq AI)...'}</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" />
                          <span>
                            {clubAsSingleBill && selectedFiles.length > 1
                              ? `Extract All ${selectedFiles.length} Pages as 1 Combined Bill (Groq AI)`
                              : !clubAsSingleBill && selectedFiles.length > 1
                                ? `Extract Selected Bill #${activeSeparateFileIndex + 1} (${selectedFiles[Math.min(activeSeparateFileIndex, selectedFiles.length - 1)]?.name || ''}) (Groq AI)`
                                : 'Extract Products & Seller Details (Groq AI)'}
                          </span>
                        </>
                      )}
                    </button>

                    {/* Subtle Footer Bar */}
                    <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 text-[11px]">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-600">
                        <Sparkles className="w-3.5 h-3.5 text-[#4338CA]" />
                        <span>Powered by Groq Vision LPU OCR</span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        Ultra-Fast LPU Vision • Pure Raw Extraction
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block text-[11px] font-semibold text-slate-700 uppercase">
                    Paste Wholesaler Bill / WhatsApp Order Text
                  </label>
                  <textarea
                    rows={4}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder="Paste text like:&#10;Metro Cash & Carry - Inv #98421&#10;1. Fortune Sunlite Oil 1L x 24 packs @ 118&#10;2. Aashirvaad Atta 10kg x 15 @ 365..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleParseBill()}
                    disabled={isParsing || !rawText.trim()}
                    className="w-full py-3 px-4 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-md hover:shadow-lg disabled:opacity-50"
                  >
                    {isParsing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{parsingStatusText || 'Extracting Text (Groq AI)...'}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Extract Products & Seller from Text (Groq AI)</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* STEP 2: REVIEW & EDIT EXTRACTED SELLER & ITEMS (FULL WIDTH) */}
            <div className="w-full space-y-4">
              <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-5">
                {/* Section Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <span className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-[#0D9488]" />
                    <span>2. Review & Edit Inward Bill Details</span>
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openBarcodeScanner(null)}
                      className="px-2.5 py-1 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold transition-colors flex items-center gap-1.5 shadow-xs"
                      title="Scan product barcode with camera to add or increment item"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Scan Item</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleAddManualItem}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#4338CA] border border-indigo-200 text-xs font-semibold transition-colors flex items-center gap-1 shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Item</span>
                    </button>
                  </div>
                </div>

                {/* Editable Seller & Wholesaler Header (All 8 Fields) */}
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-[#4338CA]" />
                      <span>Wholesaler & Invoice Details</span>
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      Auto-syncs with Public Suppliers
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {/* 1. Supplier Name */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Wholesaler / Supplier *
                      </label>
                      <div className="relative">
                        <Building2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierName}
                          onChange={(e) => setSupplierName(e.target.value)}
                          placeholder="e.g. Metro Wholesale Pvt Ltd"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 2. GSTIN */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Supplier GSTIN
                      </label>
                      <div className="relative">
                        <Receipt className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierGstin}
                          onChange={(e) => setSupplierGstin(e.target.value.toUpperCase())}
                          placeholder="e.g. 27AABCM9876Q1Z8"
                          maxLength={15}
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-[#0D9488] font-mono font-semibold focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 3. Bill Number */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Bill / Invoice #
                      </label>
                      <div className="relative">
                        <FileText className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={billNumber}
                          onChange={(e) => setBillNumber(e.target.value)}
                          placeholder="e.g. INV-98421"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 font-mono focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 4. Bill Date */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Bill Date
                      </label>
                      <div className="relative">
                        <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="date"
                          value={billDate}
                          onChange={(e) => setBillDate(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 4b. Due Date (Optional) */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1 flex items-center justify-between">
                        <span>Due Date</span>
                        <span className="text-[9px] text-slate-500 font-normal">Optional</span>
                      </label>
                      <div className="relative">
                        <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="date"
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 5. Contact / Phone */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Contact Phone
                      </label>
                      <div className="relative">
                        <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierContact}
                          onChange={(e) => setSupplierContact(e.target.value)}
                          placeholder="+91 98200 12345"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 font-mono focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 6. Email */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Email Address
                      </label>
                      <div className="relative">
                        <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="email"
                          value={supplierEmail}
                          onChange={(e) => setSupplierEmail(e.target.value)}
                          placeholder="billing@supplier.com"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 7. Address */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Registered Address
                      </label>
                      <div className="relative">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierAddress}
                          onChange={(e) => setSupplierAddress(e.target.value)}
                          placeholder="Plot 14, APMC Market Yard"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 8. FSSAI License */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        FSSAI License #
                      </label>
                      <div className="relative">
                        <ShieldCheck className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierFssai}
                          onChange={(e) => setSupplierFssai(e.target.value)}
                          placeholder="14-digit FSSAI number"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 font-mono focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 9. Bank Name */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Bank Name
                      </label>
                      <div className="relative">
                        <Landmark className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierBankName}
                          onChange={(e) => setSupplierBankName(e.target.value)}
                          placeholder="e.g. State Bank of India"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 10. Account Number */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Bank Account #
                      </label>
                      <div className="relative">
                        <CreditCard className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierAccountNumber}
                          onChange={(e) => setSupplierAccountNumber(e.target.value)}
                          placeholder="e.g. 10293847561"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 font-mono focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 11. IFSC Code */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        IFSC Code
                      </label>
                      <div className="relative">
                        <Banknote className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierIfscCode}
                          onChange={(e) => setSupplierIfscCode(e.target.value.toUpperCase())}
                          placeholder="e.g. SBIN0001234"
                          maxLength={11}
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 font-mono uppercase focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 12. Branch */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Bank Branch
                      </label>
                      <div className="relative">
                        <Building2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierBankBranch}
                          onChange={(e) => setSupplierBankBranch(e.target.value)}
                          placeholder="e.g. Main Branch"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>

                    {/* 13. UPI ID */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-900 uppercase mb-1">
                        Supplier UPI ID
                      </label>
                      <div className="relative">
                        <Landmark className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={supplierUpiId}
                          onChange={(e) => setSupplierUpiId(e.target.value)}
                          placeholder="e.g. vendor@okicici"
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Line Items List Header & Controls */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-semibold px-1">
                    <div className="flex items-center gap-2">
                      <span>Inward Inventory Items ({items.length})</span>
                      <button
                        type="button"
                        onClick={() => openBarcodeScanner(null)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#0D9488] border border-teal-200 text-[11px] font-bold transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Scan Item</span>
                      </button>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Auto-syncs Excl. Tax, GST%, Incl. Tax & Line Totals
                    </span>
                  </div>

                  {items.length === 0 ? (
                    <div className="p-12 text-center space-y-2.5 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200">
                      <PackageCheck className="w-8 h-8 text-slate-300 mx-auto" />
                      <p className="text-xs text-slate-500 font-medium">
                        No items extracted yet. Upload a wholesale invoice PDF / photo, scan barcodes, or paste bill text above.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => openBarcodeScanner(null)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold shadow-xs"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Scan Item Barcode</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleLoadSampleBill}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-[#4338CA] shadow-xs hover:bg-slate-50"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Load Sample Wholesaler Bill</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {items.map((item, index) => {
                        const availableSubCats = item.category
                          ? storeSubCategories[item.category] || []
                          : [];

                        const calcs = computeItemPrices(
                          item.quantity ?? item.qty,
                          item.free_qty,
                          item.price_without_tax ?? item.purchase_price ?? item.purchase_rate,
                          item.discount,
                          item.discount_percent,
                          item.gst_rate,
                          item.mrp,
                          item.disc_mode
                        );

                        const qNum = parseFloat(String(item.quantity ?? item.qty ?? 0)) || 0;
                        const freeQtyNum = parseFloat(String(item.free_qty ?? 0)) || 0;
                        const totalReceivedUnits = calcs.totalReceivedUnits;
                        const rNum = parseFloat(String(item.price_without_tax ?? item.purchase_price ?? item.purchase_rate ?? 0)) || 0;
                        const dNum = calcs.discAmt;
                        const gstNum = Number(item.gst_rate) || 0;
                        const mrpNum = parseFloat(String(item.mrp ?? 0)) || 0;
                        const grossCalc = calcs.grossLineExcl;
                        const totalExclTax = calcs.totalExclTax;
                        const totalInclTax = calcs.totalInclTax;
                        const effectiveUnitInclTax = calcs.buyInclTaxPerUnit;
                        const marginPct = calcs.marginPct;

                        const isNonPcs = (item.unit || '').toLowerCase().trim() !== 'pcs';
                        const pcsPerBox = Math.max(1, parseInt(String(item.pcs_per_box ?? 1), 10) || 1);
                        const isSellingInPcs = isNonPcs && (item.sell_in_pcs !== undefined ? item.sell_in_pcs : pcsPerBox > 1);
                        const totalInwardPieces = (qNum + freeQtyNum) * pcsPerBox;
                        const landingCostPerPiece = totalInwardPieces > 0
                          ? Math.round((totalInclTax / totalInwardPieces) * 100) / 100
                          : (pcsPerBox > 0 ? Math.round((effectiveUnitInclTax / pcsPerBox) * 100) / 100 : effectiveUnitInclTax);
                        const defaultSellPerPiece = mrpNum > 0 && pcsPerBox > 0
                          ? Math.round((mrpNum / pcsPerBox) * 100) / 100
                          : 0;
                        const effectiveSellPerPiece = item.piece_selling_price !== undefined && item.piece_selling_price !== null && item.piece_selling_price !== ''
                          ? (parseFloat(String(item.piece_selling_price)) || 0)
                          : defaultSellPerPiece;
                        const pieceMarginPct = effectiveSellPerPiece > 0
                          ? Math.round((((effectiveSellPerPiece - landingCostPerPiece) / effectiveSellPerPiece) * 100) * 10) / 10
                          : null;

                        const lineTaxAmt = Math.max(0, Math.round((totalInclTax - totalExclTax) * 100) / 100);
                        const halfTaxAmt = Math.round((lineTaxAmt / 2) * 100) / 100;
                        const halfGstRate = gstNum / 2;

                        const rawBillTotal =
                          item.bill_line_total !== undefined &&
                            item.bill_line_total !== null &&
                            item.bill_line_total !== ''
                            ? parseFloat(String(item.bill_line_total))
                            : null;

                        let isMismatch = false;
                        let calcExpected = totalInclTax;
                        if (rawBillTotal !== null && !isNaN(rawBillTotal) && rawBillTotal > 0 && qNum > 0 && rNum > 0) {
                          const diffIncl = Math.abs(rawBillTotal - totalInclTax);
                          const diffTaxable = Math.abs(rawBillTotal - totalExclTax);
                          if (diffIncl > 1.0 && diffTaxable > 1.0) {
                            isMismatch = true;
                            calcExpected = diffIncl <= diffTaxable ? totalInclTax : totalExclTax;
                          }
                        }

                        return (
                          <div
                            key={item.id || index}
                            className={`p-3.5 rounded-2xl bg-white border ${item.is_cut_short
                              ? 'border-amber-400 bg-amber-50/20 ring-1 ring-amber-300'
                              : isMismatch
                                ? 'border-amber-400 bg-amber-50/20 ring-1 ring-amber-300'
                                : 'border-slate-200'
                              } shadow-xs space-y-2.5 hover:border-indigo-200 transition-all text-xs`}
                          >
                            {/* CUT / SHORT Warning / Auto-Debit Badge */}
                            {item.is_cut_short && (
                              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs">
                                <div className="flex items-center gap-1.5 font-bold">
                                  <Scissors className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                                  <span>CUT / SHORT — Full Inward + Instant Debit Note Stock Deduction</span>
                                </div>
                                <span className="text-[10px] text-amber-700 font-semibold font-mono hidden sm:inline">
                                  Full bill saved for GSTR-2B; inventory & payables deducted via linked Debit Note
                                </span>
                              </div>
                            )}

                            {/* Math Mismatch Warning Badge if bill_line_total differs */}
                            {isMismatch && !item.is_cut_short && (
                              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[#D97706] text-xs">
                                <div className="flex items-center gap-1.5 font-bold">
                                  <AlertCircle className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                                  <span>Check Math: Bill ₹{rawBillTotal} vs Calc ₹{calcExpected}</span>
                                </div>
                                <span className="text-[10px] text-amber-700 font-medium hidden sm:inline">
                                  Printed bill line total differs from Total Incl. Tax (₹{totalInclTax})
                                </span>
                              </div>
                            )}

                            {/* Row 1: Item Name, HSN Code, Barcode, Cut/Short & Delete */}
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                              <div className="sm:col-span-1 text-[11px] font-bold text-slate-400 font-mono">
                                #{index + 1}
                              </div>

                              <div className="sm:col-span-5">
                                <input
                                  type="text"
                                  value={item.item_name || item.name}
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'item_name', e.target.value)
                                  }
                                  placeholder="Product Name & Specification (e.g. Fortune Oil 1L)"
                                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                />
                              </div>

                              <div className="sm:col-span-2">
                                <div className="relative">
                                  <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
                                  <input
                                    type="text"
                                    value={item.hsn_code || ''}
                                    onChange={(e) =>
                                      updateItem(item.id || '', 'hsn_code', e.target.value)
                                    }
                                    placeholder="HSN/SAC"
                                    maxLength={8}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-7 pr-2 py-1.5 text-xs font-mono text-slate-700 focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                    title="4–8 digit HSN/SAC code"
                                  />
                                </div>
                              </div>

                              <div className="sm:col-span-2">
                                <div className="flex items-center gap-1">
                                  <div className="relative flex-1 min-w-0">
                                    <Barcode className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
                                    <input
                                      type="text"
                                      value={item.barcode || ''}
                                      onChange={(e) =>
                                        updateItem(item.id || '', 'barcode', e.target.value)
                                      }
                                      placeholder="Barcode"
                                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-7 pr-2 py-1.5 text-xs font-mono text-slate-700 focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => openBarcodeScanner(item.id || '')}
                                    className={`p-1.5 rounded-xl border transition-colors shrink-0 ${
                                      item.item_id || item.product_id
                                        ? 'bg-teal-50 border-teal-300 text-[#0D9488] hover:bg-teal-100'
                                        : 'bg-indigo-50 border-indigo-200 text-[#4338CA] hover:bg-indigo-100'
                                    }`}
                                    title="Scan physical product barcode to match this bill row"
                                    aria-label="Scan barcode for this item row"
                                  >
                                    <Camera className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              <div className="sm:col-span-2 text-right flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateItem(item.id || '', 'is_cut_short', !item.is_cut_short)
                                  }
                                  className={`px-2 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-all ${item.is_cut_short
                                    ? 'bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs'
                                    : 'bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-800 border border-slate-200'
                                    }`}
                                  title={
                                    item.is_cut_short
                                      ? 'Marked as Cut / Short (Click to unmark)'
                                      : 'Mark as Cut / Short Delivered (Auto Debit Note on Save)'
                                  }
                                >
                                  <Scissors className="w-3 h-3" />
                                  <span>{item.is_cut_short ? 'Cut' : 'Cut / Short'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleDeleteItem(item.id || '')}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                  title="Delete Item"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            {/* Row 2: Category, Sub-Category & Unit Selection (+ Box/Case Unit Conversion if non-pcs) */}
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center pt-1 border-t border-slate-100">
                              <div className={isNonPcs ? "sm:col-span-4" : "sm:col-span-5"}>
                                <label className="block text-[9px] font-bold uppercase text-slate-900 mb-0.5">
                                  Category
                                </label>
                                <select
                                  value={item.category || ''}
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'category', e.target.value)
                                  }
                                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-medium focus:outline-none focus:border-[#4338CA]"
                                >
                                  <option value="">Select Category</option>
                                  {storeCategories.map((cat) => (
                                    <option key={cat} value={cat}>
                                      {cat}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className={isNonPcs ? "sm:col-span-4" : "sm:col-span-5"}>
                                <label className="block text-[9px] font-bold uppercase text-slate-900 mb-0.5">
                                  Sub-Category
                                </label>
                                <select
                                  value={item.sub_category || ''}
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'sub_category', e.target.value)
                                  }
                                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-medium focus:outline-none focus:border-[#4338CA]"
                                >
                                  <option value="">Select Sub-Category</option>
                                  {availableSubCats.map((sub) => (
                                    <option key={sub} value={sub}>
                                      {sub}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className={isNonPcs ? "sm:col-span-2" : "sm:col-span-2"}>
                                <label className="block text-[9px] font-bold uppercase text-slate-900 mb-0.5">
                                  Unit
                                </label>
                                <select
                                  value={item.unit || 'pcs'}
                                  onChange={(e) => updateItem(item.id || '', 'unit', e.target.value)}
                                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700 text-center focus:outline-none font-semibold"
                                >
                                  <option value="pcs">pcs</option>
                                  <option value="box">box</option>
                                  <option value="case">case</option>
                                  <option value="pack">pack</option>
                                  <option value="jar">jar</option>
                                  <option value="dozen">dozen</option>
                                  <option value="ctn">ctn</option>
                                  <option value="kg">kg</option>
                                  <option value="ltr">ltr</option>
                                  <option value="gm">gm</option>
                                </select>
                              </div>

                              {/* PCS / BOX & Sell in Pcs toggle when unit is non-pcs */}
                              {isNonPcs && (
                                <div className="sm:col-span-2 flex items-center gap-2">
                                  <div className="flex-1">
                                    <label className="block text-[9px] font-bold uppercase text-slate-900 mb-0.5" title="Number of individual pieces inside 1 box/case/pack">
                                      Pcs / {item.unit || 'Box'}
                                    </label>
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      value={
                                        item.pcs_per_box !== undefined && item.pcs_per_box !== null
                                          ? String(item.pcs_per_box)
                                          : ''
                                      }
                                      onChange={(e) => updateItem(item.id || '', 'pcs_per_box', e.target.value)}
                                      placeholder="1"
                                      className="w-full text-center bg-indigo-50/50 border border-indigo-200 rounded-lg py-1 text-xs text-[#4338CA] font-bold focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                      title="Pieces per box"
                                    />
                                  </div>
                                  <div className="pt-3">
                                    <label
                                      className="flex items-center gap-1 cursor-pointer select-none text-[10px] font-bold text-slate-900 hover:text-slate-950"
                                      title="Inward and sell in individual pieces (pcs)"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={item.sell_in_pcs ?? (Number(item.pcs_per_box) > 1)}
                                        onChange={(e) => updateItem(item.id || '', 'sell_in_pcs', e.target.checked)}
                                        className="rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA] w-3.5 h-3.5 cursor-pointer"
                                      />
                                      <span>Sell Pcs</span>
                                    </label>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Row 3: Pricing, GST & Auto-Sync Commercials */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-12 gap-2 items-end pt-1 border-t border-slate-100 font-mono">
                              {/* Qty */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  Qty
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    item.quantity !== undefined && item.quantity !== null
                                      ? item.quantity
                                      : (item.qty !== undefined && item.qty !== null ? item.qty : '')
                                  }
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'quantity', e.target.value)
                                  }
                                  placeholder=""
                                  className="w-full text-center bg-slate-50 border border-slate-200 rounded-lg py-1 text-xs text-slate-900 font-bold focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                />
                              </div>

                              {/* Free Qty */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  Free Qty
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    item.free_qty !== undefined && item.free_qty !== null
                                      ? item.free_qty
                                      : ''
                                  }
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'free_qty', e.target.value)
                                  }
                                  placeholder="0"
                                  title={freeQtyNum > 0 ? `Free Scheme Quantity: +${freeQtyNum} free units` : 'Free Scheme Quantity (e.g. 108+12)'}
                                  className="w-full text-center bg-slate-50 border border-slate-200 rounded-lg py-1 text-xs text-[#0D9488] font-bold focus:bg-white focus:outline-none focus:border-[#0D9488]"
                                />
                              </div>

                              {/* Buy Rate (Excl Tax) */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  Buy Excl. Tax (₹)
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    item.price_without_tax !== undefined && item.price_without_tax !== null
                                      ? item.price_without_tax
                                      : (item.purchase_price !== undefined && item.purchase_price !== null
                                        ? item.purchase_price
                                        : '')
                                  }
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'price_without_tax', e.target.value)
                                  }
                                  placeholder=""
                                  className="w-full text-right bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                />
                              </div>

                              {/* Discount (₹) */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  Disc (₹)
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    item.discount !== undefined && item.discount !== null
                                      ? item.discount
                                      : ''
                                  }
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'discount', e.target.value)
                                  }
                                  placeholder=""
                                  className="w-full text-right bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                />
                              </div>

                              {/* Discount % */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  Disc %
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    item.discount_percent !== undefined && item.discount_percent !== null
                                      ? item.discount_percent
                                      : ''
                                  }
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'discount_percent', e.target.value)
                                  }
                                  placeholder=""
                                  className="w-full text-right bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                />
                              </div>

                              {/* GST % */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  GST %
                                </label>
                                <select
                                  value={item.gst_rate}
                                  onChange={(e) =>
                                    updateItem(
                                      item.id || '',
                                      'gst_rate',
                                      parseInt(e.target.value) || 0
                                    )
                                  }
                                  className="w-full text-center bg-slate-50 border border-slate-200 rounded-lg py-1 text-xs text-slate-800 font-semibold focus:outline-none"
                                >
                                  <option value={0}>0%</option>
                                  <option value={5}>5%</option>
                                  <option value={12}>12%</option>
                                  <option value={18}>18%</option>
                                  <option value={28}>28%</option>
                                </select>
                              </div>

                              {/* GST Amt (₹) Readout & CGST/SGST Split */}
                              <div>
                                <label
                                  className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5"
                                  title="GST Rupee Amount and Tax Split"
                                >
                                  GST Amt (₹)
                                </label>
                                <div
                                  className="w-full text-right bg-slate-50 border border-slate-200 rounded-lg px-2 py-0.5 font-mono"
                                  title={
                                    isInterState
                                      ? `IGST ${gstNum}%: ₹${lineTaxAmt.toFixed(2)}`
                                      : `CGST ${halfGstRate}%: ₹${halfTaxAmt.toFixed(2)} | SGST ${halfGstRate}%: ₹${halfTaxAmt.toFixed(2)}`
                                  }
                                >
                                  <div className="font-bold text-slate-900 text-xs">
                                    ₹{lineTaxAmt.toFixed(2)}
                                  </div>
                                  <div className="text-[9px] font-sans font-semibold text-slate-700 truncate leading-none mt-0.5">
                                    {isInterState
                                      ? `IGST ${gstNum}%`
                                      : `C:${halfGstRate}% S:${halfGstRate}%`}
                                  </div>
                                </div>
                              </div>

                              {/* Buy Rate (Incl Tax) */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  Buy Incl. Tax (₹)
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    item.price_after_tax !== undefined && item.price_after_tax !== null && item.price_after_tax !== ''
                                      ? String(item.price_after_tax)
                                      : (effectiveUnitInclTax > 0 ? String(effectiveUnitInclTax) : '')
                                  }
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'price_after_tax', e.target.value)
                                  }
                                  placeholder=""
                                  title={
                                    freeQtyNum > 0
                                      ? `Effective Landing Cost: ₹${effectiveUnitInclTax} (factoring in ${freeQtyNum} free units)`
                                      : `Buy Rate Incl. Tax: ₹${effectiveUnitInclTax}`
                                  }
                                  className="w-full text-right bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-[#0D9488] font-bold focus:bg-white focus:outline-none focus:border-[#0D9488]"
                                />
                              </div>

                              {/* MRP / Sell */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  MRP / Sell (₹)
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={item.mrp !== null && item.mrp !== undefined ? item.mrp : ''}
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'mrp', e.target.value)
                                  }
                                  placeholder=""
                                  className="w-full text-right bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-[#4338CA] font-bold focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                />
                              </div>

                              {/* Total Excl. Tax (₹) */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  Total Excl. (₹)
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    item.amount !== undefined && item.amount !== null
                                      ? item.amount
                                      : (item.total_amount !== undefined && item.total_amount !== null
                                        ? item.total_amount
                                        : '')
                                  }
                                  onChange={(e) =>
                                    updateItem(item.id || '', 'amount', e.target.value)
                                  }
                                  placeholder=""
                                  className="w-full text-right bg-slate-100 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-900 font-bold focus:bg-white focus:outline-none focus:border-[#4338CA]"
                                />
                              </div>

                              {/* Total Incl. Tax (₹) */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  Total Incl. (₹)
                                </label>
                                <input
                                  type="text"
                                  readOnly
                                  value={totalInclTax > 0 ? totalInclTax.toFixed(2) : ''}
                                  placeholder="—"
                                  className="w-full text-right bg-slate-100 border border-slate-200 rounded-lg px-2 py-1 text-xs text-[#0D9488] font-bold focus:outline-none cursor-default"
                                />
                              </div>

                              {/* Margin % */}
                              <div>
                                <label className="block text-[9px] font-bold uppercase font-sans text-slate-900 mb-0.5">
                                  Margin %
                                </label>
                                <input
                                  type="text"
                                  readOnly
                                  value={marginPct !== null ? `${marginPct}%` : ''}
                                  placeholder="—"
                                  className={`w-full text-center border rounded-lg px-2 py-1 text-xs font-bold focus:outline-none cursor-default ${marginPct === null
                                    ? 'bg-slate-50 border-slate-200 text-slate-400'
                                    : marginPct >= 0
                                      ? 'bg-teal-50/60 border-teal-200 text-[#0D9488]'
                                      : 'bg-rose-50 border-rose-200 text-rose-600'
                                    }`}
                                  title={
                                    marginPct !== null
                                      ? `Margin: ${marginPct}% (Net Landing Cost: ₹${effectiveUnitInclTax.toFixed(2)}, MRP: ₹${mrpNum.toFixed(2)})`
                                      : 'Enter MRP to calculate margin %'
                                  }
                                />
                              </div>
                            </div>

                            {/* Box-to-Pieces Conversion Live Preview Strip */}
                            {isSellingInPcs && pcsPerBox > 1 && (
                              <div className="mt-2.5 px-3 py-2 rounded-xl bg-indigo-50/50 border border-indigo-100 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-1.5 py-0.5 rounded-md bg-[#4338CA] text-white text-[10px] font-bold font-sans tracking-wide">
                                    1 {String(item.unit || 'BOX').toUpperCase()} = {pcsPerBox} PCS
                                  </span>
                                  <span className="text-slate-600 font-medium font-sans">
                                    Stock Inward: <strong className="text-slate-900 font-mono font-bold">{totalInwardPieces} pcs</strong>
                                    {freeQtyNum > 0 && (
                                      <span className="text-[#0D9488] font-semibold text-[11px] ml-1">
                                        ({qNum * pcsPerBox} paid + {freeQtyNum * pcsPerBox} free)
                                      </span>
                                    )}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-3">
                                  <div className="text-slate-600 font-sans">
                                    Cost/Pc: <strong className="text-[#0D9488] font-mono font-bold">₹{landingCostPerPiece.toFixed(2)}</strong>
                                  </div>

                                  <div className="flex items-center gap-1.5 font-sans">
                                    <span className="text-slate-600 text-[11px] font-semibold">Sell/Pc:</span>
                                    <div className="relative">
                                      <span className="absolute left-1.5 top-1 text-[10px] text-slate-400 font-mono">₹</span>
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        value={
                                          item.piece_selling_price !== undefined && item.piece_selling_price !== null
                                            ? String(item.piece_selling_price)
                                            : (defaultSellPerPiece > 0 ? defaultSellPerPiece.toFixed(2) : '')
                                        }
                                        onChange={(e) => updateItem(item.id || '', 'piece_selling_price', e.target.value)}
                                        placeholder={defaultSellPerPiece > 0 ? defaultSellPerPiece.toFixed(2) : '0.00'}
                                        className="w-20 text-right bg-white border border-indigo-200 rounded-lg pl-4 pr-1.5 py-0.5 text-xs text-[#4338CA] font-mono font-bold focus:outline-none focus:border-[#4338CA]"
                                        title="Override retail selling price per piece"
                                      />
                                    </div>
                                    {pieceMarginPct !== null && (
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${pieceMarginPct >= 0
                                          ? 'bg-teal-50 border border-teal-200 text-[#0D9488]'
                                          : 'bg-rose-50 border border-rose-200 text-rose-600'
                                          }`}
                                        title={`Per-piece margin: ${pieceMarginPct}% (Cost: ₹${landingCostPerPiece.toFixed(2)}, Sell: ₹${effectiveSellPerPiece.toFixed(2)})`}
                                      >
                                        {pieceMarginPct}% margin
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live Totals & GST Slabs Summary Breakdown */}
                {items.length > 0 && (
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 font-mono text-xs">
                    {/* GST Slab Badges Breakdown */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                      <div className="flex items-center gap-1.5 font-sans font-bold text-slate-900">
                        <Receipt className="w-3.5 h-3.5 text-[#0D9488]" />
                        <span>GST % Breakdown:</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {gstBreakdown.map((slab) => {
                          const halfTax = Math.round((slab.tax / 2) * 100) / 100;
                          const halfRate = slab.rate / 2;
                          return (
                            <span
                              key={slab.rate}
                              className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${slab.tax > 0
                                ? 'bg-teal-50 border-teal-200 text-slate-900'
                                : 'bg-white border-slate-200 text-slate-400'
                                }`}
                            >
                              <span className="text-[#0D9488] font-black">{slab.rate}%:</span>{' '}
                              <span>₹{slab.tax.toFixed(2)}</span>
                              {slab.tax > 0 && (
                                <span className="text-[10px] text-slate-700 font-semibold ml-1.5">
                                  {isInterState ? (
                                    `(IGST: ₹${slab.tax.toFixed(2)})`
                                  ) : (
                                    `(CGST ${halfRate}%: ₹${halfTax.toFixed(2)} + SGST ${halfRate}%: ₹${halfTax.toFixed(2)})`
                                  )}
                                </span>
                              )}
                              {slab.taxable > 0 && (
                                <span className="text-[10px] text-slate-500 font-normal ml-1">
                                  (on ₹{slab.taxable})
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {/* Whole-Bill Cash Discount & Round Off Controls Strip */}
                    <div className="p-3.5 bg-slate-50/80 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                      {/* Cash Discount */}
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-900 uppercase tracking-wider">
                          Cash Discount:
                        </span>
                        <div className="flex items-center bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                          <button
                            type="button"
                            onClick={() => {
                              setCashDiscountMode('%');
                              if (cashDiscountAmount) {
                                const gross = totalAmountWithTax;
                                if (gross > 0) {
                                  setCashDiscountPercent(((Number(cashDiscountAmount) / gross) * 100).toFixed(2));
                                }
                              }
                            }}
                            className={`px-2.5 py-1 text-xs font-bold transition-colors ${cashDiscountMode === '%'
                              ? 'bg-[#4338CA] text-white'
                              : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                              }`}
                          >
                            %
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCashDiscountMode('₹');
                              if (cashDiscountPercent) {
                                const gross = totalAmountWithTax;
                                setCashDiscountAmount(((gross * Number(cashDiscountPercent)) / 100).toFixed(2));
                              }
                            }}
                            className={`px-2.5 py-1 text-xs font-bold transition-colors ${cashDiscountMode === '₹'
                              ? 'bg-[#4338CA] text-white'
                              : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                              }`}
                          >
                            ₹
                          </button>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={cashDiscountMode === '%' ? cashDiscountPercent : cashDiscountAmount}
                            onChange={(e) => {
                              const val = sanitizeDecimalInput(e.target.value);
                              if (cashDiscountMode === '%') {
                                setCashDiscountPercent(val);
                                const gross = totalAmountWithTax;
                                const amt = val ? (gross * Number(val)) / 100 : 0;
                                setCashDiscountAmount(amt > 0 ? amt.toFixed(2) : '');
                              } else {
                                setCashDiscountAmount(val);
                                const gross = totalAmountWithTax;
                                const pct = val && gross > 0 ? (Number(val) / gross) * 100 : 0;
                                setCashDiscountPercent(pct > 0 ? pct.toFixed(2) : '');
                              }
                            }}
                            placeholder="0.00"
                            className="w-20 px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-none text-right"
                          />
                        </div>
                        {computedCashDiscountAmount > 0 && (
                          <span className="text-xs font-mono font-bold text-[#0D9488]">
                            -₹{computedCashDiscountAmount.toFixed(2)}
                          </span>
                        )}
                      </div>

                      {/* Round Off */}
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-900 uppercase tracking-wider">
                          Round Off (₹):
                        </span>
                        <div className="flex items-center bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={roundOff}
                            onChange={(e) => {
                              const val = e.target.value.replace(/[^0-9.-]/g, '');
                              setRoundOff(val);
                            }}
                            placeholder="0.00"
                            className="w-20 px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-none text-right"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const autoRo = Math.round(rawAfterCashDiscount) - rawAfterCashDiscount;
                              setRoundOff(autoRo.toFixed(2));
                            }}
                            className="px-2.5 py-1 text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border-l border-slate-200 transition-colors"
                            title="Auto round off to nearest integer ₹"
                          >
                            Auto
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Primary Financial Totals Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center sm:text-left">
                      <div>
                        <span className="text-[10px] uppercase font-sans text-slate-900 font-semibold block">
                          Total Units
                        </span>
                        <span className="font-bold text-slate-900 text-sm">
                          {totalUnits} units
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] uppercase font-sans text-slate-900 font-semibold block">
                          Total Without Tax
                        </span>
                        <span className="font-bold text-slate-900 text-sm">
                          ₹{totalAmountWithoutTax.toFixed(2)}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] uppercase font-sans text-slate-900 font-semibold block">
                          Total Tax (GST)
                        </span>
                        <span className="font-bold text-[#0D9488] text-sm block">
                          +₹{totalTaxAmount.toFixed(2)}
                        </span>
                        {totalTaxAmount > 0 && (
                          <span className="text-[10px] font-mono text-slate-800 font-semibold block mt-0.5">
                            {isInterState
                              ? `IGST: ₹${totalTaxAmount.toFixed(2)}`
                              : `CGST: ₹${(totalTaxAmount / 2).toFixed(2)} | SGST: ₹${(totalTaxAmount / 2).toFixed(2)}`}
                          </span>
                        )}
                      </div>

                      <div>
                        <span className="text-[10px] uppercase font-sans text-slate-900 font-semibold block">
                          Adjustments
                        </span>
                        <span className="font-bold text-slate-700 text-xs font-mono">
                          {computedCashDiscountAmount > 0 && <span className="text-[#0D9488] block">-₹{computedCashDiscountAmount.toFixed(2)} CD</span>}
                          {roundOffAmount !== 0 && (
                            <span className="text-slate-500 block">
                              {roundOffAmount > 0 ? `+₹${roundOffAmount.toFixed(2)}` : `-₹${Math.abs(roundOffAmount).toFixed(2)}`} RO
                            </span>
                          )}
                          {computedCashDiscountAmount === 0 && roundOffAmount === 0 && <span className="text-slate-400">₹0.00</span>}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] uppercase font-sans text-slate-900 font-semibold block">
                          Grand Total
                        </span>
                        <span className="font-black text-[#4338CA] text-base">
                          ₹{finalGrandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Invoice Comment & Auto-Debit Note Preview Card (Whenever >= 1 item is marked Cut / Short) */}
                {cutSummary && (
                  <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-300 space-y-3 font-sans text-xs shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-amber-200">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-900 shrink-0">
                          <Scissors className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                            <span>⚡ Cut / Short Delivery Detected — Instant Auto-Debit Note Workflow</span>
                          </h4>
                          <p className="text-[11px] text-slate-600">
                            {cutSummary.count} item{cutSummary.count > 1 ? 's' : ''} marked as Cut / Short. Full purchase will be saved, followed by an immediate debit note stock deduction.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="px-2.5 py-1 rounded-xl bg-white border border-amber-200 text-slate-700 text-xs font-mono">
                          Taxable: <strong className="text-slate-900">₹{cutSummary.taxable.toFixed(2)}</strong>
                        </div>
                        <div className="px-2.5 py-1 rounded-xl bg-white border border-amber-200 text-slate-700 text-xs font-mono">
                          GST: <strong className="text-[#0D9488]">₹{cutSummary.gst.toFixed(2)}</strong>
                        </div>
                        <div className="px-2.5 py-1 rounded-xl bg-white border border-amber-200 text-slate-700 text-xs font-mono font-bold">
                          Debit Note Total: <strong className="text-rose-600">-₹{cutSummary.total.toFixed(2)}</strong>
                        </div>
                        <div className="px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-[#4338CA] text-xs font-mono font-bold">
                          Stock Deducted: {cutSummary.unitsDeducted} units
                        </div>
                      </div>
                    </div>

                    {/* Editable Bill Comment / Remark */}
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-900 mb-1">
                        Invoice Comment / Claim Remark (Stored on Bill & Printed on Debit Note):
                      </label>
                      <textarea
                        rows={2}
                        value={billRemarks}
                        onChange={(e) => {
                          setBillRemarks(e.target.value);
                          setIsAutoRemarkEdited(true);
                        }}
                        placeholder="e.g. Cut / short delivered on invoice: Amul Cheese (2 Pcs) — ₹266.22 incl. GST"
                        className="w-full bg-white border border-amber-300 rounded-xl p-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA]"
                      />
                      <p className="text-[10px] text-slate-500 mt-1">
                        Full inward stock is booked for GSTR-2B compliance, and {cutSummary.unitsDeducted} cut units are immediately deducted to keep physical stock and vendor balance 100% accurate.
                      </p>
                    </div>
                  </div>
                )}

                {/* Commit Stock Action Button: Primary #4338CA */}
                <div className="flex flex-col sm:flex-row items-center gap-3">
                  {editingBillId && (
                    <button
                      type="button"
                      onClick={handleCancelEditBill}
                      className="w-full sm:w-auto py-3.5 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider transition-colors border border-slate-200 shrink-0"
                    >
                      Cancel Edit
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveToStoreStock}
                    disabled={isSavingStock || items.length === 0}
                    className="w-full flex-1 py-3.5 px-4 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-md hover:shadow-lg disabled:opacity-50"
                  >
                    {isSavingStock ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Synchronizing Suppliers & Product Master...</span>
                      </>
                    ) : (
                      <>
                        <PackageCheck className="w-4 h-4" />
                        <span>
                          {editingBillId
                            ? `Update Purchase Bill #${billNumber || editingBillId} (${items.length} Items)`
                            : `+ Inward to Product Master & Save Bill (${items.length} Items)`}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* HUB TAB 2: INVOICES LEDGER */}
        {hubTab === 'ledger' && (
          <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[#4338CA]" />
                    <span>Invoices Ledger</span>
                  </h3>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-bold bg-indigo-50 text-[#4338CA] border border-indigo-200">
                    {savedBills.length} {savedBills.length === 1 ? 'invoice' : 'invoices'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Audit trail of inward wholesale invoices, attached documents, and verified stock entries
                </p>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setHubTab('new-purchase')}
                  className="px-3 py-1.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Inward New Bill</span>
                </button>
                <button
                  type="button"
                  onClick={fetchSavedBills}
                  className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors"
                  title="Refresh invoices"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingSavedBills ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Search Filter Strip */}
            <div className="w-full max-w-full flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={ledgerSearchQuery}
                  onChange={(e) => setLedgerSearchQuery(e.target.value)}
                  placeholder="Search ledger by supplier name, invoice #, or GSTIN..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                />
              </div>
              {ledgerSearchQuery && (
                <button
                  type="button"
                  onClick={() => setLedgerSearchQuery('')}
                  className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-900 font-semibold"
                >
                  Clear filter
                </button>
              )}
            </div>

            {/* Table or Empty State */}
            {savedBills.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] mx-auto">
                  <FileText className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-[#0F172A]">No Inward Invoices Recorded Yet</h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Scan or upload your first distributor invoice to create an entry in the ledger.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHubTab('new-purchase')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4338CA] text-white text-xs font-bold shadow-2xs hover:bg-[#3730A3]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Inward First Bill</span>
                </button>
              </div>
            ) : (
              <div className="w-full max-w-full overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-[10px] uppercase font-bold text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-3">Date</th>
                      <th className="py-3 px-3">Invoice #</th>
                      <th className="py-3 px-3">Supplier / Vendor</th>
                      <th className="py-3 px-3">GSTIN</th>
                      <th className="py-3 px-3 text-center">Items</th>
                      <th className="py-3 px-3 text-right">Taxable</th>
                      <th className="py-3 px-3 text-right">GST</th>
                      <th className="py-3 px-3 text-right">Grand Total</th>
                      <th className="py-3 px-3 text-center">Payment Status</th>
                      <th className="py-3 px-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {savedBills
                      .filter((bill) => {
                        if (!ledgerSearchQuery.trim()) return true;
                        const q = ledgerSearchQuery.toLowerCase();
                        return (
                          (bill.supplier_name || '').toLowerCase().includes(q) ||
                          (bill.bill_number || (bill as any).invoice_number || '').toLowerCase().includes(q) ||
                          (bill.supplier_gstin || (bill as any).gstin || '').toLowerCase().includes(q)
                        );
                      })
                      .map((bill) => {
                        const invoiceNum = bill.bill_number || (bill as any).invoice_number || '—';
                        const vendorName = bill.supplier_name || (bill as any).seller_name || 'Vendor';
                        const gstinVal = bill.supplier_gstin || (bill as any).gstin || '';
                        const itemsCount = bill.total_items || (bill.items_json || []).length || 0;
                        const grandTotalVal = Number(bill.grand_total ?? (bill as any).total_amount ?? 0);
                        const gstVal = Number(bill.total_gst ?? (bill as any).tax_amount ?? 0);
                        const taxableVal = Number(bill.subtotal ?? (grandTotalVal - gstVal));

                        // Calculate live payment status from vendor_payments or bill.paid_amount
                        const billPayments = payments.filter((p) => p.purchase_bill_id === bill.id);
                        const sumPayments = billPayments.reduce((acc, p) => acc + Number(p.amount || 0), 0);
                        const paidAmt = Number(bill.paid_amount || 0) || sumPayments;
                        const linkedDn = debitNotes.find(
                          (dn) =>
                            dn.purchase_bill_id === bill.id ||
                            (bill.linked_debit_note_id && dn.id === bill.linked_debit_note_id) ||
                            (dn.invoiceNumber && dn.invoiceNumber === bill.bill_number)
                        );
                        const dnAmt = Number(linkedDn?.total_amount ?? linkedDn?.amount ?? bill.short_claim_amount ?? 0);
                        const balanceDue = Math.max(0, grandTotalVal - paidAmt - dnAmt);
                        const isPaid =
                          (paidAmt + dnAmt >= grandTotalVal && grandTotalVal > 0) ||
                          bill.payment_status === 'paid';
                        const isPartial = !isPaid && (paidAmt > 0 || bill.payment_status === 'partial');

                        return (
                          <tr
                            key={bill.id || bill.created_at}
                            onClick={() => handleOpenBillDetails(bill)}
                            className="hover:bg-indigo-50/30 cursor-pointer transition-colors group"
                          >
                            <td className="py-3 px-3 font-mono text-slate-700 text-[11px] whitespace-nowrap">
                              {bill.bill_date || (bill as any).invoice_date || bill.created_at?.slice(0, 10)}
                            </td>
                            <td className="py-3 px-3 font-mono text-[11px] whitespace-nowrap">
                              <span className="font-bold text-[#4338CA] block">{invoiceNum}</span>
                              {(Number(bill.short_claim_amount || 0) > 0 ||
                                bill.linked_debit_note_id ||
                                (bill.remarks && bill.remarks.toLowerCase().includes('cut'))) && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-300 text-[9px] font-bold mt-0.5">
                                    <Scissors className="w-2.5 h-2.5 text-amber-700" />
                                    <span>Short Claim • DN</span>
                                    {Number(bill.short_claim_amount || 0) > 0 && (
                                      <span className="font-mono text-rose-600 font-bold">
                                        (-₹{Number(bill.short_claim_amount).toFixed(2)})
                                      </span>
                                    )}
                                  </span>
                                )}
                            </td>
                            <td className="py-3 px-3">
                              <span className="font-bold text-[#0F172A] block">
                                {vendorName}
                              </span>
                              {bill.supplier_address && (
                                <span className="text-[10px] text-slate-400 truncate max-w-[200px] block">
                                  {bill.supplier_address}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono text-slate-600 text-[11px]">
                              {gstinVal ? (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold border border-slate-200">
                                  {gstinVal}
                                </span>
                              ) : (
                                <span className="text-slate-400 italic text-[11px]">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <span className="inline-block font-mono font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px]">
                                {itemsCount} items
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-slate-700">
                              ₹{taxableVal.toFixed(2)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-semibold text-[#0D9488]">
                              +₹{gstVal.toFixed(2)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-black text-[#0F172A] text-[13px]">
                              ₹{grandTotalVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            {/* Payment Status Column */}
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              {isPaid ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-[#0D9488] border border-teal-200 font-mono">
                                  <CheckCircle2 className="w-3 h-3 text-[#0D9488]" />
                                  <span>Paid{bill.paid_date ? ` on ${bill.paid_date}` : ''}</span>
                                </span>
                              ) : isPartial ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 font-mono">
                                  <span>Paid ₹{paidAmt.toFixed(0)} • Bal ₹{balanceDue.toFixed(0)}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 font-mono">
                                  <span>Unpaid (₹{grandTotalVal.toFixed(0)})</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                {!isPaid && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openRecordPaymentModalForBill(bill);
                                    }}
                                    className="px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#0D9488] font-bold text-xs inline-flex items-center gap-1 transition-colors border border-teal-200"
                                    title="Record Payment for this Bill"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    <span>Pay</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenBillDetails(bill);
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs inline-flex items-center gap-1 transition-colors border border-slate-200"
                                  title="View Bill Details"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>View</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleEditBill(bill);
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] font-bold text-xs inline-flex items-center gap-1 transition-colors border border-indigo-200"
                                  title="Edit Inward Bill"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteBill(bill);
                                  }}
                                  className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-nivo-rose font-bold text-xs inline-flex items-center transition-colors border border-rose-200"
                                  title="Delete Bill"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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
        )}

        {/* HUB TAB 3: VENDORS DIRECTORY */}
        {hubTab === 'vendors' && (
          <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-[#4338CA]" />
                    <span>Vendors Directory</span>
                  </h3>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-bold bg-teal-50 text-[#0D9488] border border-teal-200">
                    {suppliersList.length} verified
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Distributors, FMCG companies, and local stockists synchronized from your inward bills
                </p>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={openAddSupplierModal}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-[#4338CA] border border-[#4338CA]/30 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Vendor</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHubTab('new-purchase')}
                  className="px-3 py-1.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Inward Bill from Vendor</span>
                </button>
                <button
                  type="button"
                  onClick={fetchSuppliers}
                  className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors"
                  title="Refresh vendors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingSuppliers ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Search Filter Strip */}
            <div className="w-full max-w-full flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={vendorSearchQuery}
                  onChange={(e) => setVendorSearchQuery(e.target.value)}
                  placeholder="Search vendors by name, GSTIN, phone, or address..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                />
              </div>
              {vendorSearchQuery && (
                <button
                  type="button"
                  onClick={() => setVendorSearchQuery('')}
                  className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-900 font-semibold"
                >
                  Clear filter
                </button>
              )}
            </div>

            {/* Vendors Table or Empty State */}
            {suppliersList.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-[#0D9488] mx-auto">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-[#0F172A]">No Vendors Registered Yet</h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Vendors are automatically created and updated whenever you scan or inward a wholesale bill.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHubTab('new-purchase')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4338CA] text-white text-xs font-bold shadow-2xs hover:bg-[#3730A3]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Inward First Bill</span>
                </button>
              </div>
            ) : (
              <div className="w-full max-w-full overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-[10px] uppercase font-semibold text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Vendor / Wholesaler</th>
                      <th className="py-2.5 px-3">GSTIN & Licensing</th>
                      <th className="py-2.5 px-3">Bank Details</th>
                      <th className="py-2.5 px-3">Contact & Address</th>
                      <th className="py-2.5 px-3">Outstanding Balance</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suppliersList
                      .filter((s) => {
                        if (!vendorSearchQuery.trim()) return true;
                        const q = vendorSearchQuery.toLowerCase();
                        return (
                          (s.name || '').toLowerCase().includes(q) ||
                          (s.gstin || '').toLowerCase().includes(q) ||
                          (s.phone || s.contact || '').toLowerCase().includes(q) ||
                          (s.email || '').toLowerCase().includes(q) ||
                          (s.address || '').toLowerCase().includes(q) ||
                          (s.bank_name || '').toLowerCase().includes(q) ||
                          (s.account_number || '').toLowerCase().includes(q) ||
                          (s.ifsc_code || '').toLowerCase().includes(q) ||
                          (s.branch_name || s.bank_branch || '').toLowerCase().includes(q) ||
                          (s.upi_id || '').toLowerCase().includes(q)
                        );
                      })
                      .map((supplier) => {
                        const vendorBills = savedBills.filter(
                          (b) =>
                            (supplier.id && b.supplier_id === supplier.id) ||
                            b.supplier_name?.toLowerCase() === supplier.name?.toLowerCase()
                        );
                        const totalBilled = vendorBills.reduce(
                          (acc, b) => acc + Number(b.grand_total || 0),
                          0
                        );
                        const vendorPaymentsList = payments.filter(
                          (p) =>
                            (supplier.id && p.supplier_id === supplier.id) ||
                            p.supplier_name?.toLowerCase() === supplier.name?.toLowerCase()
                        );
                        const totalPaidFromPayments = vendorPaymentsList.reduce(
                          (acc, p) => acc + Number(p.amount || 0),
                          0
                        );
                        const totalPaidFromBills = vendorBills.reduce(
                          (acc, b) => acc + Number(b.paid_amount || 0),
                          0
                        );
                        const totalPaid = Math.max(totalPaidFromPayments, totalPaidFromBills);
                        const vendorDebitNotesList = debitNotes.filter(
                          (dn) =>
                            (supplier.id && dn.supplier_id === supplier.id) ||
                            (dn.supplierName && dn.supplierName.toLowerCase() === supplier.name.toLowerCase()) ||
                            (dn.supplier_name && dn.supplier_name.toLowerCase() === supplier.name.toLowerCase())
                        );
                        const totalDebitNotesAmt = vendorDebitNotesList.reduce(
                          (acc, dn) => acc + Number(dn.total_amount || dn.amount || 0),
                          0
                        );
                        const outstandingDue = Math.max(
                          0,
                          Math.round((totalBilled - totalPaid - totalDebitNotesAmt) * 100) / 100
                        );

                        return (
                          <tr key={supplier.id || supplier.name} className="hover:bg-slate-50/60">
                            <td className="py-2.5 px-3">
                              <span className="font-bold text-[#0F172A] block">
                                {supplier.name}
                              </span>
                              {supplier.email && (
                                <span className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
                                  <Mail className="w-2.5 h-2.5" />
                                  {supplier.email}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {supplier.gstin ? (
                                <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-[#0D9488] font-mono font-semibold text-[11px] block w-fit">
                                  {supplier.gstin}
                                </span>
                              ) : (
                                <span className="text-slate-400 text-[10px] block">Unregistered</span>
                              )}
                              {supplier.fssai && (
                                <span className="text-[10px] font-mono text-slate-500 mt-1 block">
                                  FSSAI: {supplier.fssai}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {(() => {
                                const bankName = supplier.bank_name?.trim();
                                const accountNo = supplier.account_number?.trim();
                                const ifsc = supplier.ifsc_code?.trim();
                                const branchName = (supplier.branch_name || supplier.bank_branch)?.trim();
                                const upiId = supplier.upi_id?.trim();
                                const hasAnyBank = Boolean(bankName || accountNo || ifsc || branchName || upiId);
                                if (!hasAnyBank) {
                                  return <span className="text-slate-400 text-[10px]">No bank saved</span>;
                                }
                                return (
                                  <div className="space-y-0.5">
                                    {(bankName || accountNo || ifsc || branchName) && (
                                      <span className="text-xs font-semibold text-slate-800 block">
                                        {bankName || 'Bank Account'}
                                      </span>
                                    )}
                                    {(accountNo || ifsc || branchName) && (
                                      <span className="text-[11px] font-mono text-slate-600 block">
                                        {[
                                          accountNo ? `A/C: ${accountNo}` : null,
                                          ifsc ? `IFSC: ${ifsc}` : null,
                                          branchName || null,
                                        ]
                                          .filter(Boolean)
                                          .join(' • ')}
                                      </span>
                                    )}
                                    {upiId && (
                                      <span className="text-[11px] font-medium text-teal-700 block">
                                        UPI: {upiId}
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-mono text-slate-700 text-xs">
                                {supplier.phone || supplier.contact || '—'}
                              </div>
                              {supplier.address && (
                                <div className="text-[11px] text-slate-500 max-w-xs truncate mt-0.5">
                                  {supplier.address}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {totalBilled === 0 ? (
                                <span className="text-slate-400 text-[11px] font-mono">No bills</span>
                              ) : outstandingDue > 0 ? (
                                <div>
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold font-mono bg-rose-50 border border-rose-200 text-nivo-rose">
                                    ₹{outstandingDue.toLocaleString('en-IN', { minimumFractionDigits: 2 })} Due
                                  </span>
                                  <span className="block text-[10px] text-slate-400 font-mono mt-0.5">
                                    Billed: ₹{totalBilled.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                  </span>
                                </div>
                              ) : (
                                <div>
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold font-mono bg-teal-50 border border-teal-200 text-[#0D9488]">
                                    ₹0 Settled
                                  </span>
                                  <span className="block text-[10px] text-slate-400 font-mono mt-0.5">
                                    All {vendorBills.length} bills cleared
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {outstandingDue > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPaySupplierId(supplier.id || '');
                                      setPayBillId('');
                                      setPayAmount(outstandingDue.toFixed(2));
                                      setPayDate(new Date().toISOString().slice(0, 10));
                                      setPayMode('Cash');
                                      setPayRef('');
                                      setPayNotes('');
                                      setPaymentModalOpen(true);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#0D9488] border border-teal-200 text-[11px] font-bold transition-colors"
                                    title="Record Payment to this vendor"
                                  >
                                    Pay
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditSupplierModal(supplier)}
                                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors"
                                  title="Edit Vendor"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSupplier(supplier)}
                                  className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-nivo-rose border border-rose-200 transition-colors"
                                  title="Delete Vendor"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLedgerSearchQuery(supplier.name);
                                    setHubTab('ledger');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition-colors border border-slate-200"
                                  title="View invoices from this supplier"
                                >
                                  Invoices
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSupplierName(supplier.name);
                                    if (supplier.gstin) setSupplierGstin(supplier.gstin);
                                    if (supplier.address) setSupplierAddress(supplier.address);
                                    if (supplier.phone || supplier.contact)
                                      setSupplierContact(supplier.phone || supplier.contact || '');
                                    if (supplier.email) setSupplierEmail(supplier.email);
                                    if (supplier.fssai || supplier.fssai_number) setSupplierFssai(supplier.fssai || supplier.fssai_number || '');
                                    if (supplier.bank_name) setSupplierBankName(supplier.bank_name);
                                    if (supplier.account_number) setSupplierAccountNumber(supplier.account_number);
                                    if (supplier.ifsc_code) setSupplierIfscCode(supplier.ifsc_code);
                                    if (supplier.branch_name || supplier.bank_branch) setSupplierBankBranch(supplier.branch_name || supplier.bank_branch || '');
                                    if (supplier.upi_id) setSupplierUpiId(supplier.upi_id);
                                    setHubTab('new-purchase');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 text-[11px] font-bold transition-colors"
                                  title="Inward new bill from this supplier"
                                >
                                  + Inward Bill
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
        )}

        {/* HUB TAB: VENDOR PAYMENTS */}
        {hubTab === 'payments' && (
          <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 text-[#4338CA]" />
                    <span>Vendor Payments & Settlements</span>
                  </h3>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-bold bg-teal-50 text-[#0D9488] border border-teal-200">
                    {payments.length} vouchers
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Track outgoing settlements, cash/UPI vouchers, and balance clearances to wholesale distributors
                </p>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={openNewPaymentModal}
                  className="px-3 py-1.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Record Payment</span>
                </button>
                <button
                  type="button"
                  onClick={fetchPayments}
                  className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors"
                  title="Refresh payments"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingPayments ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Top KPI Cards */}
            {(() => {
              const totalOutstandingPayables = savedBills.reduce((acc, b) => {
                const grandTotal = Number(b.grand_total || 0);
                const paid = Number(b.paid_amount || 0);
                const linkedDn = debitNotes.find(
                  (dn) =>
                    dn.purchase_bill_id === b.id ||
                    (b.linked_debit_note_id && dn.id === b.linked_debit_note_id) ||
                    (dn.invoiceNumber && dn.invoiceNumber === b.bill_number)
                );
                const dnAmt = Number(linkedDn?.total_amount ?? linkedDn?.amount ?? b.short_claim_amount ?? 0);
                return acc + Math.max(0, grandTotal - paid - dnAmt);
              }, 0);
              const totalSettledPayments = payments.reduce((acc, p) => acc + Number(p.amount || 0), 0);
              const pendingBillsCount = savedBills.filter((b) => {
                const linkedDn = debitNotes.find(
                  (dn) =>
                    dn.purchase_bill_id === b.id ||
                    (b.linked_debit_note_id && dn.id === b.linked_debit_note_id) ||
                    (dn.invoiceNumber && dn.invoiceNumber === b.bill_number)
                );
                const dnAmt = Number(linkedDn?.total_amount ?? linkedDn?.amount ?? b.short_claim_amount ?? 0);
                return Number(b.grand_total || 0) - Number(b.paid_amount || 0) - dnAmt > 0.01;
              }).length;

              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-2xl bg-[#F4F6F9] border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
                      <span>Total Payables Outstanding</span>
                      <Landmark className="w-4 h-4 text-rose-600" />
                    </div>
                    <div className="text-xl font-black font-mono text-nivo-rose">
                      ₹{totalOutstandingPayables.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Across {pendingBillsCount} pending purchase {pendingBillsCount === 1 ? 'bill' : 'bills'}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#F4F6F9] border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
                      <span>Total Settled / Paid</span>
                      <CheckCircle2 className="w-4 h-4 text-[#0D9488]" />
                    </div>
                    <div className="text-xl font-black font-mono text-[#0D9488]">
                      ₹{totalSettledPayments.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Logged across {payments.length} payment {payments.length === 1 ? 'voucher' : 'vouchers'}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#F4F6F9] border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
                      <span>Registered Vendors</span>
                      <Building2 className="w-4 h-4 text-[#4338CA]" />
                    </div>
                    <div className="text-xl font-black font-mono text-[#0F172A]">
                      {suppliersList.length}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Active wholesale distributors & stockists
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 1. DUE & UPCOMING VENDOR BILLS ALERT & MULTI-BILL CHEQUE SELECTOR */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs font-bold text-[#0F172A]">
                        Due & Upcoming Vendor Bills
                      </h4>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-bold bg-slate-100 text-slate-700 border border-slate-200">
                        {dueAndUpcomingBills.length} unpaid / partial
                      </span>
                      {dueAndUpcomingBills.filter((item) => item.statusTag === 'overdue').length > 0 && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-bold bg-rose-50 text-rose-600 border border-rose-200 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" />
                          {dueAndUpcomingBills.filter((item) => item.statusTag === 'overdue').length} Overdue
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Sorted by urgency (overdue first) • Select single or multiple bills to print CTS-2010 bank cheques
                    </p>
                  </div>
                </div>

                {/* Vendor Filter Dropdown */}
                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <label className="text-[11px] font-bold text-slate-600">Filter Vendor:</label>
                  <select
                    value={dueVendorFilter}
                    onChange={(e) => {
                      setDueVendorFilter(e.target.value);
                      setSelectedDueBillIds([]);
                    }}
                    className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                  >
                    <option value="">All Vendors ({dueAndUpcomingBills.length})</option>
                    {suppliersList.map((s) => (
                      <option key={s.id || s.name} value={s.id || s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Selection Action Bar (Appears when >= 1 bill selected) */}
              {selectedDueBillIds.length > 0 && (
                <div className="px-4 py-2.5 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#4338CA]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      <strong>{selectedDueBillIds.length}</strong> bill{selectedDueBillIds.length > 1 ? 's' : ''} selected
                    </span>
                    <span>•</span>
                    <span>
                      Total Due: <strong className="font-mono text-slate-900">₹{totalSelectedDueBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedDueBillIds([])}
                      className="px-2.5 py-1 text-[11px] font-bold text-slate-500 hover:text-slate-800 transition-colors"
                    >
                      Clear Selection
                    </button>
                    <button
                      type="button"
                      onClick={() => setChequePrinterOpen(true)}
                      className="px-3 py-1.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Cheque for Selected ({selectedDueBillIds.length})</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Full-Length List of Due & Upcoming Bills (No inner scroll) */}
              {dueAndUpcomingBills.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  All purchase bills are settled! No pending dues found.
                </div>
              ) : (
                <div className="w-full max-w-full overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-[10px] uppercase font-semibold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 w-8 text-center">
                          <input
                            type="checkbox"
                            checked={
                              dueAndUpcomingBills.length > 0 &&
                              selectedDueBillIds.length === dueAndUpcomingBills.length
                            }
                            onChange={() => {
                              if (selectedDueBillIds.length === dueAndUpcomingBills.length) {
                                setSelectedDueBillIds([]);
                              } else {
                                setSelectedDueBillIds(
                                  dueAndUpcomingBills.map((item) => item.bill.id!).filter(Boolean)
                                );
                              }
                            }}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA] cursor-pointer"
                            title="Select all due bills"
                          />
                        </th>
                        <th className="py-2.5 px-3">Due Status</th>
                        <th className="py-2.5 px-3">Bill # & Date</th>
                        <th className="py-2.5 px-3">Wholesaler / Vendor</th>
                        <th className="py-2.5 px-3">Due Date</th>
                        <th className="py-2.5 px-3 text-right">Total Bill (₹)</th>
                        <th className="py-2.5 px-3 text-right">Paid (₹)</th>
                        <th className="py-2.5 px-3 text-right">Balance Due (₹)</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dueAndUpcomingBills.map((item) => {
                        const b = item.bill;
                        const isSelected = b.id ? selectedDueBillIds.includes(b.id) : false;

                        return (
                          <tr
                            key={b.id || b.bill_number}
                            className={`transition-colors ${isSelected
                              ? 'bg-indigo-50/40'
                              : item.statusTag === 'overdue'
                                ? 'bg-rose-50/20 hover:bg-rose-50/40'
                                : 'hover:bg-slate-50/60'
                              }`}
                          >
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {
                                  if (!b.id) return;
                                  setSelectedDueBillIds((prev) =>
                                    prev.includes(b.id!)
                                      ? prev.filter((id) => id !== b.id)
                                      : [...prev, b.id!]
                                  );
                                }}
                                className="w-3.5 h-3.5 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA] cursor-pointer"
                              />
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {item.statusTag === 'overdue' ? (
                                <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-rose-50 border border-rose-200 text-rose-600 inline-flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                                  Overdue by {Math.abs(item.daysDiff)} {Math.abs(item.daysDiff) === 1 ? 'day' : 'days'}
                                </span>
                              ) : item.statusTag === 'today' ? (
                                <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-amber-50 border border-amber-200 text-amber-700">
                                  Due Today
                                </span>
                              ) : item.statusTag === 'upcoming' ? (
                                <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-indigo-50 border border-indigo-200 text-[#4338CA]">
                                  Due in {item.daysDiff} {item.daysDiff === 1 ? 'day' : 'days'}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full font-medium text-[10px] bg-slate-100 border border-slate-200 text-slate-600">
                                  Unpaid
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-mono font-bold text-slate-900">
                                #{b.bill_number}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono">
                                {b.bill_date || b.created_at?.slice(0, 10)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="font-bold text-[#0F172A] block">{b.supplier_name}</span>
                              {b.supplier_gstin && (
                                <span className="text-[10px] font-mono text-slate-400 block">
                                  {b.supplier_gstin}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                              {b.due_date ? (
                                <span className="font-semibold text-slate-800">{b.due_date}</span>
                              ) : (
                                <span className="text-slate-400 text-[10px]">Not set</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900">
                              ₹{Number(b.grand_total || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-slate-500">
                              ₹{Number(b.paid_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 text-xs">
                              ₹{item.remaining.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  if (b.id) setSelectedDueBillIds([b.id]);
                                  setChequePrinterOpen(true);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                              >
                                <Printer className="w-3 h-3" />
                                <span>Print Cheque</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 2. SUB-VIEW NAVIGATION: ALL PAYMENTS VS CHEQUE REGISTER */}
            <div className="w-full max-w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 sm:border-0 pb-2 sm:pb-0">
                <button
                  type="button"
                  onClick={() => setPaymentsSubView('all')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${paymentsSubView === 'all'
                    ? 'bg-[#4338CA] text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                >
                  All Payment Vouchers ({payments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentsSubView('cheque-register')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${paymentsSubView === 'cheque-register'
                    ? 'bg-[#4338CA] text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cheque Register ({chequePaymentsList.length})</span>
                </button>
              </div>

              {/* Quick Filter Search */}
              <div className="relative flex-1 sm:max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={paymentsSubView === 'all' ? paymentSearchQuery : chequeSearchQuery}
                  onChange={(e) => {
                    if (paymentsSubView === 'all') {
                      setPaymentSearchQuery(e.target.value);
                    } else {
                      setChequeSearchQuery(e.target.value);
                    }
                  }}
                  placeholder={
                    paymentsSubView === 'all'
                      ? 'Search vouchers by vendor, bill #, mode, UTR…'
                      : 'Search cheque register by Cheque #, Payee, Vendor, Bill #…'
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                />
              </div>
            </div>

            {/* VIEW A: CHEQUE REGISTER (FULL-LENGTH TABLE, NO INNER SCROLL) */}
            {paymentsSubView === 'cheque-register' ? (
              <div>
                {chequePaymentsList.length === 0 ? (
                  <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 rounded-2xl">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] mx-auto">
                      <Printer className="w-5 h-5" />
                    </div>
                    <h4 className="text-xs font-bold text-slate-800">No Cheques Issued Yet</h4>
                    <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                      Select an unpaid bill in the Due Bills list above and click "Print Cheque" to issue CTS-2010 bank cheques and maintain an audit trail.
                    </p>
                  </div>
                ) : (
                  <div className="w-full max-w-full overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-[10px] uppercase font-semibold text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3">Cheque # & Bank</th>
                          <th className="py-2.5 px-3">Payee / Vendor</th>
                          <th className="py-2.5 px-3">Printed On</th>
                          <th className="py-2.5 px-3">Cheque Date</th>
                          <th className="py-2.5 px-3">Settled Bill(s)</th>
                          <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                          <th className="py-2.5 px-3 text-center">Status</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {chequePaymentsList
                          .filter((p) => {
                            if (!chequeSearchQuery.trim()) return true;
                            const q = chequeSearchQuery.toLowerCase();
                            return (
                              (p.cheque_number || '').toLowerCase().includes(q) ||
                              (p.payee_name || '').toLowerCase().includes(q) ||
                              (p.supplier_name || '').toLowerCase().includes(q) ||
                              (p.bill_number || '').toLowerCase().includes(q) ||
                              (p.bank_account_label || '').toLowerCase().includes(q) ||
                              (p.reference_number || '').toLowerCase().includes(q)
                            );
                          })
                          .map((p) => {
                            const status = p.cheque_status || 'issued';

                            return (
                              <tr key={p.id} className="hover:bg-slate-50/60">
                                {/* 1. Cheque # & Bank */}
                                <td className="py-2.5 px-3">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono font-bold text-slate-900 text-xs">
                                      {p.cheque_number ? `#${p.cheque_number}` : p.reference_number || 'CHQ-—'}
                                    </span>
                                    {p.is_ac_payee !== false && (
                                      <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-50 border border-indigo-200 text-[#4338CA]">
                                        A/C Payee
                                      </span>
                                    )}
                                  </div>
                                  {p.bank_account_label && (
                                    <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                                      {p.bank_account_label}
                                    </div>
                                  )}
                                </td>

                                {/* 2. Payee / Vendor */}
                                <td className="py-2.5 px-3">
                                  <span className="font-bold text-[#0F172A] block uppercase">
                                    {p.payee_name || p.supplier_name}
                                  </span>
                                  {p.payee_name && p.payee_name !== p.supplier_name && (
                                    <span className="text-[10px] text-slate-500 block">
                                      Vendor: {p.supplier_name}
                                    </span>
                                  )}
                                </td>

                                {/* 3. Printed On (IST Date & Time) */}
                                <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                                  <span className="block font-semibold">
                                    {formatISTDateTime(p.printed_at || p.created_at)}
                                  </span>
                                </td>

                                {/* 4. Cheque Date */}
                                <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                                  {p.cheque_date || p.payment_date || '—'}
                                </td>

                                {/* 5. Settled Bill(s) */}
                                <td className="py-2.5 px-3">
                                  <div className="flex flex-wrap gap-1 max-w-xs">
                                    {p.settled_bills && Array.isArray(p.settled_bills) && p.settled_bills.length > 0 ? (
                                      p.settled_bills.map((sb: any, idx: number) => (
                                        <span
                                          key={idx}
                                          className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono"
                                          title={`Settled: ₹${sb.settled_amount}`}
                                        >
                                          #{sb.invoice_number} (₹{sb.settled_amount})
                                        </span>
                                      ))
                                    ) : p.bill_number ? (
                                      p.bill_number.split(',').map((bn: string, idx: number) => (
                                        <span
                                          key={idx}
                                          className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono"
                                        >
                                          #{bn.trim()}
                                        </span>
                                      ))
                                    ) : (
                                      <span className="text-[10px] text-slate-400">On-Account</span>
                                    )}
                                  </div>
                                </td>

                                {/* 6. Amount (₹) */}
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 text-sm whitespace-nowrap">
                                  ₹{Number(p.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                </td>

                                {/* 7. Status Selector */}
                                <td className="py-2.5 px-3 text-center">
                                  <select
                                    value={status}
                                    disabled={updatingChequeStatusId === p.id}
                                    onChange={(e) => handleUpdateChequeStatus(p.id, e.target.value)}
                                    className={`px-2 py-1 rounded-lg text-xs font-bold border focus:outline-none transition-colors cursor-pointer ${status === 'cleared'
                                      ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
                                      : status === 'cancelled'
                                        ? 'bg-rose-50 border-rose-200 text-rose-600'
                                        : 'bg-indigo-50 border-indigo-200 text-[#4338CA]'
                                      }`}
                                  >
                                    <option value="issued">Issued</option>
                                    <option value="cleared">Cleared</option>
                                    <option value="cancelled">Cancelled</option>
                                  </select>
                                </td>

                                {/* 8. Actions */}
                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePayment(p)}
                                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-nivo-rose border border-rose-200 transition-colors"
                                    title="Delete & Reverse Cheque Payment"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              /* VIEW B: ALL PAYMENT VOUCHERS TABLE */
              payments.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-[#0D9488] mx-auto">
                    <CreditCard className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#0F172A]">No Payments Recorded Yet</h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Record payments to distributors to clear bill dues and keep outstanding balances accurate.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openNewPaymentModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D9488] text-white text-xs font-bold shadow-2xs hover:bg-[#0F766E]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Record First Payment</span>
                  </button>
                </div>
              ) : (
                <div className="w-full max-w-full overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-[10px] uppercase font-semibold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Vendor / Payee</th>
                        <th className="py-2.5 px-3">Linked Invoice</th>
                        <th className="py-2.5 px-3">Payment Mode</th>
                        <th className="py-2.5 px-3">Ref / UTR #</th>
                        <th className="py-2.5 px-3">Notes / Remarks</th>
                        <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payments
                        .filter((p) => {
                          if (!paymentSearchQuery.trim()) return true;
                          const q = paymentSearchQuery.toLowerCase();
                          return (
                            (p.supplier_name || '').toLowerCase().includes(q) ||
                            (p.bill_number || '').toLowerCase().includes(q) ||
                            (p.payment_mode || '').toLowerCase().includes(q) ||
                            (p.reference_number || '').toLowerCase().includes(q) ||
                            (p.notes || '').toLowerCase().includes(q)
                          );
                        })
                        .map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50/60">
                            <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                              {p.payment_date || p.created_at?.slice(0, 10) || '—'}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="font-bold text-[#0F172A] block">{p.supplier_name}</span>
                            </td>
                            <td className="py-2.5 px-3">
                              {p.bill_number ? (
                                <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[#4338CA] font-mono font-bold text-[11px]">
                                  Bill #{p.bill_number}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-medium text-[10px]">
                                  On-Account / Advance
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex flex-col gap-1 items-start">
                                <span
                                  className={`px-2 py-0.5 rounded-md font-semibold text-[11px] ${p.payment_mode === 'Cash'
                                    ? 'bg-amber-50 border border-amber-200 text-amber-800'
                                    : p.payment_mode === 'UPI'
                                      ? 'bg-teal-50 border border-teal-200 text-[#0D9488]'
                                      : 'bg-slate-100 border border-slate-200 text-slate-700'
                                    }`}
                                >
                                  {p.payment_mode}
                                </span>
                                {p.bank_account_label && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-600 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">
                                    <Landmark className="w-2.5 h-2.5 text-[#4338CA]" />
                                    {p.bank_account_label}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">
                              {p.reference_number || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-500 max-w-xs truncate">
                              {p.notes || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-[#0D9488] text-sm">
                              ₹{Number(p.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeletePayment(p)}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-nivo-rose border border-rose-200 transition-colors"
                                title="Delete Payment (Reverses Bill Paid Amount)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </div>
        )}

        {/* HUB TAB 4: SALE RETURN / DEBIT NOTE */}
        {hubTab === 'debit-note' && (
          <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                    <RotateCcw className="w-4 h-4 text-[#4338CA]" />
                    <span>Sale Return / Debit Note (Purchase Return)</span>
                  </h3>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-50 text-[#0D9488] border border-teal-200 font-mono">
                    Audit Tracked
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Issue debit notes to distributors for expired stock, damaged packages, or rate adjustments
                </p>
              </div>

              <button
                type="button"
                onClick={() => openIssueDebitNoteModal()}
                className="px-3 py-1.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors self-start sm:self-auto"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Issue Debit Note</span>
              </button>
            </div>

            {/* Quick Metrics Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-700">
                  Total Debit Notes
                </span>
                <p className="text-base font-bold text-[#0F172A] font-mono">
                  {debitNotes.length}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-700">
                  Total Claimed Value
                </span>
                <p className="text-base font-bold text-[#4338CA] font-mono">
                  ₹{debitNotes.reduce((sum, d) => sum + (Number(d.total_amount ?? d.amount ?? 0)), 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-700">
                  Suppliers Impacted
                </span>
                <p className="text-base font-bold text-[#0D9488] font-mono">
                  {new Set(debitNotes.map((d) => d.supplier_name || d.supplierName)).size}
                </p>
              </div>
            </div>

            {/* Debit Notes Table or Empty State */}
            {debitNotes.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] mx-auto">
                  <RotateCcw className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-[#0F172A]">No Debit Notes Issued Yet</h4>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Issue debit notes against distributor invoices for short delivery, damaged goods, or price discrepancies.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openIssueDebitNoteModal()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4338CA] text-white text-xs font-bold shadow-2xs hover:bg-[#3730A3]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Issue First Debit Note</span>
                </button>
              </div>
            ) : (
              <div className="w-full max-w-full overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-[10px] uppercase font-semibold text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Note #</th>
                      <th className="py-2.5 px-3">Supplier</th>
                      <th className="py-2.5 px-3">Ref Invoice #</th>
                      <th className="py-2.5 px-3">Reason</th>
                      <th className="py-2.5 px-3 text-right">Debit Amount</th>
                      <th className="py-2.5 px-3 text-center">Stock Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {debitNotes.map((dn) => {
                      const isSelected = selectedDebitNoteId === dn.id;
                      const isExpanded = Boolean(expandedDebitNoteIds[dn.id]);
                      const hasItems = Array.isArray(dn.items_json) && dn.items_json.length > 0;
                      const matchingBill = savedBills.find(
                        (b) =>
                          (dn.purchase_bill_id && b.id === dn.purchase_bill_id) ||
                          (dn.invoice_number && (b.bill_number === dn.invoice_number || (b as any).invoice_number === dn.invoice_number)) ||
                          (dn.invoiceNumber && (b.bill_number === dn.invoiceNumber || (b as any).invoice_number === dn.invoiceNumber))
                      );

                      return (
                        <React.Fragment key={dn.id}>
                          <tr
                            className={`transition-colors ${isSelected
                              ? 'bg-indigo-50/70 ring-1 ring-inset ring-indigo-200'
                              : 'hover:bg-slate-50/80'
                              }`}
                          >
                            <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                {hasItems && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedDebitNoteIds((prev) => ({
                                        ...prev,
                                        [dn.id]: !prev[dn.id],
                                      }))
                                    }
                                    className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors"
                                    title={isExpanded ? 'Collapse line items' : 'Expand line items'}
                                  >
                                    {isExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                                <span>{dn.note_date || dn.date || '—'}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-[#4338CA] whitespace-nowrap">
                              {dn.note_number || 'DN-—'}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-[#0F172A]">
                              <div>{dn.supplier_name || dn.supplierName || '—'}</div>
                              {dn.supplier_gstin && (
                                <div className="text-[10px] font-mono text-slate-500 font-normal">
                                  {dn.supplier_gstin}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono">
                              {matchingBill ? (
                                <button
                                  type="button"
                                  onClick={() => setDetailsModalBill(matchingBill)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 font-bold text-xs transition-colors"
                                  title="Click to view purchase bill details"
                                >
                                  <span>{dn.invoice_number || dn.invoiceNumber || matchingBill.bill_number}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              ) : (
                                <span className="text-slate-600">
                                  {dn.invoice_number || dn.invoiceNumber || '—'}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">
                              <div>{dn.reason}</div>
                              {dn.remarks && (
                                <div className="text-[10px] text-slate-500 italic truncate max-w-xs">
                                  {dn.remarks}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-rose-600 font-mono whitespace-nowrap">
                              -₹{Number(dn.total_amount ?? dn.amount ?? 0).toLocaleString('en-IN', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </td>
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              {dn.deduct_stock ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                                  <Scissors className="w-3 h-3" />
                                  <span>Stock Deducted</span>
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                  No Stock Change
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1">
                                {hasItems && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedDebitNoteIds((prev) => ({
                                        ...prev,
                                        [dn.id]: !prev[dn.id],
                                      }))
                                    }
                                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                                  >
                                    <span>{isExpanded ? 'Hide Items' : `View (${dn.items_json!.length})`}</span>
                                    {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDebitNote(dn)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                  title="Delete debit note (restores deducted stock)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>

                          {/* Expandable Itemized Products View */}
                          {isExpanded && hasItems && (
                            <tr className="bg-slate-50/90 border-b border-slate-200">
                              <td colSpan={8} className="p-3">
                                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
                                  <div className="px-3 py-2 bg-slate-100/70 border-b border-slate-200 flex items-center justify-between text-[11px]">
                                    <span className="font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                                      <PackageCheck className="w-3.5 h-3.5 text-[#4338CA]" />
                                      <span>Itemized Claim Breakdown ({dn.items_json!.length} items)</span>
                                    </span>
                                    <span className="text-slate-600 font-mono">
                                      Deducted from store stock: {dn.items_json!.reduce((sum, it) => sum + (it.stock_units_deducted || 0), 0)} units
                                    </span>
                                  </div>
                                  <div className="w-full max-w-full overflow-x-auto">
                                    <table className="w-full text-[11px] text-left">
                                      <thead className="bg-slate-50 text-[10px] uppercase font-semibold text-slate-700 border-b border-slate-200">
                                        <tr>
                                          <th className="py-2 px-3">Item / Product Name</th>
                                          <th className="py-2 px-3">Barcode / HSN</th>
                                          <th className="py-2 px-3 text-center">Qty & Unit</th>
                                          <th className="py-2 px-3 text-right">Rate (₹)</th>
                                          <th className="py-2 px-3 text-center">GST %</th>
                                          <th className="py-2 px-3 text-right">Taxable (₹)</th>
                                          <th className="py-2 px-3 text-right">GST (₹)</th>
                                          <th className="py-2 px-3 text-right">Total (₹)</th>
                                          <th className="py-2 px-3 text-center">Stock Deducted</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {dn.items_json!.map((it, idx) => (
                                          <tr key={idx} className="hover:bg-slate-50/50">
                                            <td className="py-2 px-3 font-semibold text-[#0F172A]">
                                              {it.name}
                                            </td>
                                            <td className="py-2 px-3 font-mono text-slate-500 text-[10px]">
                                              {it.barcode ? `BC: ${it.barcode}` : it.hsn_code ? `HSN: ${it.hsn_code}` : '—'}
                                            </td>
                                            <td className="py-2 px-3 text-center font-mono text-slate-700">
                                              {it.qty} {it.unit || 'pcs'}
                                              {it.pcs_per_box && it.pcs_per_box > 1 ? ` (${it.pcs_per_box} pcs/box)` : ''}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono text-slate-700">
                                              ₹{Number(it.rate || 0).toFixed(2)}
                                            </td>
                                            <td className="py-2 px-3 text-center font-mono text-slate-600">
                                              {it.gst_rate}%
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono text-slate-700">
                                              ₹{Number(it.taxable || 0).toFixed(2)}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono text-slate-700">
                                              ₹{Number(it.gst_amount || 0).toFixed(2)}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono font-bold text-rose-600">
                                              -₹{Number(it.total || 0).toFixed(2)}
                                            </td>
                                            <td className="py-2 px-3 text-center">
                                              {it.stock_units_deducted > 0 ? (
                                                <span className="px-1.5 py-0.5 rounded font-mono font-bold text-[10px] bg-amber-50 text-amber-800 border border-amber-200">
                                                  -{it.stock_units_deducted} units
                                                </span>
                                              ) : (
                                                <span className="text-slate-400 font-mono text-[10px]">0</span>
                                              )}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ================= ISSUE DEBIT NOTE MODAL ================= */}
      {debitNoteModalOpen && (() => {
        const selectedProd = storeCatalogProducts.find((p) => p.id === debitNoteProductId);
        const parsedQty = parseFloat(debitNoteQty) || 0;
        const parsedRate = parseFloat(debitNoteRate) || 0;
        const computedTaxable = Math.round(parsedQty * parsedRate * 100) / 100;
        const computedGst = Math.round((computedTaxable * (debitNoteGstRate / 100)) * 100) / 100;
        const computedTotal = Math.round((computedTaxable + computedGst) * 100) / 100;

        const handleProductSelect = (prodId: string) => {
          setDebitNoteProductId(prodId);
          if (!prodId) return;
          const prod = storeCatalogProducts.find((p) => p.id === prodId);
          if (prod) {
            const rateVal = prod.purchase_price || (prod as any).cost_price || (prod as any).price || '';
            const gstVal = Number(prod.gst_rate || (prod as any).tax_rate || 0);
            const qVal = debitNoteQty && parseFloat(debitNoteQty) > 0 ? debitNoteQty : '1';
            setDebitNoteRate(rateVal ? String(rateVal) : '');
            setDebitNoteGstRate(gstVal);
            setDebitNoteQty(qVal);

            const parsedQ = parseFloat(qVal) || 1;
            const parsedR = parseFloat(String(rateVal)) || 0;
            if (parsedR > 0) {
              const tax = parsedQ * parsedR;
              const tot = tax * (1 + gstVal / 100);
              setDebitNoteAmount(tot.toFixed(2));
            }
          }
        };

        const updateAmountFromInputs = (qStr: string, rStr: string, gVal: number) => {
          const q = parseFloat(qStr);
          const r = parseFloat(rStr);
          if (!isNaN(q) && q > 0 && !isNaN(r) && r >= 0) {
            const tax = q * r;
            const tot = tax * (1 + (gVal || 0) / 100);
            setDebitNoteAmount(tot.toFixed(2));
          }
        };

        const handleSaveManualDebitNote = async () => {
          if (!debitNoteSupplier.trim()) {
            setFeedback({ type: 'error', message: 'Please specify supplier name.' });
            return;
          }
          const amt = parseFloat(debitNoteAmount);
          if (isNaN(amt) || amt <= 0) {
            setFeedback({ type: 'error', message: 'Please enter a valid debit amount.' });
            return;
          }
          const verifiedStoreId = currentUser?.id;
          if (!verifiedStoreId) return;

          const currentYear = new Date().getFullYear();
          const yearDns = debitNotes.filter((d) => (d.note_number || '').includes(String(currentYear)));
          const nextSeq = yearDns.length + 1;
          const noteNumber = `DN-${currentYear}-${String(nextSeq).padStart(3, '0')}`;
          const invDate = new Date().toISOString().slice(0, 10);

          const finalQty = parsedQty > 0 ? parsedQty : 1;
          const finalRate = parsedRate > 0 ? parsedRate : (amt / (1 + (debitNoteGstRate || 0) / 100));
          const taxableVal = Math.round(finalQty * finalRate * 100) / 100;
          const gstVal = Math.round((taxableVal * (debitNoteGstRate / 100)) * 100) / 100;
          const totalVal = Math.round((taxableVal + gstVal) * 100) / 100 || amt;

          const items_json: PurchaseDebitNoteItem[] = selectedProd
            ? [
              {
                product_id: selectedProd.id,
                name: selectedProd.name,
                barcode: selectedProd.barcode || undefined,
                hsn_code: selectedProd.hsn_code || undefined,
                qty: finalQty,
                unit: selectedProd.unit || 'pcs',
                pcs_per_box: 1,
                stock_units_deducted: debitNoteDeductStock ? finalQty : 0,
                rate: finalRate,
                gst_rate: debitNoteGstRate,
                taxable: taxableVal,
                gst_amount: gstVal,
                total: totalVal,
              },
            ]
            : [];

          // 1. If deduct_stock is true and a catalog product was chosen, deduct from products.stock_qty
          if (debitNoteDeductStock && selectedProd) {
            const curStock = Number(selectedProd.stock_qty || 0);
            const newStock = Math.max(0, curStock - finalQty);
            try {
              await supabase
                .from('products')
                .update({ stock_qty: newStock })
                .eq('id', selectedProd.id)
                .eq('store_id', verifiedStoreId);

              setStoreCatalogProducts((prev) =>
                prev.map((p) => (p.id === selectedProd.id ? { ...p, stock_qty: newStock } : p))
              );
            } catch (e: any) {
              console.warn('[PurchaseBills] Stock deduction error on manual debit note:', e?.message);
            }
          }

          // Find supplier ID and GSTIN if available in suppliersList
          const matchedSupp = suppliersList.find(
            (s) => s.name.trim().toLowerCase() === debitNoteSupplier.trim().toLowerCase()
          );

          // Find linked purchase bill if invoice number matches
          const matchedBill = savedBills.find(
            (b) =>
              debitNoteInvoiceNo &&
              (b.bill_number === debitNoteInvoiceNo.trim() || (b as any).invoice_number === debitNoteInvoiceNo.trim())
          );

          const newDebitNoteId = crypto.randomUUID();
          const dbPayload: any = {
            id: newDebitNoteId,
            store_id: verifiedStoreId,
            note_number: noteNumber,
            note_date: invDate,
            purchase_bill_id: matchedBill?.id || null,
            invoice_number: debitNoteInvoiceNo.trim() || null,
            supplier_id: matchedSupp?.id || null,
            supplier_name: debitNoteSupplier.trim(),
            supplier_gstin: matchedSupp?.gstin || null,
            reason: debitNoteReason,
            taxable_amount: taxableVal,
            gst_amount: gstVal,
            total_amount: amt,
            deduct_stock: debitNoteDeductStock,
            remarks: debitNoteRemarks.trim() || undefined,
            items_json,
            status: 'Issued',
            created_at: new Date().toISOString(),
          };

          try {
            const { error: insErr } = await supabase.from('purchase_debit_notes').insert(dbPayload);
            if (insErr) {
              console.warn('[PurchaseBills] purchase_debit_notes insert retry:', insErr.message);
              const fallbackDn = { ...dbPayload };
              delete fallbackDn.items_json;
              await supabase.from('purchase_debit_notes').insert(fallbackDn);
            }
          } catch (err: any) {
            console.warn('[PurchaseBills] purchase_debit_notes insert error:', err?.message);
          }

          // If matched bill, update its linked_debit_note_id
          if (matchedBill?.id) {
            try {
              await supabase
                .from('purchase_bills')
                .update({
                  linked_debit_note_id: newDebitNoteId,
                  short_claim_amount: amt,
                })
                .eq('id', matchedBill.id)
                .eq('store_id', verifiedStoreId);

              setSavedBills((prev) =>
                prev.map((b) =>
                  b.id === matchedBill.id
                    ? { ...b, linked_debit_note_id: newDebitNoteId, short_claim_amount: amt }
                    : b
                )
              );
            } catch (_) { }
          }

          const normalized: PurchaseDebitNote = {
            ...dbPayload,
            date: invDate,
            amount: amt,
            supplierName: debitNoteSupplier.trim(),
            invoiceNumber: debitNoteInvoiceNo.trim(),
          };

          const updatedNotes = [normalized, ...debitNotes];
          setDebitNotes(updatedNotes);
          try {
            localStorage.setItem(`nivopos_debit_notes_${verifiedStoreId}`, JSON.stringify(updatedNotes));
          } catch (_) { }

          setDebitNoteModalOpen(false);
          setFeedback({
            type: 'success',
            message: `Debit note #${noteNumber} for ₹${amt.toLocaleString('en-IN')} issued to ${debitNoteSupplier}!${debitNoteDeductStock && selectedProd ? ` (${finalQty} units deducted from stock)` : ''
              }`,
          });
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-xl bg-white border border-slate-200 rounded-3xl p-6 shadow-2xl my-auto space-y-4 text-slate-900">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA]">
                    <RotateCcw className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">Issue Purchase Debit Note</h3>
                    <p className="text-[11px] text-slate-500">
                      Debit wholesaler for short deliveries, damaged goods, or price adjustments
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDebitNoteModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3.5 text-xs">
                {/* Supplier Selection */}
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-700 mb-1">
                    Supplier / Wholesaler *
                  </label>
                  {suppliersList.length > 0 ? (
                    <select
                      value={debitNoteSupplier}
                      onChange={(e) => setDebitNoteSupplier(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                    >
                      <option value="">-- Select Wholesaler --</option>
                      {suppliersList.map((s) => (
                        <option key={s.id || s.name} value={s.name}>
                          {s.name} {s.gstin ? `(${s.gstin})` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={debitNoteSupplier}
                      onChange={(e) => setDebitNoteSupplier(e.target.value)}
                      placeholder="Enter supplier name"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                    />
                  )}
                </div>

                {/* Ref Invoice & Product Link */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-700 mb-1">
                      Invoice # Ref (Optional)
                    </label>
                    <input
                      type="text"
                      value={debitNoteInvoiceNo}
                      onChange={(e) => setDebitNoteInvoiceNo(e.target.value)}
                      placeholder="e.g. INV-98421"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-700 mb-1">
                      Reason for Debit *
                    </label>
                    <select
                      value={debitNoteReason}
                      onChange={(e) => setDebitNoteReason(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                    >
                      <option value="Short Quantity Delivery">Short Quantity Delivery</option>
                      <option value="Damaged Goods / Expiry">Damaged Goods / Expiry</option>
                      <option value="Rate Difference / Overcharge">Rate Difference / Overcharge</option>
                      <option value="Product Return to Stockist">Product Return to Stockist</option>
                      <option value="Other Commercial Adjustment">Other Commercial Adjustment</option>
                    </select>
                  </div>
                </div>

                {/* Link Catalog Product */}
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-700 mb-1">
                    Link Product from Store Catalog (Optional)
                  </label>
                  <select
                    value={debitNoteProductId}
                    onChange={(e) => handleProductSelect(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                  >
                    <option value="">-- No Catalog Product (Lump Sum Adjustment) --</option>
                    {storeCatalogProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.barcode ? `[${p.barcode}]` : ''} • Stock: {p.stock_qty || 0} {p.unit || 'pcs'} • Buy: ₹{p.purchase_price || (p as any).cost_price || (p as any).price || 0}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Item Details (Qty, Rate, GST Rate, Total Amount) */}
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 block">
                    Item Valuation & Calculation
                  </span>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-700 mb-1">
                        Quantity
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={debitNoteQty}
                        onChange={(e) => {
                          const val = sanitizeDecimalInput(e.target.value);
                          setDebitNoteQty(val);
                          updateAmountFromInputs(val, debitNoteRate, debitNoteGstRate);
                        }}
                        placeholder="1"
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-[#4338CA]"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-700 mb-1">
                        Rate (₹)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={debitNoteRate}
                        onChange={(e) => {
                          const val = sanitizeDecimalInput(e.target.value);
                          setDebitNoteRate(val);
                          updateAmountFromInputs(debitNoteQty, val, debitNoteGstRate);
                        }}
                        placeholder="0.00"
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-[#4338CA]"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-700 mb-1">
                        GST Rate
                      </label>
                      <select
                        value={debitNoteGstRate}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setDebitNoteGstRate(val);
                          updateAmountFromInputs(debitNoteQty, debitNoteRate, val);
                        }}
                        className="w-full bg-white border border-slate-200 rounded-xl px-2 py-2 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-[#4338CA]"
                      >
                        <option value={0}>0%</option>
                        <option value={5}>5%</option>
                        <option value={12}>12%</option>
                        <option value={18}>18%</option>
                        <option value={28}>28%</option>
                      </select>
                    </div>
                  </div>

                  {parsedQty > 0 && parsedRate > 0 && (
                    <div className="flex items-center justify-between text-[11px] px-2 py-1 bg-white rounded-lg border border-slate-200 font-mono">
                      <span className="text-slate-600">Taxable: ₹{computedTaxable.toFixed(2)}</span>
                      <span className="text-slate-600">GST: +₹{computedGst.toFixed(2)}</span>
                      <span className="font-bold text-[#4338CA]">Total: ₹{computedTotal.toFixed(2)}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-700 mb-1">
                      Debit Amount (₹) *
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={debitNoteAmount}
                      onChange={(e) => setDebitNoteAmount(sanitizeDecimalInput(e.target.value))}
                      placeholder="0.00"
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>

                  {/* Deduct Stock Option */}
                  <div className="pt-1 border-t border-slate-200">
                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={debitNoteDeductStock}
                        onChange={(e) => setDebitNoteDeductStock(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA]"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-900 block">
                          Deduct from Store Stock Immediately
                        </span>
                        <span className="text-[11px] text-slate-500 block">
                          {selectedProd ? (
                            <>
                              Current stock: <strong>{selectedProd.stock_qty || 0} {selectedProd.unit || 'pcs'}</strong>
                              {debitNoteDeductStock && parsedQty > 0 && (
                                <> → After deduction: <strong>{Math.max(0, Number(selectedProd.stock_qty || 0) - parsedQty)} {selectedProd.unit || 'pcs'}</strong></>
                              )}
                            </>
                          ) : (
                            'Subtracts returned quantity from inventory and creates an audit record.'
                          )}
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-700 mb-1">
                    Remarks / Description
                  </label>
                  <textarea
                    rows={2}
                    value={debitNoteRemarks}
                    onChange={(e) => setDebitNoteRemarks(e.target.value)}
                    placeholder="e.g. 5 packets leaked during transit, deducted from wholesaler payment"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#4338CA]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDebitNoteModalOpen(false)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveManualDebitNote}
                  className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold shadow-xs transition-colors"
                >
                  Save & Record Debit Note
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= PURCHASE BILL DETAILS SPLIT-SCREEN MODAL (JAL JEEVAN HUB VIEWER) ================= */}
      {detailsModalBill && (() => {
        const lineItems = (detailsModalBill.items_json && detailsModalBill.items_json.length > 0)
          ? detailsModalBill.items_json
          : (detailsModalBill as any).items || [];

        const totalTaxable = lineItems.reduce((acc: number, item: any) => {
          const qty = Number(item.quantity ?? item.qty ?? 1);
          const rate = Number(item.purchase_rate ?? item.rate ?? item.purchase_price ?? item.price_without_tax ?? 0);
          const disc = Number(item.discount ?? 0);
          const taxable = Number(item.price_without_tax ? item.price_without_tax * qty : Math.max(0, rate * qty - disc));
          return acc + taxable;
        }, 0) || Number(detailsModalBill.subtotal || 0);

        const totalTax = lineItems.reduce((acc: number, item: any) => {
          const qty = Number(item.quantity ?? item.qty ?? 1);
          const rate = Number(item.purchase_rate ?? item.rate ?? item.purchase_price ?? item.price_without_tax ?? 0);
          const disc = Number(item.discount ?? 0);
          const taxable = Number(item.price_without_tax ? item.price_without_tax * qty : Math.max(0, rate * qty - disc));
          const gstRate = Number(item.gst_rate ?? 0);
          return acc + (taxable * (gstRate / 100));
        }, 0) || Number(detailsModalBill.total_gst ?? (detailsModalBill as any).tax_amount ?? 0);

        const grandTotal = Number(detailsModalBill.grand_total ?? (detailsModalBill as any).total_amount ?? (totalTaxable + totalTax));
        const totalUnits = lineItems.reduce((acc: number, it: any) => {
          const q = Number(it.quantity ?? it.qty ?? 0);
          const fq = Number(it.free_qty ?? 0);
          return acc + q + fq;
        }, 0) || Number(detailsModalBill.total_units || 0);

        const activeDoc = modalResolvedUrls[activeViewerDocIndex] || null;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-700/40 backdrop-blur-sm animate-in fade-in duration-150">
            <div className="relative w-full max-w-[97vw] h-[94vh] bg-white border border-slate-200 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-slate-900">
              {/* 1. Modal Header Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-white shrink-0">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shrink-0">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-[#0F172A] leading-tight">
                        {detailsModalBill.supplier_name || (detailsModalBill as any).seller_name || 'Vendor Invoice'}
                      </h3>
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-indigo-50 text-[#4338CA] border border-indigo-200">
                        Invoice #{detailsModalBill.bill_number || (detailsModalBill as any).invoice_number || 'N/A'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1 font-mono">
                      <span className="flex items-center gap-1 text-slate-600">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {detailsModalBill.bill_date || (detailsModalBill as any).invoice_date || detailsModalBill.created_at?.slice(0, 10)}
                      </span>
                      {(detailsModalBill.supplier_gstin || (detailsModalBill as any).gstin) && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold">
                          GSTIN: {detailsModalBill.supplier_gstin || (detailsModalBill as any).gstin}
                        </span>
                      )}
                      {(detailsModalBill.supplier_contact || (detailsModalBill as any).phone) && (
                        <span className="flex items-center gap-1 text-slate-500">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {detailsModalBill.supplier_contact || (detailsModalBill as any).phone}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                      Grand Total
                    </span>
                    <span className="text-xl font-black text-[#0D9488] font-mono">
                      ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const billToEdit = detailsModalBill;
                        setDetailsModalBill(null);
                        handleEditBill(billToEdit);
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                      title="Edit this purchase bill"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const billToDelete = detailsModalBill;
                        setDetailsModalBill(null);
                        handleDeleteBill(billToDelete);
                      }}
                      className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-nivo-rose border border-rose-200 text-xs font-bold inline-flex items-center transition-colors"
                      title="Delete this purchase bill"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDetailsModalBill(null)}
                    className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition-colors"
                    title="Close"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Short Delivery / Debit Note Linked Banner inside detailsModalBill */}
              {(() => {
                const shortAmt = Number(detailsModalBill.short_claim_amount || 0);
                const linkedDn = debitNotes.find(
                  (dn) =>
                    dn.purchase_bill_id === detailsModalBill.id ||
                    (detailsModalBill.linked_debit_note_id && dn.id === detailsModalBill.linked_debit_note_id) ||
                    (dn.invoiceNumber && dn.invoiceNumber === detailsModalBill.bill_number)
                );
                const hasShortClaim = shortAmt > 0 || Boolean(linkedDn) || Boolean(detailsModalBill.remarks);

                if (!hasShortClaim) return null;

                const claimValue = Number(linkedDn?.total_amount ?? linkedDn?.amount ?? shortAmt);

                return (
                  <div className="mx-5 my-2.5 p-3 rounded-2xl bg-amber-50/90 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0 shadow-2xs">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-900 shrink-0">
                        <Scissors className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 text-xs">
                            Short Delivery / Cut on Invoice Detected
                          </span>
                          {claimValue > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              -₹{claimValue.toFixed(2)} Claimed
                            </span>
                          )}
                        </div>
                        <p className="text-slate-600 text-[11px] mt-0.5">
                          {detailsModalBill.remarks || (linkedDn ? linkedDn.remarks : 'Line items were short delivered on this invoice and deducted from inventory via Debit Note.')}
                        </p>
                      </div>
                    </div>

                    {linkedDn ? (
                      <button
                        type="button"
                        onClick={() => {
                          setDetailsModalBill(null);
                          setHubTab('debit-note');
                          setSelectedDebitNoteId(linkedDn.id);
                          setExpandedDebitNoteIds((prev) => ({ ...prev, [linkedDn.id]: true }));
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs inline-flex items-center gap-1.5 transition-colors shadow-2xs"
                      >
                        <span>Open Linked Debit Note #{linkedDn.note_number || 'DN'} (-₹{claimValue.toFixed(2)})</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <span className="px-2.5 py-1 rounded-xl bg-white border border-amber-200 text-amber-800 text-[11px] font-semibold">
                        Auto-Claim Registered
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* 2. Split-Screen Body */}
              <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
                {/* Left Pane (Archived Bill Document Viewer) */}
                <div className="w-full lg:w-1/2 flex flex-col border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/60 overflow-hidden">
                  {/* Left Toolbar */}
                  <div className="px-4 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-[#4338CA]" />
                        <span>Archived Bill</span>
                      </span>
                      {modalResolvedUrls.length > 1 && (
                        <div className="flex items-center gap-1 ml-2">
                          {modalResolvedUrls.map((_, dIdx) => (
                            <button
                              key={dIdx}
                              type="button"
                              onClick={() => {
                                setActiveViewerDocIndex(dIdx);
                                setViewerZoom(1);
                                setViewerRotation(0);
                              }}
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-colors ${activeViewerDocIndex === dIdx
                                ? 'bg-[#4338CA] text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                            >
                              Page {dIdx + 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Toolbar Controls */}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewerRotation((prev) => (prev + 90) % 360)}
                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs transition-colors flex items-center gap-1 font-semibold"
                        title="Rotate 90°"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        <span className="text-[10px] font-mono">90°</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setViewerZoom((prev) => Math.max(0.5, prev - 0.25))}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                        title="Zoom Out"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setViewerZoom(1);
                          setViewerRotation(0);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-mono font-semibold transition-colors"
                        title="Reset 100%"
                      >
                        {Math.round(viewerZoom * 100)}%
                      </button>

                      <button
                        type="button"
                        onClick={() => setViewerZoom((prev) => Math.min(3, prev + 0.25))}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                        title="Zoom In"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>

                      {activeDoc?.url && (
                        <a
                          href={activeDoc.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#4338CA] transition-colors"
                          title="Open in New Tab"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Document Viewer Frame */}
                  <div className="flex-1 overflow-auto p-4 flex items-center justify-center relative bg-slate-100/70">
                    {loadingSignedUrls ? (
                      <div className="flex flex-col items-center gap-2 text-slate-500 text-xs">
                        <Loader2 className="w-6 h-6 animate-spin text-[#4338CA]" />
                        <span>Loading invoice document...</span>
                      </div>
                    ) : modalResolvedUrls.length === 0 ? (
                      <div className="text-center p-8 space-y-2 text-slate-400">
                        <FileText className="w-10 h-10 mx-auto text-slate-300" />
                        <p className="text-xs font-medium">No archived document file attached to this bill</p>
                      </div>
                    ) : activeDoc?.isPdf ? (
                      <iframe
                        src={activeDoc.url}
                        className="w-full h-full rounded-xl border border-slate-200 bg-white"
                        title="PDF Invoice Document"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center overflow-hidden">
                        <img
                          src={activeDoc?.url}
                          alt={activeDoc?.name || 'Invoice Scan'}
                          style={{
                            transform: `rotate(${viewerRotation}deg) scale(${viewerZoom})`,
                            transformOrigin: 'center center',
                            transition: 'transform 0.15s ease-out',
                            maxHeight: '100%',
                            maxWidth: '100%',
                          }}
                          className="object-contain rounded-lg shadow-sm"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Pane (Itemized Ledger Lines & Barcodes) */}
                <div className="w-full lg:w-1/2 flex flex-col bg-white overflow-hidden">
                  {/* Right Header */}
                  <div className="px-4 py-2 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Itemized Ledger Lines & Barcodes
                      </span>
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-[#4338CA] border border-indigo-200">
                        {lineItems.length} lines
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 font-medium">
                      Horizontal & Vertical Scrollable
                    </span>
                  </div>

                  {/* Scrollable Table */}
                  <div className="flex-1 w-full max-w-full overflow-x-auto overflow-y-auto">
                    <table className="min-w-[1050px] w-full text-xs text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-slate-100 text-[10px] uppercase font-bold text-slate-600 border-b border-slate-200 shadow-2xs">
                        <tr>
                          <th className="py-2.5 px-3">ITEM & BARCODE</th>
                          <th className="py-2.5 px-2">HSN</th>
                          <th className="py-2.5 px-2 text-center">QTY</th>
                          <th className="py-2.5 px-2 text-center">UNIT</th>
                          <th className="py-2.5 px-2 text-right">MRP</th>
                          <th className="py-2.5 px-2 text-right">RATE</th>
                          <th className="py-2.5 px-2 text-right">DISC</th>
                          <th className="py-2.5 px-2 text-right">TAXABLE</th>
                          <th className="py-2.5 px-2 text-center">GST %</th>
                          <th className="py-2.5 px-2 text-right">TAXES (CGST/SGST)</th>
                          <th className="py-2.5 px-2 text-right">LANDING COST/UNIT</th>
                          <th className="py-2.5 px-2 text-right">MARGIN (₹ & %)</th>
                          <th className="py-2.5 px-3 text-right">TOTAL</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {lineItems.map((item: any, idx: number) => {
                          const qty = Number(item.quantity ?? item.qty ?? 1);
                          const freeQty = Number(item.free_qty ?? 0);
                          const totalItemUnits = qty + freeQty;
                          const unit = (item.unit || 'PCS').toUpperCase();
                          const mrp = Number(item.mrp ?? item.selling_price ?? 0);
                          const rate = Number(item.purchase_rate ?? item.rate ?? item.purchase_price ?? item.price_without_tax ?? 0);
                          const disc = Number(item.discount ?? 0);
                          const taxable = Number(item.price_without_tax ? item.price_without_tax * qty : Math.max(0, rate * qty - disc));
                          const gstRate = Number(item.gst_rate ?? 0);
                          const taxAmount = taxable * (gstRate / 100);
                          const lineTotal = Number(item.total ?? item.amount ?? item.total_amount ?? (taxable + taxAmount));
                          const landingCostPerUnit = totalItemUnits > 0 ? (lineTotal / totalItemUnits) : rate;
                          const marginRs = mrp > 0 ? mrp - landingCostPerUnit : 0;
                          const marginPct = mrp > 0 ? (marginRs / mrp) * 100 : 0;

                          return (
                            <tr key={idx} className="hover:bg-slate-50/70 transition-colors">
                              {/* ITEM & BARCODE */}
                              <td className="py-2 px-3">
                                <span className="font-semibold text-[#0F172A] block text-xs">
                                  {item.item_name || item.name}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]">
                                  {item.barcode && (
                                    <span className="font-mono bg-slate-100 text-slate-600 px-1 py-0.2 rounded border border-slate-200">
                                      {item.barcode}
                                    </span>
                                  )}
                                  {item.category && (
                                    <span className="text-[#4338CA] bg-indigo-50 px-1.5 py-0.2 rounded font-medium border border-indigo-100">
                                      {item.category}
                                    </span>
                                  )}
                                  {item.sub_category && (
                                    <span className="text-slate-500">
                                      {item.sub_category}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* HSN */}
                              <td className="py-2 px-2 font-mono text-slate-700 text-[11px]">
                                {item.hsn_code || '—'}
                              </td>

                              {/* QTY */}
                              <td className="py-2 px-2 text-center font-mono font-bold text-slate-800">
                                <span>{qty}</span>
                                {freeQty > 0 && (
                                  <span className="ml-1 text-[10px] text-[#0D9488] font-bold bg-teal-50 px-1 py-0.5 rounded border border-teal-200">
                                    +{freeQty} free
                                  </span>
                                )}
                                {item.pcs_per_box && Number(item.pcs_per_box) > 1 && (
                                  <span className="block text-[10px] text-[#4338CA] font-medium" title={`${Number(item.pcs_per_box)} pieces per ${unit}`}>
                                    ({(qty + freeQty) * Number(item.pcs_per_box)} pcs)
                                  </span>
                                )}
                              </td>

                              {/* UNIT */}
                              <td className="py-2 px-2 text-center font-mono text-[10px] text-slate-500 font-semibold uppercase">
                                {unit}
                              </td>

                              {/* MRP */}
                              <td className="py-2 px-2 text-right font-mono text-slate-700">
                                {mrp > 0 ? `₹${mrp.toFixed(2)}` : '—'}
                              </td>

                              {/* RATE */}
                              <td className="py-2 px-2 text-right font-mono text-slate-700">
                                ₹{rate.toFixed(2)}
                              </td>

                              {/* DISC */}
                              <td className="py-2 px-2 text-right font-mono text-slate-500">
                                {disc > 0 ? `₹${disc.toFixed(2)}` : '—'}
                              </td>

                              {/* TAXABLE */}
                              <td className="py-2 px-2 text-right font-mono font-semibold text-slate-800">
                                ₹{taxable.toFixed(2)}
                              </td>

                              {/* GST % */}
                              <td className="py-2 px-2 text-center font-mono text-slate-700">
                                {gstRate}%
                              </td>

                              {/* TAXES (CGST/SGST) */}
                              <td className="py-2 px-2 text-right font-mono text-[#0D9488]">
                                <div>+₹{taxAmount.toFixed(2)}</div>
                                {gstRate > 0 && (
                                  <div className="text-[9px] text-slate-400">
                                    {gstRate / 2}%+{gstRate / 2}%
                                  </div>
                                )}
                              </td>

                              {/* LANDING COST/UNIT */}
                              <td className="py-2 px-2 text-right font-mono font-medium text-slate-800">
                                ₹{landingCostPerUnit.toFixed(2)}
                              </td>

                              {/* MARGIN (₹ & %) */}
                              <td className="py-2 px-2 text-right font-mono">
                                {mrp > 0 ? (
                                  <div>
                                    <span className={`font-bold ${marginRs >= 0 ? 'text-[#0D9488]' : 'text-rose-600'}`}>
                                      ₹{marginRs.toFixed(2)}
                                    </span>
                                    <span className={`block text-[10px] ${marginPct >= 0 ? 'text-[#0D9488]' : 'text-rose-600'}`}>
                                      ({marginPct.toFixed(1)}%)
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>

                              {/* TOTAL */}
                              <td className="py-2 px-3 text-right font-mono font-bold text-[#4338CA]">
                                ₹{lineTotal.toFixed(2)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* 3. Bottom Summary Footer */}
              <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
                <div className="flex items-center gap-4 text-xs font-medium text-slate-600">
                  <span className="flex items-center gap-1.5">
                    <PackageCheck className="w-4 h-4 text-[#4338CA]" />
                    <span>Total Items: <strong className="text-slate-900 font-mono">{lineItems.length}</strong></span>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>Total Units: <strong className="text-slate-900 font-mono">{totalUnits}</strong></span>
                </div>

                <div className="flex flex-wrap items-center gap-6 text-xs font-mono">
                  <div>
                    <span className="text-[10px] uppercase font-bold font-sans text-slate-500 block">
                      Total Taxable
                    </span>
                    <span className="text-sm font-bold text-slate-900">
                      ₹{totalTaxable.toFixed(2)}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] uppercase font-bold font-sans text-slate-500 block">
                      Total Tax
                    </span>
                    <span className="text-sm font-bold text-[#0D9488]">
                      +₹{totalTax.toFixed(2)}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] uppercase font-bold font-sans text-slate-500 block">
                      Grand Total
                    </span>
                    <span className="text-base font-black text-[#4338CA]">
                      ₹{grandTotal.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= SCAN VIA PHONE QR MODAL ================= */}
      {phoneQrModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-700/40 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="relative w-full max-w-sm bg-white border border-slate-200 rounded-3xl p-6 shadow-2xl space-y-4 text-center">
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA]">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <h3 className="text-sm font-bold text-[#0F172A] leading-tight">
                    Scan Bill via Phone
                  </h3>
                  <p className="text-[10px] text-slate-500">Live Realtime Sync</p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleClosePhoneQrModal}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* QR Code Canvas */}
            <div className="py-2">
              <div className="p-4 bg-white rounded-2xl border-2 border-slate-200 shadow-xs inline-block mx-auto">
                <QRCode
                  value={phoneQrUrl}
                  size={180}
                  bgColor="#FFFFFF"
                  fgColor="#0F172A"
                  level="M"
                />
              </div>
            </div>

            {/* Status Indicator & Live Phone Counter */}
            {isReceivingFromPhone ? (
              <div className="flex items-center justify-center gap-2 text-xs font-bold text-[#4338CA] bg-indigo-50 py-2.5 px-3 rounded-xl border border-indigo-200">
                <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
                <span>Receiving snap from phone...</span>
              </div>
            ) : receivedPhoneCount > 0 ? (
              <div className="flex items-center justify-between text-xs font-bold text-[#0D9488] bg-teal-50 py-2 px-3 rounded-xl border border-teal-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#0D9488]" />
                  <span>
                    {receivedPhoneCount} {receivedPhoneCount === 1 ? 'snap' : 'snaps'} received from phone
                  </span>
                </div>
                <span className="text-[10px] bg-teal-100 text-teal-800 px-2 py-0.5 rounded-full font-mono">
                  Live
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-2 text-xs text-slate-600 bg-slate-50 py-2 px-3 rounded-xl border border-slate-200">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#0D9488] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[#0D9488]" />
                </span>
                <span className="text-[11px] font-medium text-slate-600">
                  Waiting for phone to snap and upload...
                </span>
              </div>
            )}

            {/* Live Snaps Miniature Strip with instant discard */}
            {receivedPhoneCount > 0 && selectedFiles.length > 0 && (
              <div className="space-y-1.5 text-left bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between text-[11px] text-slate-600 font-semibold px-0.5">
                  <span>Queued in laptop ({selectedFiles.length}):</span>
                  <span className="text-[10px] text-slate-400 font-normal">Tap trash to discard</span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto py-1 max-w-full">
                  {selectedFiles.map((f, fIdx) => (
                    <div
                      key={f.id}
                      className="relative shrink-0 w-12 h-12 rounded-lg border border-slate-200 overflow-hidden bg-white shadow-2xs group"
                    >
                      {f.previewUrl ? (
                        <img
                          src={f.previewUrl}
                          alt={`Snap ${fIdx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <ImageIcon className="w-4 h-4" />
                        </div>
                      )}
                      {activeExtractedQueueIds.includes(f.id) && (
                        <span className="absolute top-0 left-0 bg-[#0D9488] text-white font-mono font-bold text-[7px] px-1 rounded-br">
                          Extracted
                        </span>
                      )}
                      <span className="absolute bottom-0 inset-x-0 bg-[#0F172A]/80 text-white font-mono font-bold text-[8px] text-center">
                        P{fIdx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeSelectedFile(f.id);
                        }}
                        className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-rose-600 text-white flex items-center justify-center hover:bg-rose-700 transition-colors"
                        title="Discard this snap"
                      >
                        <X className="w-2 h-2" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Instructions */}
            <div className="text-[11px] text-slate-500 space-y-1 text-left bg-slate-50/70 p-3 rounded-xl border border-slate-200">
              <p className="font-semibold text-slate-700 text-xs">How it works:</p>
              <ol className="list-decimal list-inside space-y-0.5 text-[11px]">
                <li>Scan this QR code with your phone camera</li>
                <li>Tap <strong>Snap & Upload</strong> for each bill page</li>
                <li>Photos stream here in real time. Keep snapping!</li>
                <li>Click <strong>Done / Organize & Extract</strong> below to extract on laptop</li>
              </ol>
            </div>

            {/* Copy Link Helper */}
            <div className="flex items-center gap-1.5 pt-1">
              <input
                type="text"
                readOnly
                value={phoneQrUrl}
                className="flex-1 bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[10px] text-slate-600 font-mono truncate focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(phoneQrUrl);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 flex items-center gap-1 shadow-2xs transition-colors shrink-0"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#0D9488]" />
                    <span className="text-[#0D9488]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-500" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            {/* Footer */}
            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleClosePhoneQrModal}
                className={`w-full py-2.5 rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-1.5 ${receivedPhoneCount > 0
                  ? 'bg-[#4338CA] hover:bg-[#3730A3] text-white shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
              >
                <span>
                  {receivedPhoneCount > 0
                    ? `Done / Organize & Extract (${receivedPhoneCount} ${receivedPhoneCount === 1 ? 'snap' : 'snaps'
                    } received)`
                    : 'Done / Close'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= EDIT / ADD VENDOR / SUPPLIER MODAL ================= */}
      {supplierModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm overflow-y-auto">
          <div className="relative w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 my-auto space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA]">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    {editingSupplier ? 'Edit Vendor Profile' : 'Add New Vendor'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {editingSupplier
                      ? 'Update supplier contact, GSTIN, and bank details'
                      : 'Save supplier contact, GSTIN, and bank payout details'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSupplierModalOpen(false);
                  setEditingSupplier(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Vendor / Business Name *
                </label>
                <input
                  type="text"
                  required
                  value={suppName}
                  onChange={(e) => setSuppName(e.target.value)}
                  placeholder="e.g. Hindustan Unilever Ltd"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    GSTIN
                  </label>
                  <input
                    type="text"
                    value={suppGstin}
                    onChange={(e) => setSuppGstin(e.target.value.toUpperCase())}
                    placeholder="07AAAAA0000A1Z5"
                    maxLength={15}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Phone / Contact
                  </label>
                  <input
                    type="text"
                    inputMode="tel"
                    value={suppPhone}
                    onChange={(e) => setSuppPhone(e.target.value)}
                    placeholder="9876543210"
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={suppEmail}
                    onChange={(e) => setSuppEmail(e.target.value)}
                    placeholder="billing@vendor.com"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    FSSAI License #
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={suppFssai}
                    onChange={(e) => setSuppFssai(e.target.value)}
                    placeholder="14-digit FSSAI number"
                    maxLength={14}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Business Address
                </label>
                <textarea
                  rows={2}
                  value={suppAddress}
                  onChange={(e) => setSuppAddress(e.target.value)}
                  placeholder="Street, City, State, PIN"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900 resize-none"
                />
              </div>

              {/* Vendor Bank Details for direct NEFT/RTGS/UPI settlements */}
              <div className="pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1.5 mb-2.5">
                  <Landmark className="w-3.5 h-3.5 text-[#4338CA]" />
                  <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                    Bank Account & Settlement Details
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Bank Name
                    </label>
                    <input
                      type="text"
                      value={suppBankName}
                      onChange={(e) => setSuppBankName(e.target.value)}
                      placeholder="e.g. State Bank of India, HDFC"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Account Number
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={suppAccountNumber}
                      onChange={(e) => setSuppAccountNumber(e.target.value)}
                      placeholder="e.g. 50200012345678"
                      className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      IFSC Code
                    </label>
                    <input
                      type="text"
                      value={suppIfscCode}
                      onChange={(e) => setSuppIfscCode(e.target.value.toUpperCase())}
                      placeholder="e.g. SBIN0001234"
                      maxLength={11}
                      className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900 uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Branch Name
                    </label>
                    <input
                      type="text"
                      value={suppBankBranch}
                      onChange={(e) => setSuppBankBranch(e.target.value)}
                      placeholder="e.g. Main Branch, Hazratganj"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      UPI ID
                    </label>
                    <input
                      type="text"
                      value={suppUpiId}
                      onChange={(e) => setSuppUpiId(e.target.value)}
                      placeholder="e.g. vendor@okicici"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setSupplierModalOpen(false);
                    setEditingSupplier(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingSupplier}
                  className="px-5 py-2 text-xs font-bold rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
                >
                  {isSavingSupplier && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Vendor</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= RECORD VENDOR PAYMENT MODAL ================= */}
      {paymentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm overflow-y-auto">
          <div className="relative w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 my-auto space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center text-[#0D9488]">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">Record Vendor Payment</h3>
                  <p className="text-[11px] text-slate-500">Log cash, UPI, or bank transfer voucher to clear distributor dues</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePayment} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Vendor / Supplier *
                </label>
                <select
                  required
                  value={paySupplierId}
                  onChange={(e) => {
                    const newSuppId = e.target.value;
                    setPaySupplierId(newSuppId);
                    setPayBillId('');
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900 bg-white"
                >
                  <option value="">Select Vendor...</option>
                  {suppliersList.map((s) => (
                    <option key={s.id || s.name} value={s.id || ''}>
                      {s.name} {s.gstin ? `(${s.gstin})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Linked Purchase Bill (Optional)
                </label>
                <select
                  value={payBillId}
                  onChange={(e) => {
                    const selectedBId = e.target.value;
                    setPayBillId(selectedBId);
                    if (selectedBId) {
                      const b = savedBills.find((bill) => bill.id === selectedBId);
                      if (b) {
                        const rem = Math.max(0, Number(b.grand_total || 0) - Number(b.paid_amount || 0));
                        if (rem > 0) setPayAmount(rem.toFixed(2));
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900 bg-white"
                >
                  <option value="">Direct Advance / On-Account (No Specific Bill)</option>
                  {savedBills
                    .filter((b) => {
                      if (!paySupplierId) return true;
                      const supp = suppliersList.find((s) => s.id === paySupplierId);
                      return (
                        (b.supplier_id && b.supplier_id === paySupplierId) ||
                        (supp && b.supplier_name?.toLowerCase() === supp.name?.toLowerCase())
                      );
                    })
                    .map((b) => {
                      const gTot = Number(b.grand_total || 0);
                      const pd = Number(b.paid_amount || 0);
                      const due = Math.max(0, gTot - pd);
                      const billNum = b.bill_number || (b as any).invoice_number || b.id?.slice(0, 8);
                      return (
                        <option key={b.id} value={b.id}>
                          Bill #{billNum} — Due: ₹{due.toFixed(2)} (Total: ₹{gTot.toFixed(2)})
                        </option>
                      );
                    })}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Amount Paid (₹) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 text-xs font-mono font-bold rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Payment Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Payment Mode *
                  </label>
                  <select
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900 bg-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI (GPay / PhonePe / Paytm)</option>
                    <option value="NEFT / RTGS / IMPS">NEFT / RTGS / IMPS</option>
                    <option value="Cheque">Bank Cheque</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Ref / UTR / Cheque #
                  </label>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="e.g. UTR / UPI Ref ID / Cheque #"
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                  />
                </div>
              </div>

              {/* Paid From Store Settlement Account (when non-Cash) */}
              {payMode !== 'Cash' && storeBankAccounts.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Paid From Bank Account *
                  </label>
                  <select
                    value={payFromAccountLabel}
                    onChange={(e) => setPayFromAccountLabel(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900 bg-white"
                  >
                    {storeBankAccounts.map((acc) => {
                      const label = `${acc.bank_name} - ••••${acc.account_number.slice(-4)}`;
                      return (
                        <option key={acc.id} value={label}>
                          {label} {acc.is_default ? '(Default)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Notes / Remarks
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="e.g. Paid via shop current account, settlement for Diwali stock"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingPayment}
                  className="px-5 py-2 text-xs font-bold rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
                >
                  {isSavingPayment && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Record Payment</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CTS-2010 Cheque Printer Workspace Modal */}
      <ChequePrinter
        isOpen={chequePrinterOpen}
        onClose={() => setChequePrinterOpen(false)}
        selectedBills={selectedChequeBills}
        vendor={selectedChequeVendor}
        bankAccounts={storeBankAccounts}
        storeId={currentUser?.id || ''}
        onPaymentSaved={() => {
          fetchSavedBills();
          fetchPayments();
          setSelectedDueBillIds([]);
        }}
      />

      {/* Mobile Camera Barcode Scanner Modal */}
      <BarcodeScannerModal
        isOpen={barcodeScannerOpen}
        onClose={() => setBarcodeScannerOpen(false)}
        onDetected={handleBarcodeDetected}
        title={scanTargetRowId ? 'Scan Barcode to Match Row' : 'Scan Item Barcode'}
        subtitle={
          scanTargetRowId
            ? 'Scan physical product to link HSN, GST, MRP & catalog ID to this row'
            : 'Scan product to increment bill qty or add a new item row'
        }
      />

      {/* Quick Create Item Modal (opened when scanned barcode is not in catalog) */}
      {quickCreateOpen &&
        createPortal(
          <div className="fixed inset-0 z-[110] bg-slate-800/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
            <div className="w-full max-w-lg max-h-[90dvh] bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 bg-[#F4F6F9] border-b border-[#E2E8F0] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-[#4338CA]">
                    <Plus className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">Quick Create Item</h3>
                    <p className="text-[11px] text-[#64748B]">
                      Barcode not found in catalog. Save & immediately attach to this bill.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCreateOpen(false);
                    setQuickCreateTargetRowId(null);
                  }}
                  className="p-1.5 rounded-xl bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveQuickCreateItem} className="flex-1 overflow-y-auto p-5 space-y-3.5 text-xs">
                {quickCreateError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[#E11D48] text-xs font-medium flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{quickCreateError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                      Barcode *
                    </label>
                    <div className="relative">
                      <Barcode className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
                      <input
                        type="text"
                        value={qcBarcode}
                        onChange={(e) => setQcBarcode(e.target.value)}
                        placeholder="Scanned barcode"
                        className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F4F6F9] focus:bg-white font-mono text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                      HSN / SAC Code
                    </label>
                    <input
                      type="text"
                      value={qcHsn}
                      onChange={(e) => setQcHsn(e.target.value)}
                      placeholder="e.g. 1905"
                      maxLength={8}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] font-mono text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                    Product Name *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={qcName}
                    onChange={(e) => setQcName(e.target.value)}
                    placeholder="e.g. Britannia Good Day Cashew 200g"
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                      Category
                    </label>
                    <select
                      value={qcCategory}
                      onChange={(e) => {
                        setQcCategory(e.target.value);
                        setQcSubCategory('');
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                    >
                      <option value="">Select Category</option>
                      {storeCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                      Subcategory
                    </label>
                    <select
                      value={qcSubCategory}
                      onChange={(e) => setQcSubCategory(e.target.value)}
                      disabled={!qcCategory}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA] disabled:opacity-50"
                    >
                      <option value="">Select Subcategory</option>
                      {(qcCategory ? storeSubCategories[qcCategory] || [] : []).map((sub) => (
                        <option key={sub} value={sub}>
                          {sub}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                      Unit
                    </label>
                    <select
                      value={qcUnit}
                      onChange={(e) => setQcUnit(e.target.value)}
                      className="w-full px-2 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                    >
                      <option value="pcs">pcs</option>
                      <option value="kg">kg</option>
                      <option value="gm">gm</option>
                      <option value="ltr">ltr</option>
                      <option value="box">box</option>
                      <option value="pack">pack</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                      GST %
                    </label>
                    <select
                      value={qcGstRate}
                      onChange={(e) => setQcGstRate(Number(e.target.value) || 0)}
                      className="w-full px-2 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                    >
                      {[0, 5, 12, 18, 28].map((slab) => (
                        <option key={slab} value={slab}>
                          {slab}%
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                      MRP (₹)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={qcMrp}
                      onChange={(e) => setQcMrp(sanitizeDecimalInput(e.target.value))}
                      placeholder="0.00"
                      className="w-full px-2.5 py-2 rounded-xl border border-[#E2E8F0] font-mono text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                      Sell (₹)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={qcSellingPrice}
                      onChange={(e) => setQcSellingPrice(sanitizeDecimalInput(e.target.value))}
                      placeholder={qcMrp || '0.00'}
                      className="w-full px-2.5 py-2 rounded-xl border border-[#E2E8F0] font-mono text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#1E293B] uppercase mb-1">
                      Buy (₹)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={qcPurchasePrice}
                      onChange={(e) => setQcPurchasePrice(sanitizeDecimalInput(e.target.value))}
                      placeholder="0.00"
                      className="w-full px-2.5 py-2 rounded-xl border border-[#E2E8F0] font-mono text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      setQuickCreateTargetRowId(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-[#F4F6F9] hover:bg-slate-200 text-[#1E293B] text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingQuickCreate}
                    className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  >
                    {isSavingQuickCreate && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save & Attach to Bill</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Brief Barcode Scan Feedback Toast */}
      {scanToast &&
        createPortal(
          <div className="fixed bottom-5 right-5 z-[120] max-w-sm bg-white border border-[#E2E8F0] rounded-2xl shadow-xl px-4 py-3 flex items-center gap-2.5">
            {scanToast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-[#0D9488] shrink-0" />
            ) : scanToast.type === 'info' ? (
              <Barcode className="w-4 h-4 text-[#4338CA] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#E11D48] shrink-0" />
            )}
            <span className="text-xs font-semibold text-[#0F172A]">{scanToast.message}</span>
            <button
              type="button"
              onClick={() => setScanToast(null)}
              className="p-0.5 text-[#64748B] hover:text-[#0F172A]"
              aria-label="Dismiss toast"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};
