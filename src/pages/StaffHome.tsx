import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Award,
  Calendar,
  CalendarPlus,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileText,
  History,
  Loader2,
  LogIn,
  LogOut,
  Phone,
  ShieldCheck,
  Store,
  Timer,
  Wallet,
  X,
  AlertCircle,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import { uploadToR2 } from '../lib/r2Upload';
import { useStorePermissions } from '../hooks/useStorePermissions';
import { StaffAttendance, StaffLeave, StaffPermissionKey } from '../types';
import {
  STAFF_PERMISSION_GROUPS,
  normalizePermissions,
} from '../utils/staffPermissions';

export interface StaffHomeProps {
  onNavigateToPos: () => void;
}

const getTodayIstDate = (): string => {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
};

const getInitials = (name?: string | null): string => {
  const parts = String(name || 'ST')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const formatTime12h = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
};

const formatShiftStartTime = (shiftStart?: string | null): string => {
  const raw = String(shiftStart || '09:30').trim();
  const m = raw.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '09:30 AM';
  const h24 = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const min = m[2];
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${min} ${suffix}`;
};

const formatDateReadable = (dateStr: string): string => {
  const parsed = new Date(`${dateStr}T00:00:00+05:30`);
  if (isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
};

const formatElapsedDuration = (startIso?: string | null, endMs?: number): string => {
  if (!startIso) return '00h 00m';
  const start = new Date(startIso).getTime();
  if (isNaN(start)) return '00h 00m';
  const targetEnd = endMs ?? Date.now();
  const diffSec = Math.max(0, Math.floor((targetEnd - start) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (endMs !== undefined) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
};

const computeWorkedDuration = (clockIn?: string | null, clockOut?: string | null): string => {
  if (!clockIn) return '—';
  const start = new Date(clockIn).getTime();
  if (isNaN(start)) return '—';
  const end = clockOut ? new Date(clockOut).getTime() : Date.now();
  if (isNaN(end) || end < start) return '—';
  const totalMins = Math.floor((end - start) / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
};

const resizeAvatarToSquareJpeg = (file: File): Promise<File> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob) {
              resolve(file);
              return;
            }
            resolve(new File([blob], `avatar_${Date.now()}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.85
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read selected image file.'));
    };
    img.src = objectUrl;
  });
};

const fileToDataUrl = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode image.'));
    reader.readAsDataURL(file);
  });
};

const PERM_LABEL_MAP: Record<StaffPermissionKey, string> = STAFF_PERMISSION_GROUPS.reduce(
  (acc, grp) => {
    for (const item of grp.items) {
      acc[item.key] = item.label;
    }
    return acc;
  },
  {} as Record<StaffPermissionKey, string>
);

