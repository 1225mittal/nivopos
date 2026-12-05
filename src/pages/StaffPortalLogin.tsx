import React, { useState } from 'react';
import {
  Store,
  Phone,
  Lock,
  Delete,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  Building2,
} from 'lucide-react';
import { ActiveTab, StaffSession } from '../types';
import { normalizePermissions } from '../utils/staffPermissions';

export interface StaffPortalLoginProps {
  onLoginSuccess: (session: StaffSession, initialTab: ActiveTab) => void;
}

interface StoreChoice {
  storeId: string;
  storeName: string;
  city?: string;
  rolePreset: string;
}

export const getFirstPermittedPath = (session: StaffSession): string => {
  const perms = normalizePermissions(session.staff.permissions, session.staff.role_preset);
  if (perms.pos_billing) return '/pos';
  if (perms.products_view || perms.products_edit) return '/products';
  if (perms.sales_history) return '/sale-history';
  if (perms.purchase_create) return '/purchase/new';
  if (perms.suppliers_manage) return '/suppliers';
  if (perms.purchase_payments) return '/payments';
  if (perms.categories_manage) return '/categories';
  if (perms.sales_credit_notes) return '/credit-notes';
  if (perms.sales_delivery_challans) return '/delivery-challans';
  return '/pos';
};

export const getFirstPermittedTab = (session: StaffSession): ActiveTab => {
  const perms = normalizePermissions(session.staff.permissions, session.staff.role_preset);
  if (perms.pos_billing) return 'pos';
  if (perms.products_view || perms.products_edit) return 'products';
  if (perms.sales_history) return 'sales';
  if (perms.purchase_create) return 'purchases';
  if (perms.categories_manage) return 'categories';
  if (perms.sales_credit_notes) return 'credit-notes';
  if (perms.sales_delivery_challans) return 'delivery-challans';
  return 'pos';
};

export const StaffPortalLogin: React.FC<StaffPortalLoginProps> = ({ onLoginSuccess }) => {
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storeChoices, setStoreChoices] = useState<StoreChoice[] | null>(null);

  const handleDigitPress = (digit: string) => {
    if (loading) return;
    setError(null);
    setPin((prev) => (prev.length < 4 ? prev + digit : prev));
  };

  const handleBackspace = () => {
    if (loading) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClearPin = () => {
    if (loading) return;
    setError(null);
    setPin('');
  };

  const submitLogin = async (selectedStoreId?: string) => {
    const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
    if (cleanMobile.length !== 10) {
      setError('Enter your registered 10-digit mobile number.');
      return;
    }
    if (pin.length !== 4) {
      setError('Enter your 4-digit counter PIN.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/staff-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'login',
          mobile: cleanMobile,
          pin,
          storeId: selectedStoreId,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Invalid mobile number or 4-digit PIN.');
        return;
      }

      if (data.requiresStoreSelection && Array.isArray(data.stores)) {
        setStoreChoices(data.stores);
        return;
      }

      if (!data.staff || !data.staffToken) {
        setError('Incomplete staff session returned. Contact store owner.');
        return;
      }

      const session: StaffSession = {
        staff: data.staff,
        storeProfile: data.storeProfile || { id: data.staff.store_id },
        staffToken: data.staffToken,
        loggedInAt: new Date().toISOString(),
        attendance: data.attendance || null,
      };

      onLoginSuccess(session, getFirstPermittedTab(session));
    } catch (err: any) {
      setError(err?.message || 'Unable to connect to staff terminal.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-[#0F172A] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shrink-0">
            <Store className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-[#0F172A] tracking-tight truncate">
              Nivo POS • Counter Staff Terminal
            </h1>
            <p className="text-xs text-[#64748B] truncate">
              Sign in with mobile &amp; 4-digit PIN to clock in automatically
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-[#E11D48] text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {storeChoices ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#0F172A] uppercase tracking-wider">
                  Select Your Store Counter
                </p>
                <button
                  type="button"
                  onClick={() => setStoreChoices(null)}
                  className="text-xs font-semibold text-[#4338CA] hover:underline"
                >
                  Back
                </button>
              </div>
              <div className="space-y-2">
                {storeChoices.map((st) => (
                  <button
                    key={st.storeId}
                    type="button"
                    disabled={loading}
                    onClick={() => void submitLogin(st.storeId)}
                    className="w-full p-3.5 rounded-2xl border border-slate-200 hover:border-[#4338CA] bg-slate-50 hover:bg-indigo-50/60 flex items-center justify-between gap-3 text-left transition-all"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#4338CA] shrink-0">
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0F172A] truncate">
                          {st.storeName}
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate">
                          {st.rolePreset}
                          {st.city ? ` • ${st.city}` : ''}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#4338CA] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitLogin();
              }}
              className="space-y-4"
            >
              {/* 10-Digit Mobile Input */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                  10-Digit Mobile Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    required
                    autoFocus
                    value={mobile}
                    onChange={(e) => {
                      setError(null);
                      setMobile(e.target.value.replace(/\D/g, '').slice(0, 10));
                    }}
                    placeholder="9876543210"
                    className="w-full h-11 bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 text-sm font-mono font-bold text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white tracking-wider"
                  />
                </div>
              </div>

              {/* 4-Digit PIN Display */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                    4-Digit Staff PIN
                  </label>
                  <span className="text-[11px] text-[#0D9488] font-semibold flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    <span>Auto Clock-In</span>
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2.5">
                  {[0, 1, 2, 3].map((idx) => {
                    const filled = idx < pin.length;
                    return (
                      <div
                        key={idx}
                        className={`h-12 rounded-xl border-2 flex items-center justify-center text-xl font-black font-mono transition-all ${
                          filled
                            ? 'border-[#4338CA] bg-indigo-50/70 text-[#4338CA]'
                            : 'border-slate-200 bg-slate-50 text-slate-300'
                        }`}
                      >
                        {filled ? '•' : '—'}
                      </div>
                    );
                  })}
                </div>
                {/* Keyboard PIN typing support */}
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pin}
                  onChange={(e) => {
                    setError(null);
                    setPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  placeholder="Or type 4-digit PIN here..."
                  className="mt-2 w-full h-9 bg-slate-50 border border-slate-200 rounded-xl px-3 text-xs font-mono text-center text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                />
              </div>

              {/* Tactile Keypad (0-9, Clear, Backspace) */}
              <div className="grid grid-cols-3 gap-2 pt-1">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleDigitPress(d)}
                    className="h-12 rounded-xl bg-slate-50 hover:bg-indigo-50 active:bg-indigo-100 border border-slate-200 text-base font-extrabold font-mono text-[#0F172A] transition-colors"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleClearPin}
                  className="h-12 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-bold text-[#E11D48] transition-colors"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => handleDigitPress('0')}
                  className="h-12 rounded-xl bg-slate-50 hover:bg-indigo-50 active:bg-indigo-100 border border-slate-200 text-base font-extrabold font-mono text-[#0F172A] transition-colors"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleBackspace}
                  className="h-12 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 flex items-center justify-center transition-colors"
                  aria-label="Backspace PIN digit"
                >
                  <Delete className="w-5 h-5" />
                </button>
              </div>

              <button
                type="submit"
                disabled={loading || mobile.replace(/\D/g, '').length !== 10 || pin.length !== 4}
                className="w-full h-12 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 transition-colors"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Signing In &amp; Clocking In...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Sign In &amp; Clock In</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>

      <p className="mt-5 text-[11px] text-[#64748B] font-mono">
        staff.nivopos.in • Store-Isolated Counter Terminal
      </p>
    </div>
  );
};

export default StaffPortalLogin;
