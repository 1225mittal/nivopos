export type BusinessCategory =
  | 'Kirana & Grocery'
  | 'Departmental Store & Supermarket'
  | 'FMCG & Wholesale Distributor'
  | 'Dairy, Bakery & Fresh Produce'
  | 'Electronics, Mobile & Hardware'
  | 'Apparel, Footwear & Lifestyle'
  | 'Packaging & D2C Brand'
  | 'Pharmacy & Healthcare'
  | 'Restaurant & Cloud Kitchen'
  | 'Other Retail & Trading';

export const BUSINESS_CATEGORIES: BusinessCategory[] = [
  'Kirana & Grocery',
  'Departmental Store & Supermarket',
  'FMCG & Wholesale Distributor',
  'Dairy, Bakery & Fresh Produce',
  'Packaging & D2C Brand',
  'Electronics, Mobile & Hardware',
  'Apparel, Footwear & Lifestyle',
  'Pharmacy & Healthcare',
  'Restaurant & Cloud Kitchen',
  'Other Retail & Trading',
];

export interface ChequeCalibrationOffsets {
  date_x?: number;
  date_y?: number;
  payee_x?: number;
  payee_y?: number;
  words_x?: number;
  words_y?: number;
  amount_x?: number;
  amount_y?: number;
  ac_payee_x?: number;
  ac_payee_y?: number;
}

export interface StoreBankAccount {
  id: string;
  bank_name: string;
  account_holder: string;
  account_number: string;
  ifsc_code: string;
  branch?: string;
  is_default?: boolean;
  calibration?: ChequeCalibrationOffsets;
}

