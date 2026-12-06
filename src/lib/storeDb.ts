import { supabase } from './supabase';

export const STAFF_SESSION_STORAGE_KEY = 'nivo_staff_session';

export const getActiveStaffToken = (): string | null => {
  try {
    const raw = localStorage.getItem(STAFF_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.staffToken && parsed?.staff?.id && parsed?.staff?.store_id) {
      return String(parsed.staffToken);
    }
    return null;
  } catch {
    return null;
  }
};

type StaffOp = 'select' | 'insert' | 'update' | 'upsert' | 'delete';

class StaffQueryBuilder implements PromiseLike<{ data: any; error: any }> {
  private table: string;
  private staffToken: string;
  private operation: StaffOp = 'select';
  private columns?: string;
  private payload?: any;
  private onConflict?: string;
  private filters: Array<{ type: string; col?: string; val?: any }> = [];
  private orders: Array<{ col: string; ascending: boolean }> = [];
  private limitNum?: number;
  private useSingle = false;
  private useMaybeSingle = false;

  constructor(table: string, staffToken: string) {
    this.table = table;
    this.staffToken = staffToken;
  }

  select(columns = '*') {
    if (this.operation === 'select') {
      this.operation = 'select';
    }
    this.columns = columns;
    return this;
  }

  insert(payload: any) {
    this.operation = 'insert';
    this.payload = payload;
    return this;
  }

  update(payload: any) {
    this.operation = 'update';
    this.payload = payload;
    return this;
  }

  upsert(payload: any, opts?: { onConflict?: string }) {
    this.operation = 'upsert';
    this.payload = payload;
    this.onConflict = opts?.onConflict;
    return this;
  }

  delete() {
    this.operation = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    this.filters.push({ type: 'eq', col, val });
    return this;
  }

  neq(col: string, val: any) {
    this.filters.push({ type: 'neq', col, val });
    return this;
  }

  in(col: string, val: any[]) {
    this.filters.push({ type: 'in', col, val });
    return this;
  }

  gte(col: string, val: any) {
    this.filters.push({ type: 'gte', col, val });
    return this;
  }

  lte(col: string, val: any) {
    this.filters.push({ type: 'lte', col, val });
    return this;
  }

  gt(col: string, val: any) {
    this.filters.push({ type: 'gt', col, val });
    return this;
  }

  lt(col: string, val: any) {
    this.filters.push({ type: 'lt', col, val });
    return this;
  }

  is(col: string, val: any) {
    this.filters.push({ type: 'is', col, val });
    return this;
  }

  ilike(col: string, val: any) {
    this.filters.push({ type: 'ilike', col, val });
    return this;
  }

  or(expr: string) {
    this.filters.push({ type: 'or', val: expr });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.limitNum = n;
    return this;
  }

  single() {
    this.useSingle = true;
    return this;
  }

  maybeSingle() {
    this.useMaybeSingle = true;
    return this;
  }

  private async execute(): Promise<{ data: any; error: any }> {
    try {
      const res = await fetch('/api/staff-data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.staffToken}`,
        },
        body: JSON.stringify({
          table: this.table,
          operation: this.operation,
          columns: this.columns,
          payload: this.payload,
          onConflict: this.onConflict,
          filters: this.filters,
          orders: this.orders,
          limit: this.limitNum,
          single: this.useSingle,
          maybeSingle: this.useMaybeSingle,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const extractedError =
          json?.error && typeof json.error === 'object'
            ? json.error
            : {
                message:
                  (typeof json?.error === 'string' ? json.error : null) ||
                  json?.message ||
                  `Staff data request failed (${res.status})`,
              };
        return {
          data: null,
          error: extractedError,
        };
      }
      return {
        data: json?.data ?? null,
        error: json?.error ?? null,
      };
    } catch (err: any) {
      return {
        data: null,
        error: { message: err?.message || 'Network error connecting to /api/staff-data' },
      };
    }
  }

  then<TResult1 = { data: any; error: any }, TResult2 = never>(
    onfulfilled?:
      | ((value: { data: any; error: any }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

/**
 * Store-scoped database gateway:
 * - When a Staff session token is active in localStorage, executes via /api/staff-data
 *   with server-side RBAC + store_id verification.
 * - Otherwise delegates directly to the authenticated Owner's Supabase client.
 */
export const storeDb = {
  from(table: string): any {
    const staffToken = getActiveStaffToken();
    if (staffToken) {
      return new StaffQueryBuilder(table, staffToken);
    }
    return supabase.from(table);
  },
};
