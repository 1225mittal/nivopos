/**
 * Nivo POS - Serverless Staff PIN Auth & Daily Attendance Bridge
 * File: api/staff-auth.ts
 *
 * Handles staff mobile + 4-digit PIN authentication, multi-store selection,
 * counter cashier PIN switching, automatic IST daily attendance clock-in,
 * and clock-out updates using SUPABASE_SERVICE_ROLE_KEY.
 */

import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

const TOKEN_TTL_MS = 16 * 60 * 60 * 1000; // 16 hours

const getSigningSecret = (serviceRoleKey: string): string => {
  return process.env.STAFF_SESSION_SECRET || serviceRoleKey;
};

export const signStaffToken = (
  staffId: string,
  storeId: string,
  serviceRoleKey: string
): string => {
  const payload = {
    staffId,
    storeId,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret(serviceRoleKey))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
};

export const verifyStaffToken = (
  token: string,
  serviceRoleKey: string
): { staffId: string; storeId: string; exp: number } | null => {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret(serviceRoleKey))
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed?.staffId || !parsed?.storeId || !parsed?.exp) return null;
    if (Date.now() > Number(parsed.exp)) return null;
    return parsed;
  } catch {
    return null;
  }
};

const getIstClockInfo = () => {
  const nowUtc = new Date();
  const istMs = nowUtc.getTime() + 330 * 60 * 1000;
  const istDate = new Date(istMs);
  const attendanceDate = istDate.toISOString().slice(0, 10);
  const istMinutes = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
  return {
    attendanceDate,
    istMinutes,
    nowIso: nowUtc.toISOString(),
  };
};

const parseShiftStartMinutes = (shiftStart?: string | null): number => {
  const raw = String(shiftStart || '09:30').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return 9 * 60 + 30;
  const h = Math.min(23, Math.max(0, parseInt(match[1], 10)));
  const m = Math.min(59, Math.max(0, parseInt(match[2], 10)));
  return h * 60 + m;
};

const sanitizeMobile = (raw?: string): string => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    return digits.slice(-10);
  }
  return digits.slice(-10);
};

const fetchSafeStoreProfile = async (supabaseAdmin: any, storeId: string) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('store_profiles')
      .select('*')
      .eq('id', storeId)
      .maybeSingle();

    if (!error && data) {
      return {
        ...data,
        store_name:
          data.store_name ||
          data.business_name ||
          data.owner_name ||
          data.full_name ||
          'Nivo POS Store',
        business_name:
          data.business_name ||
          data.store_name ||
          data.owner_name ||
          data.full_name ||
          'Nivo POS Store',
      };
    }

    if (error) {
      console.warn('[api/staff-auth] fetchSafeStoreProfile note:', error.message);
    }

    // Fallback to Supabase Auth user metadata if store_profiles row isn't populated yet
    const { data: authRes } = await supabaseAdmin.auth.admin.getUserById(storeId);
    const meta = authRes?.user?.user_metadata || {};
    const fallbackName =
      meta.business_name || meta.store_name || meta.full_name || 'Nivo POS Store';
    return {
      id: storeId,
      store_name: fallbackName,
      business_name: fallbackName,
      full_name: meta.full_name || '',
      owner_name: meta.full_name || '',
      city: meta.city || '',
      phone: authRes?.user?.phone || meta.phone || '',
      email: authRes?.user?.email || '',
    };
  } catch (err: any) {
    console.warn('[api/staff-auth] fetchSafeStoreProfile fallback error:', err?.message);
    return { id: storeId, store_name: 'Nivo POS Store' };
  }
};