export interface StoreProfile {
  id: string;
  full_name?: string;
  business_name?: string;
  owner_name?: string;
  store_name?: string;
  phone?: string;
  email?: string;
  city?: string;
  business_type?: string;
  business_category?: string;
  role?: string;
  is_approved?: boolean;
  upi_id?: string;
  gstin?: string;
  store_address?: string;
  logo_url?: string;
  bank_accounts?: StoreBankAccount[];
  plan_name?: string;
  subscription_status?: string;
  billing_cycle?: string;
  next_renewal_date?: string;
  last_login_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface Product {
  id: string;
  store_id: string;
  name: string;
  barcode?: string;
  carton_barcode?: string | null;
  hsn_code?: string;
  image_url?: string;
  category?: string;
  sub_category?: string;
  unit: 'pcs' | 'kg' | 'ltr' | 'pack' | 'box' | string;
  mrp: number;
  selling_price: number;
  purchase_price?: number;
  gst_rate: number;
  gst_inclusive?: boolean;
  stock_qty: number;
  low_stock_alert: number;
  pcs_per_box?: number;
  total_sold_qty?: number;
  bill_appearances?: number;
  last_sold_at?: string | null;
  created_at?: string;
}

export interface ProductCategory {
  id: string;
  store_id: string;
  name: string;
  icon_key?: string | null;
  sort_order?: number;
  created_at?: string;
}

export interface ProductSubcategory {
  id: string;
  store_id: string;
  category_id: string;
  name: string;
  sort_order?: number;
  created_at?: string;
}

export interface ProductPairAffinity {
  id?: string;
  store_id: string;
  product_a_id: string;
  product_b_id: string;
  pair_count: number;
  last_paired_at?: string | null;
}

export interface Supplier {
  id?: string;
  store_id: string;
  name: string;
  gstin?: string | null;
  address?: string | null;
  contact?: string | null;
  phone?: string | null;
  email?: string | null;
  fssai?: string | null;
  fssai_number?: string | null;
  bank_name?: string | null;
  account_number?: string | null;
  ifsc_code?: string | null;
  branch_name?: string | null;
  bank_branch?: string | null;
  upi_id?: string | null;
  created_at?: string;
}

export interface Invoice {
  id: string;
  store_id: string;
  invoice_number: string;
  bill_number?: string;
  bill_date?: string;
  invoice_date?: string;
  customer_name?: string;
  customer_phone?: string;
  customer_gstin?: string | null;
  buyer_gstin?: string | null;
  gstin?: string | null;
  customer_address?: string | null;
  buyer_address?: string | null;
  address?: string | null;
  vehicle_number?: string | null;
  eway_bill_number?: string | null;
  delivery_challan_id?: string | null;
  billed_by_staff_id?: string | null;
  billed_by_staff_name?: string | null;
  payment_mode: 'UPI' | 'UPI QR' | 'Cash' | 'Card' | 'Udhar Khata' | string;
  bank_account_label?: string | null;
  subtotal: number;
  total_gst: number;
  discount_amount: number;
  grand_total: number;
  status: 'paid' | 'unpaid' | string;
  receipt_url?: string;
  created_at: string;
  invoice_items?: InvoiceItem[];
  items_json?: any[];
}

export interface InvoiceItem {
  id?: string;
  invoice_id?: string;
  store_id: string;
  product_id?: string | null;
  product_name: string;
  hsn_code?: string | null;
  hsn?: string | null;
  unit?: string;
  mrp?: number;
  qty: number;
  unit_price: number;
  gst_rate: number;
  gst_amount: number;
  line_total: number;
}

export interface HQAdmin {
  id?: string;
  user_id: string;
  is_active: boolean;
  email?: string;
  name?: string;
  created_at?: string;
}

export interface SubscriptionPayment {
  id: string;
  store_id?: string;
  store_name?: string;
  owner_name?: string;
  plan_purchased?: string;
  amount: number;
  transaction_id: string;
  payment_date: string;
  billing_cycle?: 'Free Beta' | 'Monthly' | 'Yearly' | string;
  status: 'success' | 'completed' | 'pending' | 'failed' | string;
  created_at?: string;
}

export type AuthMode = 'signin' | 'signup';
export type AuthMethod = 'phone' | 'email';
export type ActiveTab =
  | 'pos'
  | 'products'
  | 'categories'
  | 'staff-team'
  | 'purchase-bills'
  | 'purchases'
  | 'sales'
  | 'credit-notes'
  | 'delivery-challans'
  | 'settings';

export interface PurchaseBillItem {
  id?: string;
  item_id?: string | null;
  product_id?: string | null;
  name: string;
  qty: number | string;
  free_qty?: number | string;
  unit: string;
  purchase_price: number | string;
  selling_price?: number | string | null;
  gst_rate: number | string;
  total_amount: number | string;
  // Groq OCR enriched fields
  item_name?: string;
  hsn_code?: string;
  mrp?: number | string | null;
  purchase_rate?: number | string;
  discount?: number | string;
  discount_percent?: number | string;
  disc_mode?: 'amount' | 'percent';
  price_without_tax?: number | string;
  price_after_tax?: number | string;
  quantity?: number | string;
  amount?: number | string;
  barcode?: string;
  image_url?: string;
  category?: string;
  sub_category?: string;
  bill_line_total?: number | string;
  pcs_per_box?: number | string;
  sell_in_pcs?: boolean;
  piece_selling_price?: number | string | null;
  is_struck_through?: boolean;
  is_cut_short?: boolean;
}

export interface PurchaseBillData {
  supplier_name: string;
  seller_name?: string;
  supplier_gstin?: string;
  gstin?: string;
  supplier_address?: string;
  address?: string;
  supplier_contact?: string;
  phone?: string;
  supplier_email?: string;
  supplier_fssai?: string;
  bank_name?: string;
  account_number?: string;
  ifsc_code?: string;
  branch_name?: string;
  bank_branch?: string;
  upi_id?: string;
  bill_number: string;
  invoice_number?: string;
  bill_date: string;
  due_date?: string | null;
  invoice_date?: string;
  items: PurchaseBillItem[];
  subtotal: number;
  total_gst: number;
  tax_amount?: number;
  cash_discount_percent?: number;
  cash_discount_amount?: number;
  round_off?: number;
  grand_total: number;
  total_amount?: number;
}

export interface PurchaseBillRecord {
  id?: string;
  store_id: string;
  supplier_id?: string | null;
  supplier_name: string;
  supplier_gstin?: string;
  supplier_address?: string;
  supplier_contact?: string;
  supplier_email?: string;
  supplier_fssai?: string;
  bill_number: string;
  bill_date: string;
  due_date?: string | null;
  subtotal: number;
  total_gst: number;
  cash_discount_percent?: number;
  cash_discount_amount?: number;
  round_off?: number;
  grand_total: number;
  paid_amount?: number;
  paid_date?: string | null;
  payment_status?: 'paid' | 'partial' | 'unpaid' | string;
  total_items?: number;
  total_units?: number;
  bill_photo_urls?: string[];
  items_json?: PurchaseBillItem[];
  remarks?: string | null;
  short_claim_amount?: number;
  linked_debit_note_id?: string | null;
  created_at: string;
}

export interface PurchaseDebitNoteItem {
  product_id?: string | null;
  name: string;
  barcode?: string;
  carton_barcode?: string | null;
  hsn_code?: string;
  qty: number;
  unit: string;
  pcs_per_box?: number;
  stock_units_deducted: number;
  rate: number;
  gst_rate: number;
  taxable: number;
  gst_amount: number;
  total: number;
}

export interface PurchaseDebitNote {
  id: string;
  store_id: string;
  note_number: string;
  note_date: string;
  purchase_bill_id?: string | null;
  invoice_number?: string | null;
  supplier_id?: string | null;
  supplier_name: string;
  supplier_gstin?: string | null;
  reason: string;
  taxable_amount: number;
  gst_amount: number;
  total_amount: number;
  deduct_stock: boolean;
  remarks?: string;
  items_json?: PurchaseDebitNoteItem[];
  status: 'Issued' | 'Settled' | 'Cancelled' | string;
  created_at?: string;
  // UI aliases for backward compatibility
  date?: string;
  amount?: number;
  supplierName?: string;
  invoiceNumber?: string;
}

export interface VendorPayment {
  id: string;
  store_id: string;
  supplier_id: string;
  supplier_name: string;
  purchase_bill_id?: string | null;
  bill_number?: string | null;
  amount: number;
  payment_date: string;
  payment_mode: 'Cash' | 'UPI' | 'Cheque' | 'Bank Transfer' | 'NEFT' | string;
  bank_account_label?: string | null;
  reference_number?: string | null;
  notes?: string | null;
  created_at: string;
  // Cheque & CTS-2010 tracking fields
  payee_name?: string;
  cheque_number?: string | null;
  cheque_date?: string | null;
  cheque_status?: 'issued' | 'cleared' | 'cancelled' | string;
  is_ac_payee?: boolean;
  printed_at?: string | null;
  settled_bills?: Array<{ bill_id: string; invoice_number: string; settled_amount: number }>;
}

export interface SalesCreditNoteItem {
  id?: string;
  credit_note_id?: string;
  store_id?: string;
  original_invoice_id?: string | null;
  product_id?: string | null;
  product_name: string;
  hsn_code?: string | null;
  unit?: string;
  sold_qty?: number;
  already_returned_qty?: number;
  return_qty: number;
  unit_price: number;
  gst_rate: number;
  taxable_amount: number;
  gst_amount: number;
  line_total: number;
}

export interface SalesCreditNote {
  id: string;
  store_id: string;
  credit_note_number: string;
  credit_note_date: string;
  original_invoice_id?: string | null;
  original_invoice_number?: string | null;
  original_invoice_date?: string | null;
  customer_name: string;
  customer_phone?: string | null;
  customer_gstin?: string | null;
  customer_address?: string | null;
  reason: string;
  restock_items: boolean;
  settlement_mode: 'Cash' | 'UPI' | 'Adjust in Udhar Khata' | string;
  subtotal: number;
  total_gst: number;
  grand_total: number;
  remarks?: string | null;
  items_json?: SalesCreditNoteItem[];
  created_at?: string;
}

export interface DeliveryChallanItem {
  id?: string;
  challan_id?: string;
  store_id?: string;
  product_id?: string | null;
  product_name: string;
  hsn_code?: string | null;
  unit?: string;
  qty: number;
  unit_price: number;
  gst_rate: number;
  taxable_amount: number;
  gst_amount: number;
  line_total: number;
}

export interface DeliveryChallan {
  id: string;
  store_id: string;
  challan_number: string;
  challan_date: string;
  purpose: string;
  customer_name: string;
  customer_phone?: string | null;
  customer_gstin?: string | null;
  shipping_address?: string | null;
  vehicle_number?: string | null;
  eway_bill_number?: string | null;
  transporter_name?: string | null;
  deduct_stock: boolean;
  subtotal: number;
  total_gst: number;
  grand_total: number;
  status: 'Open' | 'Converted to Invoice' | string;
  converted_invoice_id?: string | null;
  converted_invoice_number?: string | null;
  items_json?: DeliveryChallanItem[];
  created_at?: string;
}

export type StaffRolePreset =
  | 'Sales Biller'
  | 'Inventory Manager'
  | 'Store Supervisor'
  | 'Custom';

export type StaffPermissionKey =
  | 'pos_billing'
  | 'pos_edit_price'
  | 'pos_apply_discount'
  | 'pos_clear_cart'
  | 'sales_history'
  | 'sales_vehicle_eway'
  | 'sales_nic_eway'
  | 'sales_credit_notes'
  | 'sales_delivery_challans'
  | 'products_view'
  | 'products_edit'
  | 'categories_manage'
  | 'purchase_view_cost'
  | 'purchase_create'
  | 'suppliers_manage'
  | 'purchase_payments';

export type StaffPermissions = Record<StaffPermissionKey, boolean>;

export interface StoreStaff {
  id: string;
  store_id: string;
  full_name: string;
  mobile: string;
  login_pin?: string;
  role_preset: StaffRolePreset | string;
  permissions: Partial<StaffPermissions>;
  is_custom_powers?: boolean;
  shift_start?: string;
  monthly_salary?: number | null;
  paid_leaves_total?: number | null;
  avatar_url?: string | null;
  is_active: boolean;
  last_login_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface StaffAttendance {
  id?: string;
  store_id: string;
  staff_id: string;
  attendance_date: string;
  clock_in?: string | null;
  clock_out?: string | null;
  status: 'Present' | 'Late' | 'Half-Day' | 'Absent' | string;
  source?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface StaffLeave {
  id: string;
  store_id: string;
  staff_id: string;
  leave_date: string;
  leave_type: 'Paid Leave' | 'Casual Leave' | 'Sick Leave' | 'Half-Day Leave' | string;
  reason?: string | null;
  status: 'Pending' | 'Approved' | 'Rejected' | string;
  owner_remarks?: string | null;
  reviewed_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface StaffSession {
  staff: StoreStaff;
  storeProfile: StoreProfile;
  staffToken: string;
  loggedInAt: string;
  attendance?: StaffAttendance | null;
}
