import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Plus,
  Camera,
  Printer,
  Share2,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  User,
  Phone,
  MapPin,
  Building2,
  Truck,
  Barcode,
  RotateCcw,
  Percent,
  Landmark,
  CreditCard,
  Banknote,
  BookOpen,
  Smartphone,
  Search,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import {
  Product,
  StoreProfile,
  Invoice,
  StoreBankAccount,
} from '../types';
import { ThermalReceipt } from '../components/ThermalReceipt';
import { A4TaxInvoice } from '../components/A4TaxInvoice';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { useStorePermissions } from '../hooks/useStorePermissions';
import {
  calculateInvoiceLineValues,
  getNextInvoiceNumber,
  getTodayLocalDateStr,
  buildInvoiceWhatsAppText,
} from '../utils/invoiceMath';
import { persistCheckoutLearningToSupabase } from '../utils/posLearningEngine';

interface SaleInvoiceRow {
  row_id: string;
  product_id: string | null;
  name: string;
  barcode: string;
  hsn_code: string;
  unit: string;
  qty: string;
  price: string;
  gst_rate: number;
  taxable_amount: number;
  gst_amount: number;
  line_total: number;
  available_stock?: number | null;
}

interface SavedCustomerParty {
  customer_name: string;
  customer_phone: string;
  customer_gstin: string;
  customer_address: string;
}

interface CreateSaleInvoiceProps {
  currentUser: any;
  userProfile: StoreProfile | null;
  onNavigateToProducts?: () => void;
  onNavigateToSettings?: () => void;
}

const createEmptyRow = (): SaleInvoiceRow => ({
  row_id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  product_id: null,
  name: '',
  barcode: '',
  hsn_code: '',
  unit: 'pcs',
  qty: '1',
  price: '',
  gst_rate: 5,
  taxable_amount: 0,
  gst_amount: 0,
  line_total: 0,
  available_stock: null,
});

const sanitizeDecimal = (val: string): string => {
  const cleaned = val.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  return parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : cleaned;
};

