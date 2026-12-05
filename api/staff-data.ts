/**
 * Nivo POS - Serverless Store-Isolated Staff Data Proxy
 * File: api/staff-data.ts
 *
 * Enforces signed staff session verification, live is_active check,
 * per-table / per-operation RBAC permissions from store_staff.permissions,
 * strict store_id isolation on all queries/writes, and blocks restricted tables
 * such as store_staff, store_profiles, and hq_admins.
 */

import { createClient } from '@supabase/supabase-js';
import { verifyStaffToken } from './staff-auth';

type StaffOperation = 'select' | 'insert' | 'update' | 'upsert' | 'delete';

interface QueryFilter {
  type: 'eq' | 'neq' | 'in' | 'gte' | 'lte' | 'gt' | 'lt' | 'is' | 'ilike' | 'or';
  col?: string;
  val?: any;
}

interface StaffDataRequestBody {
  table: string;
  operation: StaffOperation;
  columns?: string;
  payload?: any;
  onConflict?: string;
  filters?: QueryFilter[];
  orders?: Array<{ col: string; ascending?: boolean }>;
  limit?: number;
  single?: boolean;
  maybeSingle?: boolean;
}

const ALLOWED_STORE_TABLES = new Set([
  'products',
  'product_categories',
  'product_subcategories',
  'invoices',
  'invoice_items',
  'sales_credit_notes',
  'sales_credit_note_items',
  'delivery_challans',
  'delivery_challan_items',
  'suppliers',
  'purchase_bills',
  'purchase_bill_items',
  'purchase_debit_notes',
  'vendor_payments',
  'product_pair_affinity',
  'staff_attendance',
  'staff_leaves',
]);

const GLOBAL_POOL_TABLE = 'global_product_images';

const BLOCKED_TABLES = new Set([
  'store_staff',
  'store_profiles',
  'hq_admins',
  'subscription_payments',
]);

const hasPerm = (perms: Record<string, any>, key: string): boolean => {
  return Boolean(perms && perms[key] === true);
};

const isOperationAuthorized = (
  table: string,
  op: StaffOperation,
  perms: Record<string, any>,
  payload?: any
): { allowed: boolean; reason?: string } => {
  if (table === GLOBAL_POOL_TABLE) {
    if (op === 'select') return { allowed: hasPerm(perms, 'products_view') || hasPerm(perms, 'products_edit') };
    if (op === 'insert' || op === 'upsert') return { allowed: hasPerm(perms, 'products_edit') };
    return { allowed: false, reason: 'Delete/update on shared pool is not permitted.' };
  }

  switch (table) {
    case 'products': {
      if (op === 'select') {
        return {
          allowed:
            hasPerm(perms, 'products_view') ||
            hasPerm(perms, 'products_edit') ||
            hasPerm(perms, 'pos_billing') ||
            hasPerm(perms, 'purchase_create'),
          reason: 'Missing product read permission.',
        };
      }
      if (op === 'insert' || op === 'delete') {
        return {
          allowed: hasPerm(perms, 'products_edit'),
          reason: 'Missing Add/Edit Products permission.',
        };
      }
      if (op === 'update' || op === 'upsert') {
        // Allow POS checkout stock/learning updates and inline selling_price override when permitted
        const keys = payload && typeof payload === 'object' ? Object.keys(payload) : [];
        const isPosStockOrLearningOnly =
          keys.length > 0 &&
          keys.every((k) =>
            ['stock_qty', 'total_sold_qty', 'bill_appearances', 'last_sold_at'].includes(k)
          );
        const isPosSellingPriceOnly =
          keys.length === 1 && keys[0] === 'selling_price';
        if (isPosStockOrLearningOnly && hasPerm(perms, 'pos_billing')) {
          return { allowed: true };
        }
        if (isPosSellingPriceOnly && hasPerm(perms, 'pos_edit_price')) {
          return { allowed: true };
        }
        if (hasPerm(perms, 'products_edit') || hasPerm(perms, 'categories_manage') || hasPerm(perms, 'purchase_create')) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: 'Missing permission to modify products.',
        };
      }
      return { allowed: false };
    }

    case 'product_categories':
    case 'product_subcategories': {
      if (op === 'select') {
        return {
          allowed:
            hasPerm(perms, 'pos_billing') ||
            hasPerm(perms, 'products_view') ||
            hasPerm(perms, 'categories_manage'),
        };
      }
      return {
        allowed: hasPerm(perms, 'categories_manage') || hasPerm(perms, 'products_edit'),
        reason: 'Missing Manage Categories permission.',
      };
    }

    case 'invoices':
    case 'invoice_items': {
      if (op === 'select') {
        return {
          allowed:
            hasPerm(perms, 'sales_history') ||
            hasPerm(perms, 'pos_billing') ||
            hasPerm(perms, 'sales_credit_notes'),
          reason: 'Missing Sale History / POS permission.',
        };
      }
      if (op === 'insert' || op === 'upsert') {
        return {
          allowed: hasPerm(perms, 'pos_billing') || hasPerm(perms, 'sales_delivery_challans'),
          reason: 'Missing Counter POS billing permission.',
        };
      }
      return {
        allowed: hasPerm(perms, 'sales_history'),
        reason: 'Invoice modification requires Sale History permission.',
      };
    }

    case 'sales_credit_notes':
    case 'sales_credit_note_items':
      return {
        allowed: hasPerm(perms, 'sales_credit_notes'),
        reason: 'Missing Credit Notes permission.',
      };

    case 'delivery_challans':
    case 'delivery_challan_items':
      return {
        allowed: hasPerm(perms, 'sales_delivery_challans'),
        reason: 'Missing Delivery Challans permission.',
      };

    case 'suppliers': {
      if (op === 'select') {
        return {
          allowed:
            hasPerm(perms, 'suppliers_manage') ||
            hasPerm(perms, 'purchase_create') ||
            hasPerm(perms, 'purchase_payments'),
        };
      }
      return {
        allowed: hasPerm(perms, 'suppliers_manage') || hasPerm(perms, 'purchase_create'),
        reason: 'Missing Manage Suppliers permission.',
      };
    }

    case 'purchase_bills':
    case 'purchase_bill_items':
    case 'purchase_debit_notes':
      return {
        allowed: hasPerm(perms, 'purchase_create'),
        reason: 'Missing Create Purchase Bills permission.',
      };

    case 'vendor_payments':
      return {
        allowed: hasPerm(perms, 'purchase_payments'),
        reason: 'Missing Vendor Payments permission.',
      };

    case 'product_pair_affinity':
      return {
        allowed: hasPerm(perms, 'pos_billing'),
        reason: 'Missing Counter POS billing permission.',
      };

    case 'staff_attendance': {
      // Staff can only view their own attendance records
      return { allowed: op === 'select', reason: 'Staff cannot alter attendance rows directly.' };
    }

    case 'staff_leaves': {
      // Staff can view and submit their own leave requests
      if (op === 'select' || op === 'insert') {
        return { allowed: true };
      }
      return { allowed: false, reason: 'Only Store Owners can approve, reject, or delete leave requests.' };
    }

    default:
      return { allowed: false, reason: 'Table access denied.' };
  }
};