const upsertDailyAttendance = async (
  supabaseAdmin: any,
  storeId: string,
  staff: any
) => {
  const { attendanceDate, istMinutes, nowIso } = getIstClockInfo();
  const shiftMinutes = parseShiftStartMinutes(staff?.shift_start);
  const computedStatus = istMinutes > shiftMinutes + 15 ? 'Late' : 'Present';

  try {
    const { data: existing } = await supabaseAdmin
      .from('staff_attendance')
      .select('*')
      .eq('store_id', storeId)
      .eq('staff_id', staff.id)
      .eq('attendance_date', attendanceDate)
      .maybeSingle();

    if (existing) {
      const nextPayload: any = {
        clock_in: existing.clock_in || nowIso,
        status: existing.clock_in
          ? existing.status
          : existing.status && existing.status !== 'Absent'
            ? existing.status
            : computedStatus,
        source: existing.source || 'Staff Portal',
        updated_at: nowIso,
      };
      const { data: updated } = await supabaseAdmin
        .from('staff_attendance')
        .update(nextPayload)
        .eq('id', existing.id)
        .eq('store_id', storeId)
        .select('*')
        .maybeSingle();
      return updated || existing;
    }

    const { data: inserted } = await supabaseAdmin
      .from('staff_attendance')
      .upsert(
        {
          store_id: storeId,
          staff_id: staff.id,
          attendance_date: attendanceDate,
          clock_in: nowIso,
          status: computedStatus,
          source: 'Staff Portal',
          updated_at: nowIso,
        },
        { onConflict: 'store_id,staff_id,attendance_date' }
      )
      .select('*')
      .maybeSingle();

    return inserted || null;
  } catch (err: any) {
    console.warn('[api/staff-auth] Attendance upsert note:', err?.message);
    return null;
  }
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
    return res.status(405).json({ success: false, error: 'Method Not Allowed. Use POST.' });
  }

  try {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    if (!serviceRoleKey) {
      return res.status(500).json({
        success: false,
        error: 'Missing SUPABASE_SERVICE_ROLE_KEY in Vercel',
      });
    }
    if (!supabaseUrl) {
      return res.status(500).json({
        success: false,
        error: 'Missing SUPABASE_URL or VITE_SUPABASE_URL in Vercel',
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const action = String(body.action || '').trim();
    const pin = String(body.pin || '').trim();
    const mobile = sanitizeMobile(body.mobile);
    const requestedStoreId = body.storeId ? String(body.storeId).trim() : '';

    const authHeader = String(req.headers?.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    // 1. ACTION: LOGIN (Mobile + 4-Digit PIN)
    if (action === 'login') {
      if (mobile.length !== 10 || !/^\d{4}$/.test(pin)) {
        return res.status(400).json({
          success: false,
          error: 'Enter a valid 10-digit mobile number and 4-digit PIN.',
        });
      }

      let query = supabaseAdmin
        .from('store_staff')
        .select('*')
        .eq('mobile', mobile)
        .eq('login_pin', pin)
        .eq('is_active', true);

      if (requestedStoreId) {
        query = query.eq('store_id', requestedStoreId);
      }

      const { data: matches, error } = await query;
      if (error) {
        return res.status(500).json({ success: false, error: error.message });
      }

      if (!matches || matches.length === 0) {
        return res.status(401).json({
          success: false,
          error: 'Invalid mobile number or 4-digit PIN, or account deactivated.',
        });
      }

      if (matches.length > 1 && !requestedStoreId) {
        const storeIds = Array.from(new Set(matches.map((m: any) => m.store_id)));
        const { data: profiles } = await supabaseAdmin
          .from('store_profiles')
          .select('id, store_name, business_name, city')
          .in('id', storeIds);

        const profileMap = new Map<string, any>();
        for (const p of profiles || []) {
          profileMap.set(p.id, p);
        }

        const stores = matches.map((m: any) => {
          const sp = profileMap.get(m.store_id);
          return {
            storeId: m.store_id,
            storeName: sp?.store_name || sp?.business_name || 'Nivo POS Store',
            city: sp?.city || '',
            rolePreset: m.role_preset || 'Sales Biller',
          };
        });

        return res.status(200).json({
          success: true,
          requiresStoreSelection: true,
          stores,
        });
      }

      const staffRow = matches[0];
      const { nowIso } = getIstClockInfo();

      await supabaseAdmin
        .from('store_staff')
        .update({ last_login_at: nowIso })
        .eq('id', staffRow.id)
        .eq('store_id', staffRow.store_id);

      const [storeProfile, attendance] = await Promise.all([
        fetchSafeStoreProfile(supabaseAdmin, staffRow.store_id),
        upsertDailyAttendance(supabaseAdmin, staffRow.store_id, staffRow),
      ]);

      const { login_pin: _hiddenPin, ...safeStaff } = staffRow;
      const staffToken = signStaffToken(staffRow.id, staffRow.store_id, serviceRoleKey);

      return res.status(200).json({
        success: true,
        staff: { ...safeStaff, last_login_at: nowIso },
        storeProfile,
        staffToken,
        attendance,
      });
    }

    // 2. ACTION: SWITCH_PIN (Shared Counter Cashier Switch by 4-Digit PIN within verified Store)
    if (action === 'switch_pin') {
      if (!/^\d{4}$/.test(pin)) {
        return res.status(400).json({
          success: false,
          error: 'Enter a valid 4-digit cashier PIN.',
        });
      }

      let verifiedStoreId = '';
      // Verify either current staffToken or Store Owner Supabase JWT
      const verifiedStaff = bearerToken ? verifyStaffToken(bearerToken, serviceRoleKey) : null;
      if (verifiedStaff) {
        verifiedStoreId = verifiedStaff.storeId;
      } else if (bearerToken) {
        const { data: userRes, error: authErr } = await supabaseAdmin.auth.getUser(bearerToken);
        if (!authErr && userRes?.user?.id) {
          verifiedStoreId = userRes.user.id;
        }
      }

      if (!verifiedStoreId) {
        return res.status(401).json({
          success: false,
          error: 'Counter session verification required before switching cashier PIN.',
        });
      }

      const { data: staffMatches, error } = await supabaseAdmin
        .from('store_staff')
        .select('*')
        .eq('store_id', verifiedStoreId)
        .eq('login_pin', pin)
        .eq('is_active', true);

      if (error) {
        return res.status(500).json({ success: false, error: error.message });
      }

      if (!staffMatches || staffMatches.length === 0) {
        return res.status(401).json({
          success: false,
          error: 'No active staff member in this store matches that 4-digit PIN.',
        });
      }

      if (staffMatches.length > 1 && mobile.length === 10) {
        const byMob = staffMatches.find((s: any) => sanitizeMobile(s.mobile) === mobile);
        if (!byMob) {
          return res.status(401).json({ success: false, error: 'PIN and mobile mismatch.' });
        }
      }

      const staffRow =
        staffMatches.length > 1 && mobile.length === 10
          ? staffMatches.find((s: any) => sanitizeMobile(s.mobile) === mobile)
          : staffMatches[0];

      const { nowIso } = getIstClockInfo();
      await supabaseAdmin
        .from('store_staff')
        .update({ last_login_at: nowIso })
        .eq('id', staffRow.id)
        .eq('store_id', verifiedStoreId);

      const [storeProfile, attendance] = await Promise.all([
        fetchSafeStoreProfile(supabaseAdmin, verifiedStoreId),
        upsertDailyAttendance(supabaseAdmin, verifiedStoreId, staffRow),
      ]);

      const { login_pin: _hiddenPin, ...safeStaff } = staffRow;
      const staffToken = signStaffToken(staffRow.id, verifiedStoreId, serviceRoleKey);

      return res.status(200).json({
        success: true,
        staff: { ...safeStaff, last_login_at: nowIso },
        storeProfile,
        staffToken,
        attendance,
      });
    }

    // 3. ACTION: REFRESH_SESSION (Hydrate live store profile, staff profile & today's attendance)
    if (action === 'refresh_session') {
      const tokenToVerify = bearerToken || String(body.staffToken || '').trim();
      const verified = verifyStaffToken(tokenToVerify, serviceRoleKey);
      if (!verified) {
        return res.status(401).json({
          success: false,
          error: 'Invalid or expired staff session token.',
        });
      }

      const { data: liveStaff, error: staffErr } = await supabaseAdmin
        .from('store_staff')
        .select('*')
        .eq('id', verified.staffId)
        .eq('store_id', verified.storeId)
        .eq('is_active', true)
        .maybeSingle();

      if (staffErr || !liveStaff) {
        return res.status(403).json({
          success: false,
          error: 'Staff account deactivated or not found.',
        });
      }

      const { attendanceDate } = getIstClockInfo();
      const [storeProfile, attRes] = await Promise.all([
        fetchSafeStoreProfile(supabaseAdmin, verified.storeId),
        supabaseAdmin
          .from('staff_attendance')
          .select('*')
          .eq('store_id', verified.storeId)
          .eq('staff_id', verified.staffId)
          .eq('attendance_date', attendanceDate)
          .maybeSingle(),
      ]);

      const { login_pin: _hiddenPin, ...safeStaff } = liveStaff;
      return res.status(200).json({
        success: true,
        staff: safeStaff,
        storeProfile,
        attendance: attRes.data || null,
      });
    }

    // 4. ACTION: PUNCH_IN (Explicit Punch In for Shift from StaffHome)
    if (action === 'punch_in') {
      const tokenToVerify = bearerToken || String(body.staffToken || '').trim();
      const verified = verifyStaffToken(tokenToVerify, serviceRoleKey);
      if (!verified) {
        return res.status(401).json({
          success: false,
          error: 'Invalid or expired staff session token.',
        });
      }

      const { data: liveStaff } = await supabaseAdmin
        .from('store_staff')
        .select('*')
        .eq('id', verified.staffId)
        .eq('store_id', verified.storeId)
        .eq('is_active', true)
        .maybeSingle();

      if (!liveStaff) {
        return res.status(403).json({ success: false, error: 'Staff account is inactive.' });
      }

      const { attendanceDate, istMinutes, nowIso } = getIstClockInfo();
      const shiftMinutes = parseShiftStartMinutes(liveStaff.shift_start);
      const computedStatus = istMinutes > shiftMinutes + 15 ? 'Late' : 'Present';

      const { data: existing } = await supabaseAdmin
        .from('staff_attendance')
        .select('*')
        .eq('store_id', verified.storeId)
        .eq('staff_id', verified.staffId)
        .eq('attendance_date', attendanceDate)
        .maybeSingle();

      if (existing) {
        const { data: updated, error } = await supabaseAdmin
          .from('staff_attendance')
          .update({
            clock_in: nowIso,
            clock_out: null,
            status:
              existing.status && existing.status !== 'Absent'
                ? existing.status
                : computedStatus,
            source: 'Staff Portal',
            updated_at: nowIso,
          })
          .eq('id', existing.id)
          .eq('store_id', verified.storeId)
          .select('*')
          .maybeSingle();

        if (error) {
          return res.status(500).json({ success: false, error: error.message });
        }
        return res.status(200).json({ success: true, attendance: updated });
      }

      const { data: inserted, error: insErr } = await supabaseAdmin
        .from('staff_attendance')
        .upsert(
          {
            store_id: verified.storeId,
            staff_id: verified.staffId,
            attendance_date: attendanceDate,
            clock_in: nowIso,
            clock_out: null,
            status: computedStatus,
            source: 'Staff Portal',
            updated_at: nowIso,
          },
          { onConflict: 'store_id,staff_id,attendance_date' }
        )
        .select('*')
        .maybeSingle();

      if (insErr) {
        return res.status(500).json({ success: false, error: insErr.message });
      }
      return res.status(200).json({ success: true, attendance: inserted });
    }

    // 5. ACTION: CLOCK_OUT / PUNCH_OUT
    if (action === 'clock_out' || action === 'punch_out') {
      const tokenToVerify = bearerToken || String(body.staffToken || '').trim();
      const verified = verifyStaffToken(tokenToVerify, serviceRoleKey);
      if (!verified) {
        return res.status(401).json({
          success: false,
          error: 'Invalid or expired staff session token.',
        });
      }

      const { attendanceDate, nowIso } = getIstClockInfo();
      const { data: existing } = await supabaseAdmin
        .from('staff_attendance')
        .select('*')
        .eq('store_id', verified.storeId)
        .eq('staff_id', verified.staffId)
        .eq('attendance_date', attendanceDate)
        .maybeSingle();

      if (existing) {
        const { data: updated, error } = await supabaseAdmin
          .from('staff_attendance')
          .update({ clock_out: nowIso, updated_at: nowIso })
          .eq('id', existing.id)
          .eq('store_id', verified.storeId)
          .select('*')
          .maybeSingle();

        if (error) {
          return res.status(500).json({ success: false, error: error.message });
        }
        return res.status(200).json({ success: true, attendance: updated });
      }

      const { data: inserted, error: insErr } = await supabaseAdmin
        .from('staff_attendance')
        .insert({
          store_id: verified.storeId,
          staff_id: verified.staffId,
          attendance_date: attendanceDate,
          clock_in: nowIso,
          clock_out: nowIso,
          status: 'Present',
          source: 'Staff Portal',
          updated_at: nowIso,
        })
        .select('*')
        .maybeSingle();

      if (insErr) {
        return res.status(500).json({ success: false, error: insErr.message });
      }
      return res.status(200).json({ success: true, attendance: inserted || null });
    }

    // 6. ACTION: UPDATE_AVATAR (Upload/Save Staff Circular Profile Photo)
    if (action === 'update_avatar') {
      const tokenToVerify = bearerToken || String(body.staffToken || '').trim();
      const verified = verifyStaffToken(tokenToVerify, serviceRoleKey);
      if (!verified) {
        return res.status(401).json({
          success: false,
          error: 'Invalid or expired staff session token.',
        });
      }

      const rawAvatar = typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : '';
      if (rawAvatar && !rawAvatar.startsWith('https://') && !rawAvatar.startsWith('http://') && !rawAvatar.startsWith('data:image/')) {
        return res.status(400).json({
          success: false,
          error: 'Invalid avatar image URL format.',
        });
      }
      if (rawAvatar.length > 300000) {
        return res.status(400).json({
          success: false,
          error: 'Avatar image is too large. Please pick a smaller image.',
        });
      }

      const { data: updated, error } = await supabaseAdmin
        .from('store_staff')
        .update({
          avatar_url: rawAvatar || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', verified.staffId)
        .eq('store_id', verified.storeId)
        .select('*')
        .maybeSingle();

      if (error) {
        return res.status(500).json({ success: false, error: error.message });
      }
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Staff profile not found.' });
      }

      const { login_pin: _hiddenPin, ...safeStaff } = updated;
      return res.status(200).json({
        success: true,
        avatar_url: safeStaff.avatar_url || null,
        staff: safeStaff,
      });
    }

    return res.status(400).json({
      success: false,
      error: `Unsupported action: ${action}`,
    });
  } catch (err: any) {
    console.error('[api/staff-auth] Exception:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Internal server error in staff-auth.',
    });
  }
}