export const CreateSaleInvoice: React.FC<CreateSaleInvoiceProps> = ({
  currentUser,
  userProfile,
}) => {
  const { hasPermission, staffSession } = useStorePermissions();
  const canApplyDiscount = hasPermission('pos_apply_discount');
  const canEnterVehicleEway = hasPermission('sales_vehicle_eway');

  const [storeProducts, setStoreProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [recentParties, setRecentParties] = useState<SavedCustomerParty[]>([]);

  // Bill Metadata & Tax Regime
  const [billNumber, setBillNumber] = useState<string>(() => `INV-${new Date().getFullYear()}-0001`);
  const [billDate, setBillDate] = useState<string>(getTodayLocalDateStr);
  const [taxMode, setTaxMode] = useState<'inclusive' | 'exclusive'>('inclusive');

  // Party & Dispatch Details (mapped identically to PosBilling)
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [ewayBillNumber, setEwayBillNumber] = useState('');
  const [showPartyDropdown, setShowPartyDropdown] = useState(false);
  const [isSearchingGstin, setIsSearchingGstin] = useState(false);

  // Line Items
  const [rows, setRows] = useState<SaleInvoiceRow[]>(() => [createEmptyRow()]);
  const [activeProductDropdownRowId, setActiveProductDropdownRowId] = useState<string | null>(null);
  const productInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Totals & Settlement
  const [discountInput, setDiscountInput] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI' | 'Card' | 'Udhar Khata'>('Cash');
  const [bankAccounts, setBankAccounts] = useState<StoreBankAccount[]>(
    userProfile?.bank_accounts || []
  );
  const [selectedBankAccountLabel, setSelectedBankAccountLabel] = useState<string>(() => {
    const accounts = userProfile?.bank_accounts || [];
    const def = accounts.find((a) => a.is_default) || accounts[0];
    return def ? `${def.bank_name} - ••••${def.account_number.slice(-4)}` : '';
  });

  // Barcode Scanner State
  const [scannerOpen, setScannerOpen] = useState(false);

  // Submission & Post-Save A4 Modal State
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [modalPrintFormat, setModalPrintFormat] = useState<'a4' | 'thermal'>('a4');
  const [completedInvoice, setCompletedInvoice] = useState<Invoice | null>(null);
  const [completedItems, setCompletedItems] = useState<
    Array<{
      product_id?: string | null;
      name: string;
      hsn_code?: string;
      unit: string;
      price: number;
      qty: number;
      gst_rate: number;
      taxable_amount: number;
      gst_amount: number;
      line_total: number;
    }>
  >([]);
  const [modalPhone, setModalPhone] = useState('');

  const businessName =
    userProfile?.business_name || userProfile?.store_name || 'Nivo Store';

  // Sync bank accounts when profile loads
  useEffect(() => {
    if (userProfile?.bank_accounts && Array.isArray(userProfile.bank_accounts)) {
      setBankAccounts(userProfile.bank_accounts);
      if (!selectedBankAccountLabel && userProfile.bank_accounts.length > 0) {
        const def =
          userProfile.bank_accounts.find((a) => a.is_default) || userProfile.bank_accounts[0];
        if (def) {
          setSelectedBankAccountLabel(`${def.bank_name} - ••••${def.account_number.slice(-4)}`);
        }
      }
    }
  }, [userProfile, selectedBankAccountLabel]);

  // Initial Store Data Fetch: Products, Next Invoice Number, Recent Parties, Store Bank Accounts
  useEffect(() => {
    if (!currentUser?.id) return;
    const storeId = currentUser.id;
    let cancelled = false;

    const loadInitial = async () => {
      try {
        setLoadingProducts(true);
        const [prodRes, invRes, profileRes] = await Promise.all([
          supabase
            .from('products')
            .select('*')
            .eq('store_id', storeId)
            .order('name', { ascending: true }),
          supabase
            .from('invoices')
            .select('invoice_number, customer_name, customer_phone, customer_gstin, customer_address, created_at')
            .eq('store_id', storeId)
            .order('created_at', { ascending: false })
            .limit(40),
          supabase
            .from('store_profiles')
            .select('*')
            .eq('id', storeId)
            .maybeSingle(),
        ]);

        if (cancelled) return;

        if (!prodRes.error && Array.isArray(prodRes.data)) {
          setStoreProducts(prodRes.data as Product[]);
        }

        if (!invRes.error && Array.isArray(invRes.data) && invRes.data.length > 0) {
          const latestInvNum = invRes.data[0]?.invoice_number;
          if (latestInvNum) {
            setBillNumber(getNextInvoiceNumber(latestInvNum));
          }

          // Deduplicate recent named customers/parties
          const seen = new Set<string>();
          const parties: SavedCustomerParty[] = [];
          for (const row of invRes.data) {
            const name = String(row.customer_name || '').trim();
            if (!name || name.toLowerCase() === 'counter customer' || name.toLowerCase() === 'walk-in') {
              continue;
            }
            const key = `${name.toLowerCase()}::${String(row.customer_phone || '').trim()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            parties.push({
              customer_name: name,
              customer_phone: String(row.customer_phone || '').trim(),
              customer_gstin: String(row.customer_gstin || '').trim(),
              customer_address: String(row.customer_address || '').trim(),
            });
            if (parties.length >= 25) break;
          }
          setRecentParties(parties);
        }

        if (!profileRes.error && Array.isArray(profileRes.data?.bank_accounts)) {
          const accs = profileRes.data.bank_accounts as StoreBankAccount[];
          if (accs.length > 0) {
            setBankAccounts(accs);
            setSelectedBankAccountLabel((prev) => {
              if (prev) return prev;
              const def = accs.find((a) => a.is_default) || accs[0];
              return def ? `${def.bank_name} - ••••${def.account_number.slice(-4)}` : '';
            });
          }
        }
      } catch (err) {
        console.warn('[CreateSaleInvoice] Initial load note:', err);
      } finally {
        if (!cancelled) setLoadingProducts(false);
      }
    };

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  // Recalculate all rows when Tax Mode toggles
  const handleToggleTaxMode = useCallback((nextMode: 'inclusive' | 'exclusive') => {
    setTaxMode(nextMode);
    setRows((prev) =>
      prev.map((row) => {
        const vals = calculateInvoiceLineValues(
          parseFloat(row.price) || 0,
          parseFloat(row.qty) || 0,
          row.gst_rate,
          nextMode
        );
        return { ...row, ...vals };
      })
    );
  }, []);

  // Re-usable row math helper
  const recalculateRow = useCallback(
    (row: SaleInvoiceRow, modeOverride?: 'inclusive' | 'exclusive'): SaleInvoiceRow => {
      const vals = calculateInvoiceLineValues(
        parseFloat(row.price) || 0,
        parseFloat(row.qty) || 0,
        row.gst_rate,
        modeOverride || taxMode
      );
      return { ...row, ...vals };
    },
    [taxMode]
  );

  // Select product into a specific row
  const handleSelectProductForRow = useCallback(
    (rowId: string, product: Product) => {
      const unitPrice = Number(product.selling_price || product.mrp || 0);
      const gst = Number(product.gst_rate) || 0;
      setRows((prev) =>
        prev.map((row) => {
          if (row.row_id !== rowId) return row;
          const nextRow: SaleInvoiceRow = {
            ...row,
            product_id: product.id,
            name: product.name,
            barcode: product.barcode || '',
            hsn_code: product.hsn_code || '',
            unit: product.unit || 'pcs',
            price: unitPrice > 0 ? String(unitPrice) : '',
            gst_rate: gst,
            available_stock: product.stock_qty,
          };
          return recalculateRow(nextRow);
        })
      );
      setActiveProductDropdownRowId(null);
    },
    [recalculateRow]
  );

  // Update row field cleanly
  const handleUpdateRow = useCallback(
    (
      rowId: string,
      field: 'name' | 'hsn_code' | 'qty' | 'price' | 'gst_rate',
      rawVal: string | number
    ) => {
      setRows((prev) =>
        prev.map((row) => {
          if (row.row_id !== rowId) return row;
          const next = { ...row };
          if (field === 'name') {
            next.name = String(rawVal);
            // Detach product_id if name diverged completely from linked product
            if (next.product_id) {
              const linked = storeProducts.find((p) => p.id === next.product_id);
              if (linked && linked.name.toLowerCase() !== next.name.trim().toLowerCase()) {
                next.product_id = null;
                next.available_stock = null;
              }
            }
          } else if (field === 'hsn_code') {
            next.hsn_code = String(rawVal).replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
          } else if (field === 'qty') {
            next.qty = sanitizeDecimal(String(rawVal));
          } else if (field === 'price') {
            next.price = sanitizeDecimal(String(rawVal));
          } else if (field === 'gst_rate') {
            next.gst_rate = Number(rawVal) || 0;
          }
          return recalculateRow(next);
        })
      );
    },
    [storeProducts, recalculateRow]
  );

  // Add new row (and focus its product input cleanly)
  const handleAddRow = useCallback(() => {
    const newRow = createEmptyRow();
    setRows((prev) => [...prev, newRow]);
    window.setTimeout(() => {
      productInputRefs.current[newRow.row_id]?.focus();
    }, 40);
  }, []);

  const handleRemoveRow = useCallback((rowId: string) => {
    setRows((prev) => {
      const next = prev.filter((r) => r.row_id !== rowId);
      return next.length > 0 ? next : [createEmptyRow()];
    });
  }, []);

  // Enter-to-add-row helper on Qty / Rate / GST fields
  const handleRowKeyDown = (e: React.KeyboardEvent, rowIndex: number) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (rowIndex === rows.length - 1) {
        handleAddRow();
      } else {
        const nextRow = rows[rowIndex + 1];
        if (nextRow) {
          productInputRefs.current[nextRow.row_id]?.focus();
        }
      }
    }
  };

  // Handle Barcode Scanner Detection
  const handleBarcodeDetected = useCallback(
    (code: string) => {
      const cleanCode = code.trim();
      if (!cleanCode) return;

      const matched = storeProducts.find(
        (p) => p.barcode && p.barcode.trim().toLowerCase() === cleanCode.toLowerCase()
      );

      if (!matched) {
        setFeedback({
          type: 'error',
          message: `No catalog product matched barcode "${cleanCode}". Search or enter item manually.`,
        });
        return;
      }

      setRows((prev) => {
        const existingIdx = prev.findIndex((r) => r.product_id === matched.id);
        if (existingIdx >= 0) {
          return prev.map((r, idx) => {
            if (idx !== existingIdx) return r;
            const nextQty = (parseFloat(r.qty) || 0) + 1;
            return recalculateRow({ ...r, qty: String(nextQty) });
          });
        }

        const blankIdx = prev.findIndex(
          (r) => !r.product_id && !r.name.trim() && !(parseFloat(r.price) > 0)
        );
        const unitPrice = Number(matched.selling_price || matched.mrp || 0);
        const built = recalculateRow({
          row_id:
            blankIdx >= 0
              ? prev[blankIdx].row_id
              : `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          product_id: matched.id,
          name: matched.name,
          barcode: matched.barcode || cleanCode,
          hsn_code: matched.hsn_code || '',
          unit: matched.unit || 'pcs',
          qty: '1',
          price: unitPrice > 0 ? String(unitPrice) : '',
          gst_rate: Number(matched.gst_rate) || 0,
          taxable_amount: 0,
          gst_amount: 0,
          line_total: 0,
          available_stock: matched.stock_qty,
        });

        if (blankIdx >= 0) {
          return prev.map((r, i) => (i === blankIdx ? built : r));
        }
        return [...prev, built];
      });

      setFeedback({
        type: 'success',
        message: `Scanned & added "${matched.name}" (${cleanCode})`,
      });
    },
    [storeProducts, recalculateRow]
  );

  // Repeat-buyer GSTIN lookup matching PosBilling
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
          if (prev.customer_name && !customerName.trim()) setCustomerName(prev.customer_name);
          if (prev.customer_phone && !customerPhone.trim()) setCustomerPhone(prev.customer_phone);
          if (prev.customer_address && !customerAddress.trim()) {
            setCustomerAddress(prev.customer_address);
          }
          setFeedback({
            type: 'success',
            message: `Auto-filled repeat buyer: ${prev.customer_name || cleanGstin}`,
          });
        }
      } catch (err) {
        console.warn('[CreateSaleInvoice] GSTIN lookup note:', err);
      } finally {
        setIsSearchingGstin(false);
      }
    }
  };

  // Filtered party suggestions
  const filteredParties = useMemo(() => {
    const q = customerName.trim().toLowerCase();
    if (!q) return recentParties.slice(0, 6);
    return recentParties
      .filter(
        (p) =>
          p.customer_name.toLowerCase().includes(q) ||
          p.customer_phone.includes(q) ||
          p.customer_gstin.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [recentParties, customerName]);

  // Valid billable line items
  const validRows = useMemo(
    () =>
      rows.filter(
        (r) => r.name.trim().length > 0 && (parseFloat(r.qty) || 0) > 0
      ),
    [rows]
  );

  // Totals matching PosBilling verbatim
  const taxableSubtotal = useMemo(() => {
    const sum = validRows.reduce((acc, item) => acc + (Number(item.taxable_amount) || 0), 0);
    return Math.round(sum * 100) / 100;
  }, [validRows]);

  const totalGst = useMemo(() => {
    const sum = validRows.reduce((acc, item) => acc + (Number(item.gst_amount) || 0), 0);
    return Math.round(sum * 100) / 100;
  }, [validRows]);

  const discount = canApplyDiscount ? Number(discountInput) || 0 : 0;
  const grandTotal = Math.round(Math.max(0, taxableSubtotal + totalGst - discount));
  const cgst = Math.round((totalGst / 2) * 100) / 100;
  const sgst = Math.round((totalGst - cgst) * 100) / 100;

  const storeStateCode = String(userProfile?.gstin || '').trim().slice(0, 2);
  const buyerStateCode = customerGstin.trim().slice(0, 2);
  const isInterState = Boolean(
    storeStateCode.length === 2 &&
      buyerStateCode.length === 2 &&
      storeStateCode !== buyerStateCode
  );

  const handleResetForm = () => {
    setRows([createEmptyRow()]);
    setDiscountInput('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerGstin('');
    setCustomerAddress('');
    setVehicleNumber('');
    setEwayBillNumber('');
    setBillDate(getTodayLocalDateStr());
    setFeedback(null);
  };

  // Share on WhatsApp
  const handleShareWhatsApp = useCallback(
    (
      customPhone?: string,
      inv?: Invoice,
      itms?: Array<{ name: string; qty: number; unit: string; line_total: number }>
    ) => {
      const targetInv = inv || completedInvoice;
      const targetItems = itms || completedItems;
      if (!targetInv) return;

      const text = buildInvoiceWhatsAppText(targetInv, targetItems, businessName);
      const rawPhone = (customPhone !== undefined ? customPhone : modalPhone) || '';
      const digits = rawPhone.replace(/\D/g, '');
      const phoneParam = digits.length === 10 ? `91${digits}` : digits;
      const url = phoneParam
        ? `https://wa.me/${phoneParam}?text=${encodeURIComponent(text)}`
        : `https://wa.me/?text=${encodeURIComponent(text)}`;
      window.open(url, '_blank');
    },
    [completedInvoice, completedItems, businessName, modalPhone]
  );

  // Save & Dispatch Invoice (identical Supabase pipeline to PosBilling.tsx)
  const handleSaveInvoice = async (mode: 'print' | 'whatsapp') => {
    if (!currentUser?.id) return;
    if (validRows.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Add at least 1 product / line item with Qty > 0 before saving.',
      });
      return;
    }

    setIsSaving(true);
    setFeedback(null);

    try {
      const invNumberToUse =
        billNumber.trim() || `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;
      const nowTime = new Date().toTimeString().slice(0, 8);
      const chosenDateStr = billDate || getTodayLocalDateStr();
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
        discount_amount: discount,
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

      // 2. Insert line items into public.invoice_items scoped strictly by store_id
      const normalizedCartItems = validRows.map((r) => ({
        product_id: r.product_id || null,
        name: r.name.trim(),
        hsn_code: r.hsn_code.trim() || undefined,
        unit: r.unit || 'pcs',
        price: parseFloat(r.price) || 0,
        qty: parseFloat(r.qty) || 1,
        gst_rate: Number(r.gst_rate) || 0,
        taxable_amount: r.taxable_amount,
        gst_amount: r.gst_amount,
        line_total: r.line_total,
      }));

      const itemsPayload = normalizedCartItems.map((item) => ({
        invoice_id: invoiceData.id,
        store_id: currentUser.id,
        product_id: item.product_id || null,
        product_name: item.name,
        hsn_code: item.hsn_code || null,
        qty: item.qty,
        unit_price: item.price,
        gst_rate: item.gst_rate,
        gst_amount: item.gst_amount,
        line_total: item.line_total,
      }));

      let { error: itemsErr } = await supabase.from('invoice_items').insert(itemsPayload);
      if (itemsErr && itemsErr.message?.includes('hsn_code')) {
        const fallbackPayload = itemsPayload.map(({ hsn_code: _unused, ...rest }) => rest);
        const retryItems = await supabase.from('invoice_items').insert(fallbackPayload);
        itemsErr = retryItems.error;
      }
      if (itemsErr) {
        console.warn('[CreateSaleInvoice] invoice_items insert note:', itemsErr.message);
      }

      // 3. Deduct stock_qty from public.products scoped strictly by store_id
      const qtyByProductId = new Map<string, number>();
      for (const item of normalizedCartItems) {
        if (item.product_id) {
          qtyByProductId.set(
            item.product_id,
            (qtyByProductId.get(item.product_id) || 0) + item.qty
          );
        }
      }

      for (const [prodId, totalDeductQty] of qtyByProductId.entries()) {
        const currentProd = storeProducts.find((p) => p.id === prodId);
        if (currentProd) {
          const newStock = Math.max(0, Number(currentProd.stock_qty) - totalDeductQty);
          await supabase
            .from('products')
            .update({ stock_qty: newStock })
            .eq('id', prodId)
            .eq('store_id', currentUser.id);
        }
      }

      setStoreProducts((prev) =>
        prev.map((p) => {
          const deducted = qtyByProductId.get(p.id);
          return deducted ? { ...p, stock_qty: Math.max(0, p.stock_qty - deducted) } : p;
        })
      );

      // Update checkout velocity silently
      const billedSnapshot = normalizedCartItems.map((i) => ({
        product_id: i.product_id,
        qty: i.qty,
      }));
      void persistCheckoutLearningToSupabase(
        currentUser.id,
        billedSnapshot,
        storeProducts,
        new Date().toISOString()
      );

      // 4. Open A4 Invoice Modal & dispatch print/WA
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
        tax_mode: taxMode,
        is_tax_inclusive: taxMode === 'inclusive',
      } as Invoice & { tax_mode?: string; is_tax_inclusive?: boolean };

      setCompletedInvoice(finalInvoiceObj);
      setCompletedItems(normalizedCartItems);
      setModalPhone(customerPhone.trim());
      setModalPrintFormat('a4');
      setReceiptModalOpen(true);

      if (mode === 'print') {
        window.setTimeout(() => window.print(), 350);
      } else if (mode === 'whatsapp') {
        window.setTimeout(
          () => handleShareWhatsApp(customerPhone.trim(), finalInvoiceObj, normalizedCartItems),
          300
        );
      }

      // Auto-increment Invoice # & reset form for next bill
      setBillNumber(getNextInvoiceNumber(invNumberToUse));
      setBillDate(getTodayLocalDateStr());
      setRows([createEmptyRow()]);
      setDiscountInput('');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerGstin('');
      setCustomerAddress('');
      setVehicleNumber('');
      setEwayBillNumber('');
      setFeedback({
        type: 'success',
        message: `Invoice ${invNumberToUse} saved (₹${grandTotal.toLocaleString('en-IN')}) & stock updated.`,
      });
    } catch (err: any) {
      console.error('[CreateSaleInvoice] Save invoice error:', err);
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to save sales invoice.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5 text-[#0F172A]">
      {/* Page Title & Tax Regime Bar */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-[#4338CA] shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-extrabold text-[#0F172A] tracking-tight">
              Create Sales Invoice (A4 Tax Invoice)
            </h1>
            <p className="text-xs text-[#64748B]">
              Non-counter B2B / B2C tabular billing • Saves to Invoices &amp; deducts live catalog stock
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Tax Incl. / Tax Excl. Toggle */}
          <div className="flex items-center p-1 bg-[#F4F6F9] border border-[#E2E8F0] rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => handleToggleTaxMode('inclusive')}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                taxMode === 'inclusive'
                  ? 'bg-[#4338CA] text-white shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Tax Incl.
            </button>
            <button
              type="button"
              onClick={() => handleToggleTaxMode('exclusive')}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                taxMode === 'exclusive'
                  ? 'bg-[#4338CA] text-white shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Tax Excl.
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetForm}
            className="px-3 py-2 rounded-xl bg-white hover:bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-semibold text-[#1E293B] flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Form</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 shadow-xs ${
            feedback.type === 'success'
              ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
              : feedback.type === 'info'
                ? 'bg-indigo-50 border-indigo-200 text-[#4338CA]'
                : 'bg-rose-50 border-rose-200 text-[#E11D48]'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================= BILL & PARTY HEADER CARD ================= */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
          <span className="text-xs font-bold uppercase tracking-wider text-[#0F172A] flex items-center gap-1.5">
            <Building2 className="w-4 h-4 text-[#4338CA]" />
            <span>Invoice &amp; Party / Dispatch Details</span>
          </span>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-[#64748B] uppercase">Invoice #</span>
              <input
                type="text"
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                className="w-36 px-2.5 py-1.5 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono font-bold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-[#64748B] uppercase">Date</span>
              <input
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono font-semibold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {/* Customer / Party Name + Repeat Buyer Picker */}
          <div className="lg:col-span-2 relative">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
              Customer / Party Name
            </label>
            <div className="relative">
              <User className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={customerName}
                onFocus={() => setShowPartyDropdown(true)}
                onBlur={() => window.setTimeout(() => setShowPartyDropdown(false), 180)}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  setShowPartyDropdown(true);
                }}
                placeholder="Walk-in / Party Name (Search repeat buyers)"
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>

            {showPartyDropdown && filteredParties.length > 0 && (
              <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#E2E8F0] rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-slate-100">
                {filteredParties.map((party, idx) => (
                  <button
                    key={`${party.customer_name}-${idx}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setCustomerName(party.customer_name);
                      if (party.customer_phone) setCustomerPhone(party.customer_phone);
                      if (party.customer_gstin) setCustomerGstin(party.customer_gstin);
                      if (party.customer_address) setCustomerAddress(party.customer_address);
                      setShowPartyDropdown(false);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-indigo-50/70 transition-colors"
                  >
                    <p className="text-xs font-bold text-[#0F172A] truncate">{party.customer_name}</p>
                    <p className="text-[10px] text-[#64748B] font-mono truncate">
                      {[party.customer_phone, party.customer_gstin].filter(Boolean).join(' • ') ||
                        party.customer_address ||
                        'Previous invoice buyer'}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Mobile */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
              Mobile Number
            </label>
            <div className="relative">
              <Phone className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
              <input
                type="tel"
                maxLength={10}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10-digit mobile"
                className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>
          </div>

          {/* Buyer GSTIN */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1 flex items-center justify-between">
              <span>Buyer GSTIN</span>
              {isSearchingGstin && <Loader2 className="w-3 h-3 animate-spin text-[#4338CA]" />}
            </label>
            <input
              type="text"
              maxLength={15}
              value={customerGstin}
              onChange={(e) => void handleGstinChange(e.target.value)}
              placeholder="15-char GSTIN"
              className="w-full px-3 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono uppercase text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
            />
          </div>

          {/* Vehicle No. */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
              Vehicle No.
            </label>
            <div className="relative">
              <Truck className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
              <input
                type="text"
                disabled={!canEnterVehicleEway}
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                placeholder="e.g. UP14AB1234"
                className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono uppercase text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA] disabled:opacity-50"
              />
            </div>
          </div>

          {/* E-Way Bill No. */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
              E-Way Bill No.
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={12}
              disabled={!canEnterVehicleEway}
              value={ewayBillNumber}
              onChange={(e) => setEwayBillNumber(e.target.value.replace(/\D/g, '').slice(0, 12))}
              placeholder="12-digit E-Way #"
              className="w-full px-3 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA] disabled:opacity-50"
            />
          </div>

          {/* Address (full row) */}
          <div className="sm:col-span-2 lg:col-span-6">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
              Billing / Shipping Address
            </label>
            <div className="relative">
              <MapPin className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={customerAddress}
                onChange={(e) => setCustomerAddress(e.target.value)}
                placeholder="Party billing / dispatch address (printed cleanly on A4 Tax Invoice)"
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* ================= LINE-ITEM ENTRY TABLE ================= */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl shadow-xs overflow-visible">
        <div className="px-4 sm:px-5 py-3.5 bg-[#F4F6F9]/70 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3 rounded-t-2xl">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              Line Items ({validRows.length} active / {rows.length} rows)
            </span>
            {loadingProducts && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B]">
                <Loader2 className="w-3 h-3 animate-spin text-[#4338CA]" />
                <span>Syncing catalog...</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Scan Barcode</span>
            </button>

            <button
              type="button"
              onClick={handleAddRow}
              className="px-3 py-1.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Add Item</span>
            </button>
          </div>
        </div>

        <div className="w-full overflow-x-auto lg:overflow-visible">
          <table className="w-full text-left text-xs min-w-[780px] lg:min-w-full">
            <thead className="bg-slate-50 text-[#64748B] uppercase tracking-wider text-[10px] font-bold border-b border-[#E2E8F0]">
              <tr>
                <th className="px-3 py-2.5 w-10">#</th>
                <th className="px-3 py-2.5 min-w-[260px]">Product / Item (Name, HSN or Barcode)</th>
                <th className="px-2.5 py-2.5 w-28">HSN</th>
                <th className="px-2.5 py-2.5 w-24">Qty</th>
                <th className="px-2.5 py-2.5 w-28">Rate (₹)</th>
                <th className="px-2.5 py-2.5 w-24">GST %</th>
                <th className="px-3 py-2.5 w-32 text-right">Amount (₹)</th>
                <th className="px-3 py-2.5 w-12 text-center">×</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, idx) => {
                const q = row.name.trim().toLowerCase();
                const matchingProducts =
                  activeProductDropdownRowId === row.row_id
                    ? (q
                        ? storeProducts.filter(
                            (p) =>
                              p.name.toLowerCase().includes(q) ||
                              (p.barcode && p.barcode.toLowerCase().includes(q)) ||
                              (p.hsn_code && p.hsn_code.toLowerCase().includes(q))
                          )
                        : storeProducts
                      ).slice(0, 10)
                    : [];

                return (
                  <tr key={row.row_id} className="hover:bg-slate-50/50 align-top">
                    <td className="px-3 py-3 font-mono font-bold text-[#64748B] pt-3.5">
                      {idx + 1}
                    </td>

                    {/* Searchable Product / Item Input */}
                    <td className="px-3 py-2 relative">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
                        <input
                          ref={(el) => {
                            productInputRefs.current[row.row_id] = el;
                          }}
                          type="text"
                          value={row.name}
                          onFocus={() => setActiveProductDropdownRowId(row.row_id)}
                          onBlur={() =>
                            window.setTimeout(
                              () =>
                                setActiveProductDropdownRowId((curr) =>
                                  curr === row.row_id ? null : curr
                                ),
                              180
                            )
                          }
                          onChange={(e) => {
                            handleUpdateRow(row.row_id, 'name', e.target.value);
                            setActiveProductDropdownRowId(row.row_id);
                          }}
                          placeholder="Type item name, HSN, or scan barcode..."
                          className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                        />
                      </div>

                      {row.product_id && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-[#64748B]">
                          <span className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-[#0D9488] font-bold">
                            Linked ({row.unit})
                          </span>
                          {row.available_stock !== null && row.available_stock !== undefined && (
                            <span className="font-mono">Stock: {row.available_stock}</span>
                          )}
                          {row.barcode && (
                            <span className="font-mono inline-flex items-center gap-0.5">
                              <Barcode className="w-3 h-3" />
                              {row.barcode}
                            </span>
                          )}
                        </div>
                      )}

                      {activeProductDropdownRowId === row.row_id && matchingProducts.length > 0 && (
                        <div className="absolute z-40 left-3 right-3 mt-1 bg-white border border-[#E2E8F0] rounded-xl shadow-xl max-h-60 overflow-y-auto divide-y divide-slate-100">
                          {matchingProducts.map((prod) => (
                            <button
                              key={prod.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleSelectProductForRow(row.row_id, prod);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-indigo-50/70 flex items-center justify-between gap-2 transition-colors"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#0F172A] truncate">
                                  {prod.name}
                                </p>
                                <p className="text-[10px] text-[#64748B] font-mono truncate">
                                  {[
                                    prod.hsn_code ? `HSN ${prod.hsn_code}` : null,
                                    prod.barcode ? `#${prod.barcode}` : null,
                                    `Stock: ${prod.stock_qty} ${prod.unit || 'pcs'}`,
                                  ]
                                    .filter(Boolean)
                                    .join(' • ')}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="text-xs font-mono font-extrabold text-[#4338CA] block">
                                  ₹{Number(prod.selling_price || prod.mrp || 0).toFixed(2)}
                                </span>
                                <span className="text-[10px] font-mono text-[#0D9488]">
                                  GST {prod.gst_rate || 0}%
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </td>

                    {/* HSN */}
                    <td className="px-2.5 py-2">
                      <input
                        type="text"
                        maxLength={8}
                        value={row.hsn_code}
                        onChange={(e) => handleUpdateRow(row.row_id, 'hsn_code', e.target.value)}
                        onKeyDown={(e) => handleRowKeyDown(e, idx)}
                        placeholder="HSN"
                        className="w-full px-2.5 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                      />
                    </td>

                    {/* Qty */}
                    <td className="px-2.5 py-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.qty}
                        onChange={(e) => handleUpdateRow(row.row_id, 'qty', e.target.value)}
                        onKeyDown={(e) => handleRowKeyDown(e, idx)}
                        placeholder="1"
                        className="w-full px-2.5 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono font-bold text-[#0F172A] text-right focus:bg-white focus:outline-none focus:border-[#4338CA]"
                      />
                    </td>

                    {/* Rate (₹) */}
                    <td className="px-2.5 py-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.price}
                        onChange={(e) => handleUpdateRow(row.row_id, 'price', e.target.value)}
                        onKeyDown={(e) => handleRowKeyDown(e, idx)}
                        placeholder="0.00"
                        className="w-full px-2.5 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono font-bold text-[#0F172A] text-right focus:bg-white focus:outline-none focus:border-[#4338CA]"
                      />
                    </td>

                    {/* GST % */}
                    <td className="px-2.5 py-2">
                      <select
                        value={row.gst_rate}
                        onChange={(e) => handleUpdateRow(row.row_id, 'gst_rate', Number(e.target.value))}
                        onKeyDown={(e) => handleRowKeyDown(e, idx)}
                        className="w-full px-2 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono font-semibold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                      >
                        {[0, 5, 12, 18, 28].map((slab) => (
                          <option key={slab} value={slab}>
                            {slab}%
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Amount (₹) */}
                    <td className="px-3 py-2 text-right">
                      <p className="text-sm font-mono font-extrabold text-[#0F172A] pt-1">
                        ₹{row.line_total.toFixed(2)}
                      </p>
                      {row.line_total > 0 && (
                        <p className="text-[10px] font-mono text-[#64748B]">
                          Taxable ₹{row.taxable_amount.toFixed(2)} + ₹{row.gst_amount.toFixed(2)}
                        </p>
                      )}
                    </td>

                    {/* Remove */}
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(row.row_id)}
                        className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[#64748B] hover:text-[#E11D48] hover:bg-rose-50 transition-colors font-bold text-sm"
                        title="Remove line item"
                        aria-label="Remove line item"
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ================= BOTTOM TOTALS & A4 ACTION BAR ================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Payment Mode, Deposit Account & Discount */}
        <div className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
              Payment Mode
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'Cash', label: 'Cash', Icon: Banknote },
                  { id: 'UPI', label: 'UPI', Icon: Smartphone },
                  { id: 'Card', label: 'Card', Icon: CreditCard },
                  { id: 'Udhar Khata', label: 'Udhar', Icon: BookOpen },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = paymentMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPaymentMode(id)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      active
                        ? id === 'UPI'
                          ? 'bg-[#0D9488] text-white border-[#0D9488] shadow-xs'
                          : id === 'Udhar Khata'
                            ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                            : 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                        : 'bg-[#F4F6F9] border-[#E2E8F0] text-[#1E293B] hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
                Discount (₹)
              </label>
              <div className="relative">
                <Percent className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={!canApplyDiscount}
                  value={discountInput}
                  onChange={(e) => setDiscountInput(sanitizeDecimal(e.target.value))}
                  placeholder="0"
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-mono font-bold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA] disabled:opacity-50"
                />
              </div>
            </div>

            {(paymentMode === 'UPI' || paymentMode === 'Card') && bankAccounts.length > 0 && (
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-1 flex items-center gap-1">
                  <Landmark className="w-3 h-3 text-[#4338CA]" />
                  <span>Deposit Bank Account</span>
                </label>
                <select
                  value={selectedBankAccountLabel}
                  onChange={(e) => setSelectedBankAccountLabel(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                >
                  {bankAccounts.map((acc) => {
                    const label = `${acc.bank_name} - ••••${acc.account_number.slice(-4)}`;
                    return (
                      <option key={acc.id} value={label}>
                        {label}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Right: Tax Summary & Primary A4 / WhatsApp Save Actions */}
        <div className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between text-[#64748B]">
              <span>Taxable Subtotal ({taxMode === 'inclusive' ? 'Tax Incl.' : 'Tax Excl.'})</span>
              <span className="font-mono font-bold text-[#0F172A]">
                ₹{taxableSubtotal.toFixed(2)}
              </span>
            </div>

            {isInterState ? (
              <div className="flex items-center justify-between text-[#64748B]">
                <span>IGST Total</span>
                <span className="font-mono font-bold text-[#0D9488]">
                  +₹{totalGst.toFixed(2)}
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between text-[#64748B]">
                <span>GST (CGST ₹{cgst.toFixed(2)} + SGST ₹{sgst.toFixed(2)})</span>
                <span className="font-mono font-bold text-[#0D9488]">
                  +₹{totalGst.toFixed(2)}
                </span>
              </div>
            )}

            {discount > 0 && (
              <div className="flex items-center justify-between text-[#E11D48]">
                <span>Discount</span>
                <span className="font-mono font-bold">-₹{discount.toFixed(2)}</span>
              </div>
            )}

            <div className="pt-2.5 border-t border-[#E2E8F0] flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#0F172A]">Grand Total</span>
              <span className="text-2xl font-mono font-black text-[#4338CA]">
                ₹{grandTotal.toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={isSaving || validRows.length === 0}
              onClick={() => void handleSaveInvoice('print')}
              className="py-3 px-4 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              <span>Save &amp; Print A4 Bill</span>
            </button>

            <button
              type="button"
              disabled={isSaving || validRows.length === 0}
              onClick={() => void handleSaveInvoice('whatsapp')}
              className="py-3 px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-50"
            >
              <Share2 className="w-4 h-4" />
              <span>Save &amp; Share WA</span>
            </button>
          </div>
        </div>
      </div>

      {/* Camera Barcode Scanner Modal */}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
        title="Scan Barcode to Add Item"
        subtitle="Scans product & adds or increments line item on this Sales Invoice"
      />

      {/* ================= POST-SAVE A4 & THERMAL RECEIPT MODAL ================= */}
      {receiptModalOpen &&
        completedInvoice &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm overflow-y-auto">
            <div
              className={`relative w-full ${
                modalPrintFormat === 'a4' ? 'max-w-4xl' : 'max-w-md'
              } max-h-[90dvh] bg-white text-slate-900 rounded-3xl p-5 sm:p-7 shadow-2xl border border-slate-200 flex flex-col overflow-hidden`}
            >
              <div className="no-print flex items-center justify-between pb-3 border-b border-slate-200 shrink-0">
                <span className="text-xs font-bold text-[#0D9488] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Sales Invoice Saved &amp; Stock Updated!</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setReceiptModalOpen(false);
                    setCompletedInvoice(null);
                  }}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="no-print flex items-center justify-center p-1 bg-slate-100 rounded-xl border border-slate-200 text-xs font-bold gap-1 my-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setModalPrintFormat('a4')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-center transition-all ${
                    modalPrintFormat === 'a4'
                      ? 'bg-white text-[#4338CA] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  A4 Tax Invoice
                </button>
                <button
                  type="button"
                  onClick={() => setModalPrintFormat('thermal')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-center transition-all ${
                    modalPrintFormat === 'thermal'
                      ? 'bg-white text-[#4338CA] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  58mm Thermal Receipt
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50 border border-slate-200 rounded-2xl p-3">
                {modalPrintFormat === 'a4' ? (
                  <div className="w-full overflow-x-auto">
                    <A4TaxInvoice
                      storeProfile={userProfile}
                      invoice={completedInvoice}
                      items={completedItems}
                      productsLookup={storeProducts}
                    />
                  </div>
                ) : (
                  <div className="w-full max-w-[280px] mx-auto bg-white p-3 rounded-xl shadow-xs border border-slate-200">
                    <ThermalReceipt
                      storeProfile={userProfile}
                      invoice={completedInvoice}
                      items={completedItems}
                      productsLookup={storeProducts}
                    />
                  </div>
                )}
              </div>

              <div className="no-print pt-3 mt-3 space-y-2.5 border-t border-slate-200 shrink-0">
                <div className="flex gap-2">
                  <input
                    type="tel"
                    maxLength={10}
                    value={modalPhone}
                    onChange={(e) => setModalPhone(e.target.value.replace(/\D/g, ''))}
                    placeholder="WhatsApp 10-digit mobile"
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleShareWhatsApp(modalPhone)}
                    className="px-3.5 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-xs flex items-center gap-1.5 transition-colors shadow-sm shrink-0"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="py-2.5 px-3 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{modalPrintFormat === 'a4' ? 'Print A4 Invoice' : 'Print Receipt'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptModalOpen(false);
                      setCompletedInvoice(null);
                    }}
                    className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors"
                  >
                    + Create Next Bill
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Single Dedicated React Portal Print Container (#nivo-print-root) directly under document.body */}
      {completedInvoice &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="nivo-print-root">
            <style>
              {modalPrintFormat === 'a4'
                ? `@page { size: A4 portrait; margin: 0; }`
                : `@page { size: 58mm auto; margin: 0; }`}
            </style>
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

export default CreateSaleInvoice;
