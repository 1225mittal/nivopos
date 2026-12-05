import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Users,
  Plus,
  Edit2,
  KeyRound,
  Eye,
  EyeOff,
  Clock,
  Calendar,
  CheckCircle2,
  AlertCircle,
  X,
  Loader2,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserX,
  Receipt,
  Sliders,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  StaffAttendance,
  StaffLeave,
  StaffPermissionKey,
  StaffPermissions,
  StaffRolePreset,
  StoreStaff,
} from '../types';
import {
  ROLE_PRESETS,
  STAFF_PERMISSION_GROUPS,
  getPresetPermissions,
  hasCustomPowerOverrides,
  normalizePermissions,
} from '../utils/staffPermissions';

export interface StaffManagementProps {
  currentUser: any;
  isOwner: boolean;
}

const getTodayIstDate = (): string => {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
};

const formatIstTime = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

const computeWorkedHours = (clockIn?: string | null, clockOut?: string | null): string => {
  if (!clockIn || !clockOut) return '—';
  const start = new Date(clockIn).getTime();
  const end = new Date(clockOut).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return '—';
  const totalMins = Math.round((end - start) / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
};

const ATTENDANCE_STATUSES: Array<'Present' | 'Late' | 'Half-Day' | 'Absent'> = [
  'Present',
  'Late',
  'Half-Day',
  'Absent',
];

export const StaffManagement: React.FC<StaffManagementProps> = ({
  currentUser,
  isOwner,
}) => {
  const storeId = currentUser?.id as string | undefined;

  const [activeSubTab, setActiveSubTab] = useState<'roster' | 'attendance'>('roster');
  const [staffList, setStaffList] = useState<StoreStaff[]>([]);
  const [todayAttendanceMap, setTodayAttendanceMap] = useState<Map<string, StaffAttendance>>(
    new Map()
  );
  const [billCountByStaffId, setBillCountByStaffId] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Add / Edit Staff Modal State
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StoreStaff | null>(null);
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [shiftStart, setShiftStart] = useState('09:30');
  const [monthlySalary, setMonthlySalary] = useState('');
  const [paidLeavesTotal, setPaidLeavesTotal] = useState('12');
  const [isActive, setIsActive] = useState(true);
  const [rolePreset, setRolePreset] = useState<StaffRolePreset>('Sales Biller');
  const [permissions, setPermissions] = useState<StaffPermissions>(
    getPresetPermissions('Sales Biller')
  );
  const [savingStaff, setSavingStaff] = useState(false);

  // Reset PIN Modal State
  const [resetPinTarget, setResetPinTarget] = useState<StoreStaff | null>(null);
  const [newResetPin, setNewResetPin] = useState('');
  const [savingPinReset, setSavingPinReset] = useState(false);

  // Attendance Tab State
  const [attendanceMode, setAttendanceMode] = useState<'daily' | 'monthly'>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIstDate);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getTodayIstDate().slice(0, 7));
  const [dailyAttendanceRows, setDailyAttendanceRows] = useState<Map<string, StaffAttendance>>(
    new Map()
  );
  const [monthlyAttendanceRows, setMonthlyAttendanceRows] = useState<StaffAttendance[]>([]);
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [markingStaffId, setMarkingStaffId] = useState<string | null>(null);
  const [leaveRequests, setLeaveRequests] = useState<StaffLeave[]>([]);
  const [leaveSchemaMissing, setLeaveSchemaMissing] = useState(false);
  const [updatingLeaveId, setUpdatingLeaveId] = useState<string | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  const loadRosterData = useCallback(async () => {
    if (!storeId || !isOwner) return;
    setLoading(true);
    try {
      const todayDate = getTodayIstDate();
      const [staffRes, attRes, invRes, leavesRes] = await Promise.all([
        supabase
          .from('store_staff')
          .select('*')
          .eq('store_id', storeId)
          .order('created_at', { ascending: true }),
        supabase
          .from('staff_attendance')
          .select('*')
          .eq('store_id', storeId)
          .eq('attendance_date', todayDate),
        supabase
          .from('invoices')
          .select('id, billed_by_staff_id')
          .eq('store_id', storeId)
          .not('billed_by_staff_id', 'is', null),
        supabase
          .from('staff_leaves')
          .select('*')
          .eq('store_id', storeId)
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      if (!leavesRes.error && Array.isArray(leavesRes.data)) {
        setLeaveSchemaMissing(false);
        setLeaveRequests(leavesRes.data as StaffLeave[]);
      } else if (leavesRes.error) {
        const msg = String(leavesRes.error.message || '').toLowerCase();
        if (msg.includes('does not exist') || msg.includes('pgrst205') || msg.includes('relation')) {
          setLeaveSchemaMissing(true);
        }
      }

      if (staffRes.error) throw staffRes.error;
      setStaffList(staffRes.data || []);

      const attMap = new Map<string, StaffAttendance>();
      if (!attRes.error && attRes.data) {
        for (const row of attRes.data) {
          attMap.set(row.staff_id, row);
        }
      }
      setTodayAttendanceMap(attMap);

      const counts = new Map<string, number>();
      if (!invRes.error && invRes.data) {
        for (const inv of invRes.data) {
          const sid = inv.billed_by_staff_id;
          if (sid) {
            counts.set(sid, (counts.get(sid) || 0) + 1);
          }
        }
      }
      setBillCountByStaffId(counts);
    } catch (err: any) {
      console.error('[StaffManagement] Load error:', err);
      showToast('error', err?.message || 'Failed to load staff roster.');
    } finally {
      setLoading(false);
    }
  }, [storeId, isOwner, showToast]);

  useEffect(() => {
    void loadRosterData();
  }, [loadRosterData]);

  // Load Attendance Register (Daily or Monthly)
  const loadAttendanceRegister = useCallback(async () => {
    if (!storeId || !isOwner || activeSubTab !== 'attendance') return;
    setLoadingAttendance(true);
    try {
      if (attendanceMode === 'daily') {
        const { data, error } = await supabase
          .from('staff_attendance')
          .select('*')
          .eq('store_id', storeId)
          .eq('attendance_date', selectedDate);

        if (error) throw error;
        const map = new Map<string, StaffAttendance>();
        for (const row of data || []) {
          map.set(row.staff_id, row);
        }
        setDailyAttendanceRows(map);
      } else {
        const startOfMonth = `${selectedMonth}-01`;
        const [yrStr, moStr] = selectedMonth.split('-');
        const yr = parseInt(yrStr, 10);
        const mo = parseInt(moStr, 10);
        const lastDay = new Date(yr, mo, 0).getDate();
        const endOfMonth = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;

        const { data, error } = await supabase
          .from('staff_attendance')
          .select('*')
          .eq('store_id', storeId)
          .gte('attendance_date', startOfMonth)
          .lte('attendance_date', endOfMonth)
          .order('attendance_date', { ascending: false });

        if (error) throw error;
        setMonthlyAttendanceRows(data || []);
      }
    } catch (err: any) {
      console.error('[StaffManagement] Attendance fetch error:', err);
      showToast('error', err?.message || 'Could not load attendance register.');
    } finally {
      setLoadingAttendance(false);
    }
  }, [storeId, isOwner, activeSubTab, attendanceMode, selectedDate, selectedMonth, showToast]);

  useEffect(() => {
    void loadAttendanceRegister();
  }, [loadAttendanceRegister]);

  // Derived KPI metrics
  const { activeOnShiftCount, customOverrideCount } = useMemo(() => {
    let onShift = 0;
    let overrides = 0;
    for (const s of staffList) {
      const att = todayAttendanceMap.get(s.id);
      if (att && att.clock_in && !att.clock_out && att.status !== 'Absent') {
        onShift += 1;
      }
      if (s.is_custom_powers || hasCustomPowerOverrides(s.permissions || {}, s.role_preset)) {
        overrides += 1;
      }
    }
    return { activeOnShiftCount: onShift, customOverrideCount: overrides };
  }, [staffList, todayAttendanceMap]);

  // Open Modal Handlers
  const openAddStaffModal = () => {
    setEditingStaff(null);
    setFullName('');
    setMobile('');
    setLoginPin('');
    setShowPin(false);
    setShiftStart('09:30');
    setMonthlySalary('');
    setPaidLeavesTotal('12');
    setIsActive(true);
    setRolePreset('Sales Biller');
    setPermissions(getPresetPermissions('Sales Biller'));
    setStaffModalOpen(true);
  };

  const openEditStaffModal = (s: StoreStaff) => {
    setEditingStaff(s);
    setFullName(s.full_name || '');
    setMobile(s.mobile || '');
    setLoginPin(s.login_pin || '');
    setShowPin(false);
    setShiftStart((s.shift_start || '09:30').slice(0, 5));
    setMonthlySalary(
      s.monthly_salary !== undefined && s.monthly_salary !== null ? String(s.monthly_salary) : ''
    );
    setPaidLeavesTotal(
      s.paid_leaves_total !== undefined && s.paid_leaves_total !== null
        ? String(s.paid_leaves_total)
        : '12'
    );
    setIsActive(s.is_active !== false);
    const preset = (ROLE_PRESETS.includes(s.role_preset as StaffRolePreset)
      ? s.role_preset
      : 'Custom') as StaffRolePreset;
    setRolePreset(preset);
    setPermissions(normalizePermissions(s.permissions, preset));
    setStaffModalOpen(true);
  };

  const handleRolePresetSelect = (nextRole: StaffRolePreset) => {
    setRolePreset(nextRole);
    if (nextRole !== 'Custom') {
      setPermissions(getPresetPermissions(nextRole));
    }
  };

  const handleTogglePermission = (key: StaffPermissionKey) => {
    setPermissions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const isModalCustomPowers = useMemo(
    () => hasCustomPowerOverrides(permissions, rolePreset),
    [permissions, rolePreset]
  );

  // Save Staff Member (Create or Update)
  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId) return;

    const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
    const cleanPin = loginPin.replace(/\D/g, '').slice(0, 4);

    if (!fullName.trim()) {
      showToast('error', 'Staff full name is required.');
      return;
    }
    if (cleanMobile.length !== 10) {
      showToast('error', 'Enter a valid 10-digit mobile number.');
      return;
    }
    if (cleanPin.length !== 4) {
      showToast('error', 'Enter a 4-digit numeric login PIN.');
      return;
    }

    setSavingStaff(true);
    try {
      const payload: any = {
        store_id: storeId,
        full_name: fullName.trim(),
        mobile: cleanMobile,
        login_pin: cleanPin,
        role_preset: rolePreset,
        permissions,
        is_custom_powers: isModalCustomPowers,
        shift_start: shiftStart || '09:30',
        monthly_salary: monthlySalary.trim() ? parseFloat(monthlySalary) || null : null,
        paid_leaves_total: paidLeavesTotal.trim()
          ? Math.max(0, parseInt(paidLeavesTotal, 10) || 0)
          : 12,
        is_active: isActive,
        updated_at: new Date().toISOString(),
      };

      if (editingStaff) {
        let { data, error } = await supabase
          .from('store_staff')
          .update(payload)
          .eq('id', editingStaff.id)
          .eq('store_id', storeId)
          .select('*')
          .single();

        if (error && String(error.message || '').includes('paid_leaves_total')) {
          delete payload.paid_leaves_total;
          const retry = await supabase
            .from('store_staff')
            .update(payload)
            .eq('id', editingStaff.id)
            .eq('store_id', storeId)
            .select('*')
            .single();
          data = retry.data;
          error = retry.error;
        }

        if (error) throw error;
        setStaffList((prev) => prev.map((s) => (s.id === editingStaff.id ? data : s)));
        showToast('success', `Updated powers & profile for ${fullName.trim()}.`);
      } else {
        let { data, error } = await supabase
          .from('store_staff')
          .insert(payload)
          .select('*')
          .single();

        if (error && String(error.message || '').includes('paid_leaves_total')) {
          delete payload.paid_leaves_total;
          const retry = await supabase
            .from('store_staff')
            .insert(payload)
            .select('*')
            .single();
          data = retry.data;
          error = retry.error;
        }

        if (error) throw error;
        setStaffList((prev) => [...prev, data]);
        showToast('success', `Added ${fullName.trim()} to your store staff.`);
      }

      setStaffModalOpen(false);
    } catch (err: any) {
      console.error('[StaffManagement] Save staff error:', err);
      showToast('error', err?.message || 'Failed to save staff member.');
    } finally {
      setSavingStaff(false);
    }
  };

  // Toggle Active / Deactivate Staff
  const handleToggleActive = async (staff: StoreStaff) => {
    if (!storeId) return;
    const nextActive = !staff.is_active;
    const actionWord = nextActive ? 'Reactivate' : 'Deactivate';
    if (!window.confirm(`${actionWord} ${staff.full_name}'s counter access?`)) return;

    try {
      const { data, error } = await supabase
        .from('store_staff')
        .update({ is_active: nextActive, updated_at: new Date().toISOString() })
        .eq('id', staff.id)
        .eq('store_id', storeId)
        .select('*')
        .single();

      if (error) throw error;
      setStaffList((prev) => prev.map((s) => (s.id === staff.id ? data : s)));
      showToast(
        'success',
        `${staff.full_name} is now ${nextActive ? 'Active' : 'Deactivated'}.`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Could not update staff status.');
    }
  };

  // Reset Staff 4-digit PIN
  const handleConfirmPinReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId || !resetPinTarget) return;
    const cleanPin = newResetPin.replace(/\D/g, '').slice(0, 4);
    if (cleanPin.length !== 4) {
      showToast('error', 'New PIN must be exactly 4 digits.');
      return;
    }

    setSavingPinReset(true);
    try {
      const { data, error } = await supabase
        .from('store_staff')
        .update({ login_pin: cleanPin, updated_at: new Date().toISOString() })
        .eq('id', resetPinTarget.id)
        .eq('store_id', storeId)
        .select('*')
        .single();

      if (error) throw error;
      setStaffList((prev) => prev.map((s) => (s.id === resetPinTarget.id ? data : s)));
      showToast('success', `PIN reset for ${resetPinTarget.full_name}.`);
      setResetPinTarget(null);
      setNewResetPin('');
    } catch (err: any) {
      showToast('error', err?.message || 'Could not reset staff PIN.');
    } finally {
      setSavingPinReset(false);
    }
  };

  // Approve or Reject Staff Leave Requests
  const handleReviewLeaveRequest = async (
    leave: StaffLeave,
    nextStatus: 'Approved' | 'Rejected'
  ) => {
    if (!storeId) return;
    setUpdatingLeaveId(leave.id);
    try {
      const nowIso = new Date().toISOString();
      const { data, error } = await supabase
        .from('staff_leaves')
        .update({
          status: nextStatus,
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', leave.id)
        .eq('store_id', storeId)
        .select('*')
        .single();

      if (error) throw error;
      if (data) {
        setLeaveRequests((prev) =>
          prev.map((l) => (l.id === leave.id ? (data as StaffLeave) : l))
        );
      }
      showToast('success', `Leave request marked as ${nextStatus}.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Could not update leave request.');
    } finally {
      setUpdatingLeaveId(null);
    }
  };

  // Owner Manual Attendance Status Marking (1-tap Present / Late / Half-Day / Absent)
  const handleMarkAttendanceStatus = async (
    staff: StoreStaff,
    status: 'Present' | 'Late' | 'Half-Day' | 'Absent'
  ) => {
    if (!storeId) return;
    setMarkingStaffId(staff.id);
    const nowIso = new Date().toISOString();
    const existing = dailyAttendanceRows.get(staff.id);

    try {
      const upsertPayload = {
        store_id: storeId,
        staff_id: staff.id,
        attendance_date: selectedDate,
        clock_in:
          status === 'Absent' ? null : existing?.clock_in || (selectedDate === getTodayIstDate() ? nowIso : `${selectedDate}T04:00:00.000Z`),
        clock_out: status === 'Absent' ? null : existing?.clock_out || null,
        status,
        source: existing?.source === 'Staff Portal' ? existing.source : 'Owner Marked',
        updated_at: nowIso,
      };

      const { data, error } = await supabase
        .from('staff_attendance')
        .upsert(upsertPayload, { onConflict: 'store_id,staff_id,attendance_date' })
        .select('*')
        .single();

      if (error) throw error;

      setDailyAttendanceRows((prev) => {
        const next = new Map(prev);
        next.set(staff.id, data);
        return next;
      });
      if (selectedDate === getTodayIstDate()) {
        setTodayAttendanceMap((prev) => {
          const next = new Map(prev);
          next.set(staff.id, data);
          return next;
        });
      }
      showToast('success', `Marked ${staff.full_name} as ${status} (${selectedDate}).`);
    } catch (err: any) {
      console.error('[StaffManagement] Mark attendance error:', err);
      showToast('error', err?.message || 'Could not save attendance status.');
    } finally {
      setMarkingStaffId(null);
    }
  };

  // Monthly Attendance Aggregation
  const monthlySummaryByStaff = useMemo(() => {
    const map = new Map<
      string,
      { present: number; late: number; halfDay: number; absent: number; totalMinutes: number }
    >();
    for (const s of staffList) {
      map.set(s.id, { present: 0, late: 0, halfDay: 0, absent: 0, totalMinutes: 0 });
    }
    for (const row of monthlyAttendanceRows) {
      const bucket = map.get(row.staff_id) || {
        present: 0,
        late: 0,
        halfDay: 0,
        absent: 0,
        totalMinutes: 0,
      };
      if (row.status === 'Present') bucket.present += 1;
      else if (row.status === 'Late') bucket.late += 1;
      else if (row.status === 'Half-Day') bucket.halfDay += 1;
      else if (row.status === 'Absent') bucket.absent += 1;

      if (row.clock_in && row.clock_out) {
        const diff = new Date(row.clock_out).getTime() - new Date(row.clock_in).getTime();
        if (diff > 0) bucket.totalMinutes += Math.round(diff / 60000);
      }
      map.set(row.staff_id, bucket);
    }
    return map;
  }, [staffList, monthlyAttendanceRows]);

  if (!isOwner) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-3 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-[#E11D48] mx-auto">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-[#0F172A]">Store Owner Access Only</h2>
        <p className="text-xs text-[#64748B]">
          Staff Roster, Individual Power Overrides, and Salary Attendance Registers are strictly restricted to the Store Owner.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-full space-y-5">
      {/* Header & Sub-Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-[#0F172A] tracking-tight truncate">
              Staff Management, Powers &amp; Attendance
            </h1>
            <p className="text-xs text-[#64748B] truncate">
              Configure counter PINs, override granular employee permissions, and track daily shifts
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setActiveSubTab('roster')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                activeSubTab === 'roster'
                  ? 'bg-white text-[#4338CA] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              Staff &amp; Powers
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('attendance')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
                activeSubTab === 'attendance'
                  ? 'bg-white text-[#4338CA] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              <span>Attendance Register</span>
              {leaveRequests.filter((l) => l.status === 'Pending').length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-[#D97706] text-[10px] font-mono font-bold">
                  {leaveRequests.filter((l) => l.status === 'Pending').length}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={openAddStaffModal}
            className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Staff Member</span>
          </button>
        </div>
      </div>

      {/* Notifications */}
      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
              : 'bg-rose-50 border-rose-200 text-[#E11D48]'
          }`}
        >
          <div className="flex items-center gap-2">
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
            className="p-0.5 rounded hover:bg-white/60"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================= TAB 1: STAFF ROSTER & INDIVIDUAL POWER OVERRIDES ================= */}
      {activeSubTab === 'roster' && (
        <div className="space-y-4">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Total Staff
                </p>
                <p className="text-2xl font-black text-[#0F172A] font-mono mt-0.5">
                  {staffList.length}
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 text-[#4338CA] flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Active On Shift Today
                </p>
                <p className="text-2xl font-black text-[#0D9488] font-mono mt-0.5">
                  {activeOnShiftCount}
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-[#0D9488] flex items-center justify-center">
                <UserCheck className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Custom Power Overrides
                </p>
                <p className="text-2xl font-black text-[#4338CA] font-mono mt-0.5">
                  {customOverrideCount}
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 text-[#4338CA] flex items-center justify-center">
                <Sliders className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Staff Cards Grid */}
          {loading ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-xs text-[#64748B] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
              <span>Loading store staff roster...</span>
            </div>
          ) : staffList.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3 shadow-2xs">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 text-[#4338CA] flex items-center justify-center mx-auto">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">No Staff Members Added Yet</h3>
                <p className="text-xs text-[#64748B] mt-1 max-w-md mx-auto">
                  Add cashiers, helpers, or managers with 4-digit PINs for{' '}
                  <code className="font-mono text-[#4338CA]">staff.nivopos.in</code> and grant custom permissions per employee.
                </p>
              </div>
              <button
                type="button"
                onClick={openAddStaffModal}
                className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Staff Member</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {staffList.map((staff) => {
                const todayAtt = todayAttendanceMap.get(staff.id);
                const billCount = billCountByStaffId.get(staff.id) || 0;
                const isCustom =
                  staff.is_custom_powers ||
                  hasCustomPowerOverrides(staff.permissions || {}, staff.role_preset);
                const normalized = normalizePermissions(staff.permissions, staff.role_preset);

                return (
                  <div
                    key={staff.id}
                    className={`bg-white border rounded-2xl p-4 shadow-2xs flex flex-col justify-between gap-3 transition-all ${
                      staff.is_active
                        ? 'border-slate-200 hover:border-indigo-300'
                        : 'border-slate-200 opacity-70 bg-slate-50/70'
                    }`}
                  >
                    <div className="space-y-2.5">
                      {/* Card Top */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-bold text-[#0F172A] truncate">
                              {staff.full_name}
                            </h3>
                            {!staff.is_active && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-[10px] font-bold text-[#E11D48]">
                                Inactive
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-mono text-[#64748B] mt-0.5">
                            +91 {staff.mobile} • Shift {(staff.shift_start || '09:30').slice(0, 5)}
                          </p>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-bold text-[#0F172A]">
                            {staff.role_preset}
                          </span>
                          {isCustom && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-[#4338CA]">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>Custom Powers</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Shift Status & Bills Count */}
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                          <p className="text-[10px] text-[#64748B] font-semibold">Today's Shift</p>
                          {todayAtt?.clock_in ? (
                            <p className="text-[11px] font-bold text-[#0D9488] mt-0.5 truncate">
                              In {formatIstTime(todayAtt.clock_in)} ({todayAtt.status})
                            </p>
                          ) : todayAtt?.status === 'Absent' ? (
                            <p className="text-[11px] font-bold text-[#E11D48] mt-0.5">Absent</p>
                          ) : (
                            <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                              Not clocked in
                            </p>
                          )}
                        </div>

                        <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                          <p className="text-[10px] text-[#64748B] font-semibold">
                            Bills Generated
                          </p>
                          <p className="text-[11px] font-bold font-mono text-[#0F172A] mt-0.5 flex items-center gap-1">
                            <Receipt className="w-3 h-3 text-[#4338CA]" />
                            <span>{billCount} bills</span>
                          </p>
                        </div>
                      </div>

                      {/* Quick Highlight of Key Powers */}
                      <div className="flex flex-wrap gap-1">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-md border font-semibold ${
                            normalized.pos_edit_price
                              ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                          }`}
                        >
                          POS Rate Edit: {normalized.pos_edit_price ? 'ON' : 'LOCKED'}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-md border font-semibold ${
                            normalized.purchase_view_cost
                              ? 'bg-indigo-50 border-indigo-200 text-[#4338CA]'
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                          }`}
                        >
                          Cost View: {normalized.purchase_view_cost ? 'ON' : 'HIDDEN'}
                        </span>
                      </div>
                    </div>

                    {/* Actions Footer */}
                    <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditStaffModal(staff)}
                        className="flex-1 py-1.5 px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-[#4338CA] border border-indigo-200 text-xs font-bold flex items-center justify-center gap-1 transition-colors"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Edit Powers</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetPinTarget(staff);
                          setNewResetPin('');
                        }}
                        className="py-1.5 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center gap-1 transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Reset PIN</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(staff)}
                        className={`py-1.5 px-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                          staff.is_active
                            ? 'bg-rose-50 hover:bg-rose-100 text-[#E11D48] border-rose-200'
                            : 'bg-teal-50 hover:bg-teal-100 text-[#0D9488] border-teal-200'
                        }`}
                        title={staff.is_active ? 'Deactivate staff member' : 'Reactivate staff'}
                      >
                        {staff.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 2: ATTENDANCE REGISTER ================= */}
      {activeSubTab === 'attendance' && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          {/* Controls Header */}
          <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="flex items-center bg-white p-1 rounded-xl border border-slate-200 text-xs">
                <button
                  type="button"
                  onClick={() => setAttendanceMode('daily')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                    attendanceMode === 'daily'
                      ? 'bg-[#4338CA] text-white'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  Daily Register
                </button>
                <button
                  type="button"
                  onClick={() => setAttendanceMode('monthly')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                    attendanceMode === 'monthly'
                      ? 'bg-[#4338CA] text-white'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  Monthly Summary
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#4338CA]" />
              {attendanceMode === 'daily' ? (
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs font-mono font-bold text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                />
              ) : (
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs font-mono font-bold text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                />
              )}
            </div>
          </div>

          {loadingAttendance ? (
            <div className="p-12 text-center text-xs text-[#64748B] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
              <span>Loading attendance records...</span>
            </div>
          ) : staffList.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#64748B]">
              Add staff members first to track daily attendance.
            </div>
          ) : attendanceMode === 'daily' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[10px] font-semibold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Staff Member</th>
                    <th className="px-3 py-3">Shift Start</th>
                    <th className="px-3 py-3">Clock-In</th>
                    <th className="px-3 py-3">Clock-Out</th>
                    <th className="px-3 py-3">Total Hours</th>
                    <th className="px-3 py-3">Source</th>
                    <th className="px-4 py-3 text-right">Mark Status (1-Tap)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staffList
                    .filter((s) => s.is_active)
                    .map((staff) => {
                      const rec = dailyAttendanceRows.get(staff.id);
                      const isSavingRow = markingStaffId === staff.id;
                      const currentStatus = rec?.status || '';

                      return (
                        <tr key={staff.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <p className="font-bold text-[#0F172A]">{staff.full_name}</p>
                            <p className="text-[10px] text-[#64748B]">
                              {staff.role_preset} • {staff.mobile}
                            </p>
                          </td>
                          <td className="px-3 py-3 font-mono text-slate-600">
                            {(staff.shift_start || '09:30').slice(0, 5)}
                          </td>
                          <td className="px-3 py-3 font-mono font-semibold text-[#0F172A]">
                            {formatIstTime(rec?.clock_in)}
                          </td>
                          <td className="px-3 py-3 font-mono text-slate-700">
                            {formatIstTime(rec?.clock_out)}
                          </td>
                          <td className="px-3 py-3 font-mono font-semibold text-[#4338CA]">
                            {computeWorkedHours(rec?.clock_in, rec?.clock_out)}
                          </td>
                          <td className="px-3 py-3">
                            {rec?.source ? (
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  rec.source === 'Staff Portal'
                                    ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
                                    : 'bg-slate-100 border-slate-200 text-slate-700'
                                }`}
                              >
                                {rec.source === 'Staff Portal' ? 'Auto Login' : rec.source}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Unmarked</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                              {ATTENDANCE_STATUSES.map((st) => {
                                const selected = currentStatus === st;
                                const activeStyles =
                                  st === 'Present'
                                    ? 'bg-[#0D9488] text-white border-[#0D9488]'
                                    : st === 'Late'
                                      ? 'bg-amber-500 text-white border-amber-500'
                                      : st === 'Half-Day'
                                        ? 'bg-[#4338CA] text-white border-[#4338CA]'
                                        : 'bg-[#E11D48] text-white border-[#E11D48]';
                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    disabled={isSavingRow}
                                    onClick={() => void handleMarkAttendanceStatus(staff, st)}
                                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all ${
                                      selected
                                        ? activeStyles
                                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                                    }`}
                                  >
                                    {st}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[10px] font-semibold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Staff Member</th>
                    <th className="px-3 py-3 text-center">Present</th>
                    <th className="px-3 py-3 text-center">Late</th>
                    <th className="px-3 py-3 text-center">Half-Day</th>
                    <th className="px-3 py-3 text-center">Absent</th>
                    <th className="px-3 py-3 text-right">Logged Hours</th>
                    <th className="px-4 py-3 text-right">Base Salary (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staffList.map((staff) => {
                    const sum = monthlySummaryByStaff.get(staff.id) || {
                      present: 0,
                      late: 0,
                      halfDay: 0,
                      absent: 0,
                      totalMinutes: 0,
                    };
                    const hrs = Math.floor(sum.totalMinutes / 60);
                    const mins = sum.totalMinutes % 60;
                    return (
                      <tr key={staff.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-bold text-[#0F172A]">{staff.full_name}</p>
                          <p className="text-[10px] text-[#64748B]">{staff.role_preset}</p>
                        </td>
                        <td className="px-3 py-3 text-center font-mono font-bold text-[#0D9488]">
                          {sum.present}
                        </td>
                        <td className="px-3 py-3 text-center font-mono font-bold text-[#D97706]">
                          {sum.late}
                        </td>
                        <td className="px-3 py-3 text-center font-mono font-bold text-[#4338CA]">
                          {sum.halfDay}
                        </td>
                        <td className="px-3 py-3 text-center font-mono font-bold text-[#E11D48]">
                          {sum.absent}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-[#0F172A]">
                          {hrs}h {String(mins).padStart(2, '0')}m
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-700">
                          {staff.monthly_salary
                            ? `₹${Number(staff.monthly_salary).toLocaleString('en-IN')}`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Staff Leave Requests Approval Panel */}
          <div className="border-t border-slate-200 bg-slate-50/40">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-[#0F172A]">
                  Staff Leave Requests ({leaveRequests.length})
                </h4>
                <p className="text-[11px] text-[#64748B]">
                  Approve or reject leave applications submitted from the Staff Portal
                </p>
              </div>
              {leaveRequests.filter((l) => l.status === 'Pending').length > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[#D97706] text-[11px] font-bold">
                  {leaveRequests.filter((l) => l.status === 'Pending').length} Pending Approval
                </span>
              )}
            </div>

            {leaveSchemaMissing ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                Run the <code className="font-mono text-[#4338CA]">public.staff_leaves</code> SQL
                migration to enable staff leave approvals.
              </div>
            ) : leaveRequests.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                No leave requests submitted by staff yet.
              </div>
            ) : (
              <div className="overflow-x-auto bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[10px] font-semibold border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Staff Member</th>
                      <th className="px-3 py-2.5">Leave Date</th>
                      <th className="px-3 py-2.5">Type &amp; Reason</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaveRequests.map((leave) => {
                      const emp = staffList.find((s) => s.id === leave.staff_id);
                      const isPending = leave.status === 'Pending';
                      const badgeCls =
                        leave.status === 'Approved'
                          ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
                          : leave.status === 'Rejected'
                            ? 'bg-rose-50 border-rose-200 text-[#E11D48]'
                            : 'bg-amber-50 border-amber-200 text-[#D97706]';

                      return (
                        <tr key={leave.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-bold text-[#0F172A]">
                            {emp?.full_name || 'Staff Member'}
                            {emp?.role_preset && (
                              <span className="block text-[10px] font-normal text-[#64748B]">
                                {emp.role_preset}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono font-semibold text-[#0F172A] whitespace-nowrap">
                            {leave.leave_date}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="font-semibold text-[#1E293B]">{leave.leave_type}</span>
                            {leave.reason && (
                              <span className="block text-[11px] text-[#64748B]">
                                {leave.reason}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}`}
                            >
                              {leave.status}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {isPending || leave.status !== 'Approved' ? (
                                <button
                                  type="button"
                                  disabled={updatingLeaveId === leave.id}
                                  onClick={() => void handleReviewLeaveRequest(leave, 'Approved')}
                                  className="px-2.5 py-1 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-[11px] font-bold transition-colors disabled:opacity-50"
                                >
                                  Approve
                                </button>
                              ) : null}
                              {isPending || leave.status !== 'Rejected' ? (
                                <button
                                  type="button"
                                  disabled={updatingLeaveId === leave.id}
                                  onClick={() => void handleReviewLeaveRequest(leave, 'Rejected')}
                                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[#E11D48] text-[11px] font-bold transition-colors disabled:opacity-50"
                                >
                                  Reject
                                </button>
                              ) : null}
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
        </div>
      )}

      {/* ================= MODAL: ADD / EDIT STAFF & POWER OVERRIDE MATRIX ================= */}
      {staffModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[100] bg-slate-800/40 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
            <div className="w-full max-w-2xl max-h-[90dvh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[#0F172A]">
              {/* Header */}
              <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-[#4338CA] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#0F172A] truncate">
                      {editingStaff ? `Edit Staff & Powers — ${editingStaff.full_name}` : 'Add Staff Member'}
                    </h3>
                    <p className="text-[11px] text-[#64748B] truncate">
                      Assign role defaults or flip individual power toggles for this employee
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStaffModalOpen(false)}
                  className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveStaff} autoComplete="off" className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-5">
                  {/* Profile Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Rahul Verma"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA] focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        10-Digit Mobile Number *
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        required
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="9876543210"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#4338CA] focus:bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        4-Digit PIN *
                      </label>
                      <div className="relative">
                        <input
                          type={showPin ? 'text' : 'password'}
                          name="staff-pin-no-autofill"
                          autoComplete="new-password"
                          inputMode="numeric"
                          maxLength={4}
                          required
                          value={loginPin}
                          onFocus={() => setLoginPin('')}
                          onChange={(e) =>
                            setLoginPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                          }
                          placeholder="••••"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-3 pr-8 py-2 text-xs font-mono font-bold text-[#0F172A] focus:outline-none focus:border-[#4338CA] focus:bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPin((p) => !p)}
                          className="absolute right-2 top-2 text-slate-400 hover:text-slate-700"
                        >
                          {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        Shift Start
                      </label>
                      <input
                        type="time"
                        value={shiftStart}
                        onChange={(e) => setShiftStart(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#4338CA] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        Monthly Salary (₹)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={monthlySalary}
                        onChange={(e) =>
                          setMonthlySalary(e.target.value.replace(/[^0-9.]/g, ''))
                        }
                        placeholder="15000"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#4338CA] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                        Paid Leaves Quota
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={paidLeavesTotal}
                        onChange={(e) =>
                          setPaidLeavesTotal(e.target.value.replace(/\D/g, '').slice(0, 3))
                        }
                        placeholder="12"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#4338CA] focus:bg-white"
                      />
                    </div>

                    <div className="flex flex-col justify-end col-span-2 sm:col-span-4">
                      <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                        <span className="text-xs font-bold text-[#0F172A]">Active Staff Access</span>
                        <input
                          type="checkbox"
                          checked={isActive}
                          onChange={(e) => setIsActive(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Role Preset Selector */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                        Role Preset
                      </label>
                      {isModalCustomPowers && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-[#4338CA]">
                          <Sparkles className="w-3 h-3" />
                          <span>Custom Powers Override Active</span>
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {ROLE_PRESETS.map((preset) => {
                        const selected = rolePreset === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleRolePresetSelect(preset)}
                            className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                              selected
                                ? 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300'
                            }`}
                          >
                            {preset}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Individual Power Override Matrix (16 Granular Toggles) */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                      Individual Power Override Matrix (16 Controls)
                    </h4>
                    <div className="space-y-3">
                      {STAFF_PERMISSION_GROUPS.map((grp) => (
                        <div
                          key={grp.groupTitle}
                          className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                        >
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#4338CA]">
                            {grp.groupTitle}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {grp.items.map((item) => {
                              const enabled = Boolean(permissions[item.key]);
                              return (
                                <button
                                  key={item.key}
                                  type="button"
                                  onClick={() => handleTogglePermission(item.key)}
                                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all ${
                                    enabled
                                      ? 'bg-white border-teal-300 shadow-2xs'
                                      : 'bg-white/60 border-slate-200 opacity-80'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-[#0F172A] truncate">
                                      {item.label}
                                    </p>
                                    <p className="text-[10px] text-[#64748B] line-clamp-1">
                                      {item.description}
                                    </p>
                                  </div>
                                  <span
                                    className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                                      enabled ? 'bg-[#0D9488] justify-end' : 'bg-slate-300 justify-start'
                                    }`}
                                  >
                                    <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Pinned Footer */}
                <div className="shrink-0 px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setStaffModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingStaff}
                    className="px-5 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  >
                    {savingStaff ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving Staff...</span>
                      </>
                    ) : (
                      <span>{editingStaff ? 'Save Staff & Powers' : 'Create Staff Member'}</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* ================= MODAL: RESET 4-DIGIT STAFF PIN ================= */}
      {resetPinTarget &&
        createPortal(
          <div className="fixed inset-0 z-[105] bg-slate-800/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-5 shadow-2xl space-y-4 text-[#0F172A]">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#4338CA]" />
                  <span>Reset PIN — {resetPinTarget.full_name}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setResetPinTarget(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleConfirmPinReset} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    New 4-Digit Counter PIN
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    autoFocus
                    required
                    value={newResetPin}
                    onChange={(e) =>
                      setNewResetPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="4 digits (e.g. 4821)"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-center text-lg font-mono font-black tracking-[0.4em] text-[#0F172A] focus:outline-none focus:border-[#4338CA] focus:bg-white"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setResetPinTarget(null)}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingPinReset || newResetPin.length !== 4}
                    className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold disabled:opacity-50"
                  >
                    {savingPinReset ? 'Updating...' : 'Update PIN'}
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

export default StaffManagement;