const stripRestrictedColumns = (
  table: string,
  data: any,
  perms: Record<string, any>
): any => {
  if (!data) return data;
  if (table === 'products' && !hasPerm(perms, 'purchase_view_cost')) {
    const scrub = (row: any) => {
      if (!row || typeof row !== 'object') return row;
      const copy = { ...row };
      delete copy.purchase_price;
      return copy;
    };
    return Array.isArray(data) ? data.map(scrub) : scrub(data);
  }
  return data;
};

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, X-Requested-With'
  );

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ data: null, error: { message: 'Method Not Allowed. Use POST.' } });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      data: null,
      error: { message: 'Server Supabase configuration missing.' },
    });
  }

  const authHeader = String(req.headers?.authorization || '');
  const staffToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const verified = verifyStaffToken(staffToken, serviceRoleKey);
  if (!verified) {
    return res.status(401).json({
      data: null,
      error: { message: 'Invalid or expired staff session. Please sign in again.' },
    });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // Re-fetch live staff row so deactivated staff or updated powers take effect immediately
    const { data: liveStaff, error: staffErr } = await supabaseAdmin
      .from('store_staff')
      .select('id, store_id, full_name, role_preset, permissions, is_active')
      .eq('id', verified.staffId)
      .eq('store_id', verified.storeId)
      .eq('is_active', true)
      .maybeSingle();

    if (staffErr || !liveStaff) {
      return res.status(403).json({
        data: null,
        error: { message: 'Staff access revoked or deactivated by store owner.' },
      });
    }

    const body: StaffDataRequestBody =
      typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

    const table = String(body.table || '').trim();
    const operation = String(body.operation || 'select').trim() as StaffOperation;
    const perms = (liveStaff.permissions || {}) as Record<string, any>;

    if (BLOCKED_TABLES.has(table)) {
      return res.status(403).json({
        data: null,
        error: { message: `Access to ${table} is restricted to Store Owners.` },
      });
    }

    if (!ALLOWED_STORE_TABLES.has(table) && table !== GLOBAL_POOL_TABLE) {
      return res.status(403).json({
        data: null,
        error: { message: `Table "${table}" is not accessible from the Staff Portal.` },
      });
    }

    const authCheck = isOperationAuthorized(table, operation, perms, body.payload);
    if (!authCheck.allowed) {
      return res.status(403).json({
        data: null,
        error: { message: authCheck.reason || 'Permission denied.' },
      });
    }

    const storeId = liveStaff.store_id;
    const isGlobalPool = table === GLOBAL_POOL_TABLE;
    let q: any;

    if (operation === 'select') {
      q = supabaseAdmin.from(table).select(body.columns || '*');
    } else if (operation === 'insert') {
      const rows = Array.isArray(body.payload) ? body.payload : [body.payload];
      const scopedRows = rows.map((r: any) => {
        const copy = { ...(r || {}) };
        if (!isGlobalPool) copy.store_id = storeId;
        if (table === 'invoices') {
          copy.billed_by_staff_id = liveStaff.id;
          copy.billed_by_staff_name = liveStaff.full_name;
        }
        if (table === 'staff_leaves') {
          copy.staff_id = liveStaff.id;
          copy.status = 'Pending';
        }
        return copy;
      });
      q = supabaseAdmin.from(table).insert(Array.isArray(body.payload) ? scopedRows : scopedRows[0]);
      if (body.columns) q = q.select(body.columns);
    } else if (operation === 'upsert') {
      const rows = Array.isArray(body.payload) ? body.payload : [body.payload];
      const scopedRows = rows.map((r: any) => {
        const copy = { ...(r || {}) };
        if (!isGlobalPool) copy.store_id = storeId;
        return copy;
      });
      q = supabaseAdmin.from(table).upsert(
        Array.isArray(body.payload) ? scopedRows : scopedRows[0],
        body.onConflict ? { onConflict: body.onConflict } : undefined
      );
      if (body.columns) q = q.select(body.columns);
    } else if (operation === 'update') {
      const cleanPayload = { ...(body.payload || {}) };
      delete cleanPayload.store_id;
      delete cleanPayload.id;
      q = supabaseAdmin.from(table).update(cleanPayload);
      if (body.columns) q = q.select(body.columns);
    } else if (operation === 'delete') {
      q = supabaseAdmin.from(table).delete();
      if (body.columns) q = q.select(body.columns);
    } else {
      return res.status(400).json({ data: null, error: { message: `Invalid operation: ${operation}` } });
    }

    // Apply mandatory store_id scope on store-level tables
    if (!isGlobalPool && (operation === 'select' || operation === 'update' || operation === 'delete')) {
      q = q.eq('store_id', storeId);
      if (table === 'staff_attendance' || table === 'staff_leaves') {
        q = q.eq('staff_id', liveStaff.id);
      }
    }

    // Apply query filters safely (skipping any client-sent store_id eq since we enforce server-side storeId)
    for (const f of body.filters || []) {
      if (!f || !f.type) continue;
      if (f.col === 'store_id' && !isGlobalPool) continue;
      if (f.type === 'eq' && f.col) q = q.eq(f.col, f.val);
      else if (f.type === 'neq' && f.col) q = q.neq(f.col, f.val);
      else if (f.type === 'in' && f.col && Array.isArray(f.val)) q = q.in(f.col, f.val);
      else if (f.type === 'gte' && f.col) q = q.gte(f.col, f.val);
      else if (f.type === 'lte' && f.col) q = q.lte(f.col, f.val);
      else if (f.type === 'gt' && f.col) q = q.gt(f.col, f.val);
      else if (f.type === 'lt' && f.col) q = q.lt(f.col, f.val);
      else if (f.type === 'is' && f.col) q = q.is(f.col, f.val);
      else if (f.type === 'ilike' && f.col) q = q.ilike(f.col, f.val);
      else if (f.type === 'or' && typeof f.val === 'string') q = q.or(f.val);
    }

    for (const o of body.orders || []) {
      if (o?.col) {
        q = q.order(o.col, { ascending: o.ascending !== false });
      }
    }

    if (typeof body.limit === 'number' && body.limit > 0) {
      q = q.limit(body.limit);
    }

    if (body.single) q = q.single();
    else if (body.maybeSingle) q = q.maybeSingle();

    const { data, error } = await q;
    if (error) {
      return res.status(200).json({ data: null, error });
    }

    const sanitizedData = stripRestrictedColumns(table, data, perms);
    return res.status(200).json({ data: sanitizedData, error: null });
  } catch (err: any) {
    console.error('[api/staff-data] Exception:', err);
    return res.status(500).json({
      data: null,
      error: { message: err?.message || 'Staff data proxy error.' },
    });
  }
}
