import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import { StaffPermissionKey, StaffSession } from '../types';
import { supabase } from '../lib/supabase';
import { STAFF_SESSION_STORAGE_KEY } from '../lib/storeDb';
import { normalizePermissions } from '../utils/staffPermissions';

export interface StoreAuthContextValue {
  ownerUser: any | null;
  staffSession: StaffSession | null;
  effectiveStoreId: string | null;
  isOwner: boolean;
  hasPermission: (key: StaffPermissionKey) => boolean;
  setStaffSession: (session: StaffSession | null) => void;
  logoutStaff: () => Promise<void>;
  switchStaffPin: (
    pin: string,
    storeId?: string
  ) => Promise<{ success: boolean; session?: StaffSession; error?: string }>;
}

const StoreAuthContext = createContext<StoreAuthContextValue | null>(null);

export const readStoredStaffSession = (): StaffSession | null => {
  try {
    const raw = localStorage.getItem(STAFF_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.staff?.id && parsed?.staff?.store_id && parsed?.staffToken) {
      return parsed as StaffSession;
    }
    return null;
  } catch {
    return null;
  }
};

export const persistStoredStaffSession = (session: StaffSession | null) => {
  try {
    if (session) {
      localStorage.setItem(STAFF_SESSION_STORAGE_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(STAFF_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
};

export const StoreAuthProvider: React.FC<{
  ownerUser: any | null;
  staffSession: StaffSession | null;
  onStaffSessionChange: (next: StaffSession | null) => void;
  children: React.ReactNode;
}> = ({ ownerUser, staffSession, onStaffSessionChange, children }) => {
  const [switching, setSwitching] = useState(false);

  const setStaffSession = useCallback(
    (next: StaffSession | null) => {
      persistStoredStaffSession(next);
      onStaffSessionChange(next);
    },
    [onStaffSessionChange]
  );

  const logoutStaff = useCallback(async () => {
    const token = staffSession?.staffToken;
    if (token) {
      try {
        await fetch('/api/staff-auth', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'clock_out', staffToken: token }),
        });
      } catch (err) {
        console.warn('[AuthContext] Clock-out network note:', err);
      }
    }
    setStaffSession(null);
  }, [staffSession?.staffToken, setStaffSession]);

  const switchStaffPin = useCallback(
    async (
      pin: string,
      storeId?: string
    ): Promise<{ success: boolean; session?: StaffSession; error?: string }> => {
      if (switching) return { success: false, error: 'Already switching cashier...' };
      setSwitching(true);
      try {
        let bearer = staffSession?.staffToken || '';
        if (!bearer) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          bearer = session?.access_token || '';
        }

        const res = await fetch('/api/staff-auth', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          },
          body: JSON.stringify({
            action: 'switch_pin',
            pin,
            storeId: storeId || staffSession?.staff?.store_id || ownerUser?.id,
          }),
        });

        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success || !data?.staff) {
          return {
            success: false,
            error: data?.error || 'Invalid 4-digit cashier PIN.',
          };
        }

        const nextSession: StaffSession = {
          staff: data.staff,
          storeProfile: data.storeProfile,
          staffToken: data.staffToken,
          loggedInAt: new Date().toISOString(),
          attendance: data.attendance || null,
        };
        setStaffSession(nextSession);
        return { success: true, session: nextSession };
      } catch (err: any) {
        return {
          success: false,
          error: err?.message || 'Could not switch cashier PIN.',
        };
      } finally {
        setSwitching(false);
      }
    },
    [switching, staffSession, ownerUser?.id, setStaffSession]
  );

  const value = useMemo<StoreAuthContextValue>(() => {
    const hasStaff = Boolean(staffSession?.staff?.id && staffSession?.staff?.store_id);
    const isOwner = Boolean(ownerUser?.id) && !hasStaff;
    const effectiveStoreId = hasStaff
      ? staffSession!.staff.store_id
      : ownerUser?.id || null;

    const normalizedPerms = hasStaff
      ? normalizePermissions(
          staffSession!.staff.permissions,
          staffSession!.staff.role_preset
        )
      : null;

    const hasPermission = (key: StaffPermissionKey): boolean => {
      if (isOwner) return true;
      if (!normalizedPerms) return false;
      return Boolean(normalizedPerms[key]);
    };

    return {
      ownerUser,
      staffSession,
      effectiveStoreId,
      isOwner,
      hasPermission,
      setStaffSession,
      logoutStaff,
      switchStaffPin,
    };
  }, [ownerUser, staffSession, setStaffSession, logoutStaff, switchStaffPin]);

  return <StoreAuthContext.Provider value={value}>{children}</StoreAuthContext.Provider>;
};

export const useStoreAuthContext = (): StoreAuthContextValue => {
  const ctx = useContext(StoreAuthContext);
  if (!ctx) {
    // Safe fallback if a component is rendered outside StoreAuthProvider (defaults to Owner behavior)
    return {
      ownerUser: null,
      staffSession: null,
      effectiveStoreId: null,
      isOwner: true,
      hasPermission: () => true,
      setStaffSession: () => {},
      logoutStaff: async () => {},
      switchStaffPin: async () => ({ success: false, error: 'Auth context unavailable' }),
    };
  }
  return ctx;
};