export const StaffHome: React.FC<StaffHomeProps> = ({ onNavigateToPos }) => {
  const {
    staffSession,
    effectiveStoreId,
    hasPermission,
    setStaffSession,
  } = useStorePermissions();

  const staff = staffSession?.staff;
  const storeProfile = staffSession?.storeProfile;
  const storeId = effectiveStoreId || staff?.store_id || '';

  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [showSalary, setShowSalary] = useState<boolean>(false);
  const [attendanceRows, setAttendanceRows] = useState<StaffAttendance[]>([]);
  const [leaveRows, setLeaveRows] = useState<StaffLeave[]>([]);
  const [loadingData, setLoadingData] = useState<boolean>(true);
  const [punchingAction, setPunchingAction] = useState<'in' | 'out' | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState<boolean>(false);
  const [activeRegisterTab, setActiveRegisterTab] = useState<'attendance' | 'leaves'>('attendance');

  // Toast feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Apply Leave Modal State
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveDate, setLeaveDate] = useState<string>(() => getTodayIstDate());
  const [leaveType, setLeaveType] = useState<string>('Paid Leave');
  const [leaveReason, setLeaveReason] = useState<string>('');
  const [submittingLeave, setSubmittingLeave] = useState<boolean>(false);
  const [leaveSchemaMissing, setLeaveSchemaMissing] = useState<boolean>(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  // Ticking clock (1s) for digital clock + elapsed shift timer
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadAttendanceAndLeaves = useCallback(async () => {
    if (!storeId || !staff?.id) return;
    setLoadingData(true);
    try {
      const [attRes, leaveRes] = await Promise.all([
        supabase
          .from('staff_attendance')
          .select('*')
          .eq('store_id', storeId)
          .eq('staff_id', staff.id)
          .order('attendance_date', { ascending: false })
          .limit(35),
        supabase
          .from('staff_leaves')
          .select('*')
          .eq('store_id', storeId)
          .eq('staff_id', staff.id)
          .order('leave_date', { ascending: false })
          .limit(40),
      ]);

      if (!attRes.error && Array.isArray(attRes.data)) {
        setAttendanceRows(attRes.data);
      }

      if (leaveRes.error) {
        const msg = String(leaveRes.error.message || '').toLowerCase();
        if (msg.includes('does not exist') || msg.includes('pgrst205') || msg.includes('relation')) {
          setLeaveSchemaMissing(true);
        }
      } else if (Array.isArray(leaveRes.data)) {
        setLeaveSchemaMissing(false);
        setLeaveRows(leaveRes.data);
      }
    } catch (err) {
      console.warn('[StaffHome] Load register note:', err);
    } finally {
      setLoadingData(false);
    }
  }, [storeId, staff?.id]);

  useEffect(() => {
    void loadAttendanceAndLeaves();
  }, [loadAttendanceAndLeaves]);

  const todayIst = getTodayIstDate();

  const todayAttendance: StaffAttendance | null = useMemo(() => {
    const fromRows = attendanceRows.find((r) => r.attendance_date === todayIst);
    if (fromRows) return fromRows;
    if (staffSession?.attendance?.attendance_date === todayIst) {
      return staffSession.attendance;
    }
    return null;
  }, [attendanceRows, todayIst, staffSession?.attendance]);

  const isOnShift = Boolean(todayAttendance?.clock_in && !todayAttendance?.clock_out);

  // Sync updated attendance row into local state + persisted staffSession
  const syncAttendanceIntoState = useCallback(
    (att: StaffAttendance | null) => {
      if (!att) return;
      setAttendanceRows((prev) => {
        const filtered = prev.filter((r) => r.attendance_date !== att.attendance_date);
        return [att, ...filtered].sort((a, b) =>
          b.attendance_date.localeCompare(a.attendance_date)
        );
      });
      if (staffSession) {
        setStaffSession({
          ...staffSession,
          attendance: att,
        });
      }
    },
    [staffSession, setStaffSession]
  );

  // Punch In / Punch Out action
  const handlePunchToggle = async (action: 'punch_in' | 'punch_out') => {
    if (!staffSession?.staffToken) return;
    setPunchingAction(action === 'punch_in' ? 'in' : 'out');
    try {
      const res = await fetch('/api/staff-auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffSession.staffToken}`,
        },
        body: JSON.stringify({
          action,
          staffToken: staffSession.staffToken,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Failed to ${action.replace('_', ' ')}`);
      }
      if (json.attendance) {
        syncAttendanceIntoState(json.attendance);
      }
      showToast(
        'success',
        action === 'punch_in'
          ? `Punched in for shift at ${formatTime12h(json.attendance?.clock_in)}`
          : `Punched out cleanly at ${formatTime12h(json.attendance?.clock_out)}`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Unable to update punch status.');
    } finally {
      setPunchingAction(null);
    }
  };

  // Upload Circular Profile Avatar
  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !staffSession?.staffToken || !storeId) return;

    setUploadingAvatar(true);
    try {
      const compactJpg = await resizeAvatarToSquareJpeg(file);
      let finalAvatarUrl = '';

      try {
        const r2 = await uploadToR2({
          file: compactJpg,
          storeId,
          folder: 'branding',
        });
        finalAvatarUrl = r2.publicUrl;
      } catch {
        // Fallback to compact JPEG data URL if R2 env is unavailable
        finalAvatarUrl = await fileToDataUrl(compactJpg);
      }

      const res = await fetch('/api/staff-auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffSession.staffToken}`,
        },
        body: JSON.stringify({
          action: 'update_avatar',
          staffToken: staffSession.staffToken,
          avatarUrl: finalAvatarUrl,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to update profile photo.');
      }

      setStaffSession({
        ...staffSession,
        staff: {
          ...staffSession.staff,
          avatar_url: json.avatar_url || finalAvatarUrl,
        },
      });
      showToast('success', 'Profile photo updated.');
    } catch (err: any) {
      showToast('error', err?.message || 'Could not update profile photo.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  // Submit Leave Request
  const handleApplyLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId || !staff?.id || !leaveDate) return;

    setSubmittingLeave(true);
    try {
      const { data, error } = await supabase
        .from('staff_leaves')
        .insert({
          store_id: storeId,
          staff_id: staff.id,
          leave_date: leaveDate,
          leave_type: leaveType,
          reason: leaveReason.trim() || null,
          status: 'Pending',
        })
        .select('*')
        .single();

      if (error) throw error;
      if (data) {
        setLeaveRows((prev) => [data as StaffLeave, ...prev]);
      }
      setLeaveModalOpen(false);
      setLeaveReason('');
      setActiveRegisterTab('leaves');
      showToast('success', `Leave request submitted for ${formatDateReadable(leaveDate)}.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Could not submit leave request.');
    } finally {
      setSubmittingLeave(false);
    }
  };

  // Monthly Attendance & Punctuality Calculations
  const monthlyStats = useMemo(() => {
    const monthPrefix = todayIst.slice(0, 7);
    const monthRows = attendanceRows.filter((r) =>
      String(r.attendance_date || '').startsWith(monthPrefix)
    );
    const presentDays = monthRows.filter(
      (r) => r.status === 'Present' || r.status === 'Late' || r.status === 'Half-Day'
    ).length;
    const onTimeDays = monthRows.filter((r) => r.status === 'Present').length;
    const lateDays = monthRows.filter((r) => r.status === 'Late').length;
    const punctualityPct =
      presentDays > 0 ? Math.round((onTimeDays / presentDays) * 100) : 100;
    return { presentDays, onTimeDays, lateDays, punctualityPct };
  }, [attendanceRows, todayIst]);

  // Leave Balance Calculation
  const paidLeavesTotal =
    staff?.paid_leaves_total !== undefined && staff?.paid_leaves_total !== null
      ? Number(staff.paid_leaves_total)
      : 12;
  const approvedLeavesCount = useMemo(
    () => leaveRows.filter((l) => l.status === 'Approved').length,
    [leaveRows]
  );
  const pendingLeavesCount = useMemo(
    () => leaveRows.filter((l) => l.status === 'Pending').length,
    [leaveRows]
  );
  const remainingLeaves = Math.max(0, paidLeavesTotal - approvedLeavesCount);

  // Enabled Powers Badges
  const enabledPowers = useMemo(() => {
    if (!staff) return [];
    const normalized = normalizePermissions(staff.permissions, staff.role_preset);
    return (Object.keys(normalized) as StaffPermissionKey[])
      .filter((k) => normalized[k] === true)
      .map((k) => ({ key: k, label: PERM_LABEL_MAP[k] || k }));
  }, [staff]);

  if (!staff) {
    return null;
  }

  const liveClockStr = new Date(nowTick).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
  const liveDateStr = new Date(nowTick).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  const storeDisplayName =
    storeProfile?.store_name ||
    storeProfile?.business_name ||
    storeProfile?.owner_name ||
    'Store Counter';

  const canOpenPos = hasPermission('pos_billing');

  return (
    <div className="max-w-7xl mx-auto space-y-5 text-[#0F172A]">
      {/* Floating Toast */}
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 shadow-sm ${
            feedback.type === 'success'
              ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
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

      {/* ================= TOP ROW: CIRCULAR PROFILE CARD + PUNCH IN/OUT CARD ================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Card: Circular Staff Profile & Counter Launch */}
        <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="flex items-start gap-4">
            {/* Circular Avatar + Camera Upload */}
            <div className="relative shrink-0">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarFileSelected}
                className="hidden"
              />
              {staff.avatar_url ? (
                <img
                  src={staff.avatar_url}
                  alt={staff.full_name}
                  className="w-20 h-20 rounded-full object-cover ring-4 ring-indigo-50 border border-indigo-200"
                />
              ) : (
                <div className="w-20 h-20 rounded-full ring-4 ring-indigo-50 bg-indigo-100 border border-indigo-200 flex items-center justify-center text-2xl font-black text-[#4338CA]">
                  {getInitials(staff.full_name)}
                </div>
              )}

              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                className="absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full bg-[#4338CA] hover:bg-[#3730A3] text-white border-2 border-white flex items-center justify-center shadow-sm transition-colors disabled:opacity-60"
                title="Upload or change profile photo"
                aria-label="Update profile photo"
              >
                {uploadingAvatar ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* Staff Identity & Store Context */}
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold text-[#0F172A] tracking-tight truncate">
                  {staff.full_name}
                </h2>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-[#4338CA] border border-indigo-200">
                  {staff.role_preset}
                </span>
              </div>

              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1E293B] truncate">
                <Store className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                <span className="truncate uppercase">{storeDisplayName}</span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B] pt-0.5">
                <span className="inline-flex items-center gap-1 font-mono">
                  <Phone className="w-3.5 h-3.5 text-[#4338CA]" />
                  <span>+91 {staff.mobile}</span>
                </span>
                <span className="inline-flex items-center gap-1 font-mono">
                  <Clock className="w-3.5 h-3.5 text-[#0D9488]" />
                  <span>Shift: {formatShiftStartTime(staff.shift_start)}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Salary Strip (Masked Toggle) + Quick Counter Button */}
          <div className="pt-3 border-t border-[#E2E8F0] space-y-3">
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0]">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-[#4338CA]" />
                <span className="text-xs font-semibold text-[#64748B]">Monthly Salary</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-mono font-extrabold text-[#0F172A]">
                  {staff.monthly_salary
                    ? showSalary
                      ? `₹${Number(staff.monthly_salary).toLocaleString('en-IN')}`
                      : '₹•••••'
                    : 'Not set'}
                </span>
                {staff.monthly_salary ? (
                  <button
                    type="button"
                    onClick={() => setShowSalary((v) => !v)}
                    className="p-1 rounded-lg bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A] transition-colors"
                    title={showSalary ? 'Hide salary at counter' : 'Show salary'}
                    aria-label="Toggle salary visibility"
                  >
                    {showSalary ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                ) : null}
              </div>
            </div>

            {canOpenPos && (
              <button
                type="button"
                onClick={onNavigateToPos}
                className="w-full py-2.5 px-4 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-colors"
              >
                <span>Open POS Counter</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Right Card: Eye-Catching Tactile Punch In / Punch Out Control */}
        <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border mb-1.5 bg-teal-50 border-teal-200 text-[#0D9488]">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isOnShift ? 'bg-[#0D9488] animate-pulse' : 'bg-[#D97706]'
                  }`}
                />
                <span>
                  {isOnShift
                    ? 'Active Shift Running'
                    : todayAttendance?.clock_out
                      ? 'Shift Punched Out'
                      : 'Ready for Shift Punch-In'}
                </span>
              </div>
              <p className="text-xs font-semibold text-[#64748B]">{liveDateStr}</p>
              <p className="text-2xl sm:text-3xl font-mono font-black text-[#0F172A] tracking-tight mt-0.5">
                {liveClockStr}
              </p>
            </div>

            {/* Today's Login & Logout Pills */}
            <div className="grid grid-cols-2 gap-2.5 sm:min-w-[260px]">
              <div className="p-3 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0]">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1">
                  <LogIn className="w-3 h-3 text-[#0D9488]" />
                  <span>Punch-In</span>
                </p>
                <p className="text-sm font-mono font-extrabold text-[#0F172A] mt-1">
                  {formatTime12h(todayAttendance?.clock_in)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0]">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1">
                  <LogOut className="w-3 h-3 text-[#E11D48]" />
                  <span>Punch-Out</span>
                </p>
                <p className="text-sm font-mono font-extrabold text-[#0F172A] mt-1">
                  {todayAttendance?.clock_out
                    ? formatTime12h(todayAttendance.clock_out)
                    : isOnShift
                      ? 'Active'
                      : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Elapsed Timer Banner + Giant Punch CTA */}
          <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0]">
            {isOnShift && todayAttendance?.clock_in && (
              <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs">
                <span className="font-bold text-[#D97706] flex items-center gap-1.5">
                  <Timer className="w-4 h-4" />
                  <span>On Shift: {formatElapsedDuration(todayAttendance.clock_in)}</span>
                </span>
                <span className="text-[11px] text-amber-800 font-medium">
                  Punching out logs your hours without signing you out
                </span>
              </div>
            )}

            {!isOnShift ? (
              <button
                type="button"
                disabled={punchingAction !== null}
                onClick={() => void handlePunchToggle('punch_in')}
                className="w-full py-3.5 px-5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-extrabold text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-sm transition-colors disabled:opacity-60"
              >
                {punchingAction === 'in' ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <LogIn className="w-5 h-5" />
                )}
                <span>PUNCH IN FOR SHIFT</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={punchingAction !== null}
                onClick={() => void handlePunchToggle('punch_out')}
                className="w-full py-3.5 px-5 rounded-xl bg-[#E11D48] hover:bg-rose-700 text-white font-extrabold text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-sm transition-colors disabled:opacity-60"
              >
                {punchingAction === 'out' ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <LogOut className="w-5 h-5" />
                )}
                <span>
                  PUNCH OUT (On Shift: {formatElapsedDuration(todayAttendance?.clock_in)})
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ================= MIDDLE ROW: 4 SUMMARY CARDS ================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Today's Login & Logout */}
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              Today&apos;s Login &amp; Logout
            </span>
            <Clock className="w-4 h-4 text-[#4338CA]" />
          </div>
          <p className="text-sm font-mono font-bold text-[#0F172A]">
            In: {formatTime12h(todayAttendance?.clock_in)} • Out:{' '}
            {todayAttendance?.clock_out
              ? formatTime12h(todayAttendance.clock_out)
              : isOnShift
                ? 'Active'
                : '—'}
          </p>
          <p className="text-xs text-[#64748B] font-mono">
            Worked Today:{' '}
            <strong className="text-[#0D9488]">
              {computeWorkedDuration(todayAttendance?.clock_in, todayAttendance?.clock_out)}
            </strong>
          </p>
        </div>

        {/* Card 2: Monthly Attendance */}
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              Monthly Attendance
            </span>
            <Award className="w-4 h-4 text-[#0D9488]" />
          </div>
          <p className="text-lg font-extrabold text-[#0F172A]">
            Present: {monthlyStats.presentDays} {monthlyStats.presentDays === 1 ? 'day' : 'days'}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 border border-teal-200 text-[#0D9488]">
              {monthlyStats.punctualityPct}% Punctual
            </span>
            {monthlyStats.lateDays > 0 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 border border-amber-200 text-[#D97706]">
                {monthlyStats.lateDays} Late
              </span>
            )}
          </div>
        </div>

        {/* Card 3: Remaining Leaves + Apply Leave CTA */}
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                Remaining Leaves
              </span>
              <Calendar className="w-4 h-4 text-[#4338CA]" />
            </div>
            <p className="text-lg font-extrabold text-[#0F172A] mt-1">
              {remainingLeaves} {remainingLeaves === 1 ? 'Leave' : 'Leaves'} Left
            </p>
            <p className="text-[11px] text-[#64748B]">
              Quota: {paidLeavesTotal} • Used: {approvedLeavesCount}
              {pendingLeavesCount > 0 ? ` • Pending: ${pendingLeavesCount}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setLeaveDate(getTodayIstDate());
              setLeaveType('Paid Leave');
              setLeaveReason('');
              setLeaveModalOpen(true);
            }}
            className="w-full py-1.5 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[#4338CA] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            <span>+ Apply Leave</span>
          </button>
        </div>

        {/* Card 4: Granted Counter Powers */}
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              Granted Counter Powers
            </span>
            <ShieldCheck className="w-4 h-4 text-[#0D9488]" />
          </div>
          {enabledPowers.length === 0 ? (
            <p className="text-xs text-[#64748B]">No module powers assigned yet.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pr-0.5">
              {enabledPowers.map((p) => (
                <span
                  key={p.key}
                  className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[#F4F6F9] border border-[#E2E8F0] text-[10px] font-bold text-[#1E293B]"
                >
                  {p.label}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ================= BOTTOM SECTION: ATTENDANCE REGISTER & LEAVE REQUESTS ================= */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 bg-[#F4F6F9]/70 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveRegisterTab('attendance')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                activeRegisterTab === 'attendance'
                  ? 'bg-[#4338CA] text-white shadow-xs'
                  : 'bg-white border border-[#E2E8F0] text-[#1E293B] hover:bg-slate-50'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Daily Login / Logout Register ({attendanceRows.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveRegisterTab('leaves')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                activeRegisterTab === 'leaves'
                  ? 'bg-[#4338CA] text-white shadow-xs'
                  : 'bg-white border border-[#E2E8F0] text-[#1E293B] hover:bg-slate-50'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Leave Requests ({leaveRows.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadAttendanceAndLeaves()}
            className="text-xs font-semibold text-[#4338CA] hover:underline"
          >
            Refresh
          </button>
        </div>

        {loadingData ? (
          <div className="p-10 text-center text-xs text-[#64748B] flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
            <span>Loading shift history...</span>
          </div>
        ) : activeRegisterTab === 'attendance' ? (
          attendanceRows.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#64748B]">
              No attendance logs recorded yet. Tap <strong>PUNCH IN FOR SHIFT</strong> above to log
              today&apos;s attendance.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[#64748B] uppercase tracking-wider text-[10px] font-semibold border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-5 py-3">Date</th>
                    <th className="px-4 py-3">Punch-In (Login) Time</th>
                    <th className="px-4 py-3">Punch-Out (Logout) Time</th>
                    <th className="px-4 py-3">Total Duration</th>
                    <th className="px-5 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attendanceRows.map((row) => {
                    const rowActiveShift =
                      row.attendance_date === todayIst && Boolean(row.clock_in && !row.clock_out);
                    const displayStatus = rowActiveShift
                      ? 'On Shift'
                      : row.clock_out
                        ? row.status || 'Punched Out'
                        : row.status || 'Present';

                    const badgeStyle =
                      displayStatus === 'Late'
                        ? 'bg-amber-50 border-amber-200 text-[#D97706]'
                        : displayStatus === 'Absent'
                          ? 'bg-rose-50 border-rose-200 text-[#E11D48]'
                          : displayStatus === 'Half-Day'
                            ? 'bg-indigo-50 border-indigo-200 text-[#4338CA]'
                            : 'bg-teal-50 border-teal-200 text-[#0D9488]';

                    return (
                      <tr key={row.id || row.attendance_date} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                          {formatDateReadable(row.attendance_date)}
                          {row.attendance_date === todayIst && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-50 text-[#4338CA] text-[10px] font-bold">
                              Today
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-[#0F172A]">
                          {formatTime12h(row.clock_in)}
                        </td>
                        <td className="px-4 py-3 font-mono text-[#1E293B]">
                          {row.clock_out
                            ? formatTime12h(row.clock_out)
                            : rowActiveShift
                              ? 'Active'
                              : '—'}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-[#4338CA]">
                          {computeWorkedDuration(row.clock_in, row.clock_out)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badgeStyle}`}
                          >
                            {displayStatus}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : leaveSchemaMissing ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            Leave requests table (<code className="font-mono text-[#4338CA]">public.staff_leaves</code>)
            is not initialized yet. Ask your store owner to run the leave migration SQL.
          </div>
        ) : leaveRows.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#64748B] space-y-2">
            <p>No leave applications submitted yet.</p>
            <button
              type="button"
              onClick={() => setLeaveModalOpen(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-[#4338CA] text-xs font-bold"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>+ Apply Leave</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[#64748B] uppercase tracking-wider text-[10px] font-semibold border-b border-[#E2E8F0]">
                <tr>
                  <th className="px-5 py-3">Leave Date</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-5 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leaveRows.map((leave) => {
                  const statusClass =
                    leave.status === 'Approved'
                      ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
                      : leave.status === 'Rejected'
                        ? 'bg-rose-50 border-rose-200 text-[#E11D48]'
                        : 'bg-amber-50 border-amber-200 text-[#D97706]';
                  return (
                    <tr key={leave.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                        {formatDateReadable(leave.leave_date)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#1E293B]">{leave.leave_type}</td>
                      <td className="px-4 py-3 text-[#64748B]">
                        {leave.reason || '—'}
                        {leave.owner_remarks && (
                          <span className="block text-[10px] text-[#4338CA] font-medium mt-0.5">
                            Owner Note: {leave.owner_remarks}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusClass}`}
                        >
                          {leave.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ================= APPLY LEAVE MODAL ================= */}
      {leaveModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[110] bg-slate-800/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md max-h-[90dvh] bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 bg-[#F4F6F9] border-b border-[#E2E8F0] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <CalendarPlus className="w-4 h-4 text-[#4338CA]" />
                  <h3 className="text-sm font-bold text-[#0F172A]">Apply for Leave</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setLeaveModalOpen(false)}
                  className="p-1.5 rounded-xl bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleApplyLeaveSubmit} className="p-5 space-y-4 text-xs overflow-y-auto">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#1E293B] mb-1">
                    Leave Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white font-mono text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#1E293B] mb-1">
                    Leave Type *
                  </label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                  >
                    <option value="Paid Leave">Paid Leave</option>
                    <option value="Casual Leave">Casual Leave</option>
                    <option value="Sick Leave">Sick Leave</option>
                    <option value="Half-Day Leave">Half-Day Leave</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#1E293B] mb-1">
                    Reason
                  </label>
                  <textarea
                    rows={3}
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    placeholder="Briefly explain reason for leave..."
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                  />
                </div>

                <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setLeaveModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-[#F4F6F9] hover:bg-slate-200 text-[#1E293B] text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingLeave}
                    className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  >
                    {submittingLeave && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Submit Request</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default StaffHome;
