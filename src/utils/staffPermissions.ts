import { StaffPermissionKey, StaffPermissions, StaffRolePreset } from '../types';

export interface StaffPermissionDefinition {
  key: StaffPermissionKey;
  label: string;
  description: string;
}

export interface StaffPermissionGroup {
  groupTitle: string;
  items: StaffPermissionDefinition[];
}

export const ALL_PERMISSION_KEYS: StaffPermissionKey[] = [
  'pos_billing',
  'pos_edit_price',
  'pos_apply_discount',
  'pos_clear_cart',
  'sales_history',
  'sales_vehicle_eway',
  'sales_nic_eway',
  'sales_credit_notes',
  'sales_delivery_challans',
  'products_view',
  'products_edit',
  'categories_manage',
  'purchase_view_cost',
  'purchase_create',
  'suppliers_manage',
  'purchase_payments',
];

export const STAFF_PERMISSION_GROUPS: StaffPermissionGroup[] = [
  {
    groupTitle: 'POS & Billing',
    items: [
      {
        key: 'pos_billing',
        label: 'Counter POS Billing',
        description: 'Open POS screen, add items, and generate bills',
      },
      {
        key: 'pos_edit_price',
        label: 'Edit Selling Price at POS',
        description: 'Tap unit rate pencil (✎) to override bill item price',
      },
      {
        key: 'pos_apply_discount',
        label: 'Apply Bill Discount',
        description: 'Enter invoice-level discount amount during checkout',
      },
      {
        key: 'pos_clear_cart',
        label: 'Clear / Cancel Active Cart',
        description: 'Clear active bill items or remove items from cart',
      },
    ],
  },
  {
    groupTitle: 'Sales & Dispatch',
    items: [
      {
        key: 'sales_history',
        label: 'Sale History',
        description: 'View past invoices and reprint receipts / WhatsApp bills',
      },
      {
        key: 'sales_vehicle_eway',
        label: 'Vehicle & E-Way Bill',
        description: 'Attach Vehicle No. and E-Way Bill No. on GST invoices',
      },
      {
        key: 'sales_nic_eway',
        label: 'NIC E-Way Bill Portal',
        description: 'Access NIC E-Way Bill dispatch tools & JSON details',
      },
      {
        key: 'sales_credit_notes',
        label: 'Credit Notes',
        description: 'Create and view GST Sales Credit Notes / Returns',
      },
      {
        key: 'sales_delivery_challans',
        label: 'Delivery Challans',
        description: 'Create and convert Delivery Challans',
      },
    ],
  },
  {
    groupTitle: 'Inventory & Purchase',
    items: [
      {
        key: 'products_view',
        label: 'View Products',
        description: 'Browse All Products catalog & stock quantities',
      },
      {
        key: 'products_edit',
        label: 'Add / Edit Products',
        description: 'Create, edit, or delete items and prices in Product Master',
      },
      {
        key: 'categories_manage',
        label: 'Manage Categories',
        description: 'Organize Categories, Subcategories & Pick-and-Drop mapping',
      },
      {
        key: 'purchase_view_cost',
        label: 'View Cost / Purchase Prices',
        description: 'See supplier cost rates, margins, and purchase prices',
      },
      {
        key: 'purchase_create',
        label: 'Create Purchase Bills',
        description: 'Upload purchase bills, ledger, and debit notes',
      },
      {
        key: 'suppliers_manage',
        label: 'Manage Suppliers',
        description: 'View, add, and update store vendors/suppliers',
      },
      {
        key: 'purchase_payments',
        label: 'Vendor Payments & Cheques',
        description: 'Record vendor payments and print CTS-2010 cheques',
      },
    ],
  },
];

export const ROLE_PRESETS: StaffRolePreset[] = [
  'Sales Biller',
  'Inventory Manager',
  'Store Supervisor',
  'Custom',
];

export const getPresetPermissions = (role: StaffRolePreset | string): StaffPermissions => {
  switch (role) {
    case 'Store Supervisor':
      return {
        pos_billing: true,
        pos_edit_price: true,
        pos_apply_discount: true,
        pos_clear_cart: true,
        sales_history: true,
        sales_vehicle_eway: true,
        sales_nic_eway: true,
        sales_credit_notes: true,
        sales_delivery_challans: true,
        products_view: true,
        products_edit: true,
        categories_manage: true,
        purchase_view_cost: true,
        purchase_create: true,
        suppliers_manage: true,
        purchase_payments: true,
      };
    case 'Inventory Manager':
      return {
        pos_billing: true,
        pos_edit_price: false,
        pos_apply_discount: false,
        pos_clear_cart: true,
        sales_history: true,
        sales_vehicle_eway: true,
        sales_nic_eway: false,
        sales_credit_notes: false,
        sales_delivery_challans: true,
        products_view: true,
        products_edit: true,
        categories_manage: true,
        purchase_view_cost: true,
        purchase_create: true,
        suppliers_manage: true,
        purchase_payments: false,
      };
    case 'Sales Biller':
    case 'Custom':
    default:
      return {
        pos_billing: true,
        pos_edit_price: false,
        pos_apply_discount: false,
        pos_clear_cart: true,
        sales_history: true,
        sales_vehicle_eway: false,
        sales_nic_eway: false,
        sales_credit_notes: false,
        sales_delivery_challans: false,
        products_view: true,
        products_edit: false,
        categories_manage: false,
        purchase_view_cost: false,
        purchase_create: false,
        suppliers_manage: false,
        purchase_payments: false,
      };
  }
};

export const normalizePermissions = (
  raw?: Partial<StaffPermissions> | null,
  fallbackRole: StaffRolePreset | string = 'Sales Biller'
): StaffPermissions => {
  const base = getPresetPermissions(fallbackRole);
  const result: StaffPermissions = { ...base };
  if (raw && typeof raw === 'object') {
    for (const key of ALL_PERMISSION_KEYS) {
      if (typeof raw[key] === 'boolean') {
        result[key] = Boolean(raw[key]);
      }
    }
  }
  return result;
};

export const hasCustomPowerOverrides = (
  permissions: Partial<StaffPermissions>,
  rolePreset: StaffRolePreset | string
): boolean => {
  if (rolePreset === 'Custom') return true;
  const presetDefaults = getPresetPermissions(rolePreset);
  const normalized = normalizePermissions(permissions, rolePreset);
  return ALL_PERMISSION_KEYS.some((key) => normalized[key] !== presetDefaults[key]);
};
