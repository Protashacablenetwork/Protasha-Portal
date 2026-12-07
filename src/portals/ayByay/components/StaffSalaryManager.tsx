import React, { useState, useMemo, useEffect } from 'react';
import { Staff, SalaryPayment, AppConfig } from '../types';
import { STAFF_DESIGNATIONS, PAYMENT_METHODS, formatCurrency, getMonthBengaliName, getNextMonthKey } from '../data/categories';
import { ConfirmModal } from './ConfirmModal';
import { StaffSalaryDetailPage } from './StaffSalaryDetailPage';
import { StaffAccount, StaffTransaction, QuickHisabOwner } from '../../../types';
import { safeStorage } from '../../../utils/safeStorage';
import { showToast } from '../../../utils/uiFeedback';
import { isActualStaffAccount, isSubAdminOrAdminAccountMatch } from '../../../utils/ownerDueSync';
import { OwnedRecordLike, TransactionModificationCheck, formatRemainingCountdown, normalizePhoneNumber } from '../../../utils/permissions';
import {
  Users,
  Plus,
  DollarSign,
  CheckCircle2,
  Clock,
  Printer,
  Edit2,
  Trash2,
  FileText,
  Calendar,
  Phone,
  Briefcase,
  AlertCircle,
  AlertTriangle,
  X,
  CreditCard,
  ArrowLeft,
  Sparkles,
  UserCheck
} from 'lucide-react';

interface StaffSalaryManagerProps {
  staffList: Staff[];
  salaries: SalaryPayment[];
  selectedMonth: string;
  onMonthChange: (month: string) => void;
  onAddStaff: (data: Omit<Staff, 'id' | 'createdAt'>) => Promise<boolean>;
  onUpdateStaff: (id: string, data: Partial<Staff>) => Promise<boolean>;
  onDeleteStaff: (id: string) => Promise<boolean>;
  onDisburseSalary: (data: {
    staffId: string;
    month: string;
    baseSalary: number;
    bonusOrAllowance: number;
    deductionOrAdvance: number;
    paymentStatus: 'paid' | 'pending';
    paymentDate?: string;
    paymentMethod?: string;
    voucherNumber?: string;
    note?: string;
  }) => Promise<boolean>;
  onDeleteSalary: (id: string) => Promise<boolean>;
  onViewSalarySlip: (salary: SalaryPayment) => void;
  config: AppConfig;
  onBackToDashboard?: () => void;
  isAdminLoggedIn?: boolean;
  isSubAdmin?: boolean;
  canModifyStaff?: (staff: Staff) => boolean;
  canModifySalary?: (sal: SalaryPayment) => boolean;
  getModifyInfo?: (rec: OwnedRecordLike) => TransactionModificationCheck;
  onRequireLogin?: () => void;
  staffAccounts?: StaffAccount[];
  onSaveStaffAccounts?: (accounts: StaffAccount[]) => void;
  quickHisabOwners?: QuickHisabOwner[];
  selectedStaffId?: string | null;
  onSelectStaffDetail?: (staff: Staff | null) => void;
}

export const StaffSalaryManager: React.FC<StaffSalaryManagerProps> = ({
  staffList,
  salaries,
  selectedMonth,
  onMonthChange,
  onAddStaff,
  onUpdateStaff,
  onDeleteStaff,
  onDisburseSalary,
  onDeleteSalary,
  onViewSalarySlip,
  config,
  onBackToDashboard,
  isAdminLoggedIn = false,
  isSubAdmin = false,
  canModifyStaff,
  canModifySalary,
  getModifyInfo,
  onRequireLogin,
  staffAccounts = [],
  onSaveStaffAccounts,
  quickHisabOwners = [],
  selectedStaffId,
  onSelectStaffDetail
}) => {
  const checkModifyStaff = (stf: Staff): boolean =>
    canModifyStaff ? canModifyStaff(stf) : isAdminLoggedIn;
  const checkModifySalary = (sal: SalaryPayment): boolean =>
    canModifySalary ? canModifySalary(sal) : isAdminLoggedIn;
  const [activeTab, setActiveTab] = useState<'payroll' | 'directory'>('payroll');
  const [payrollFilter, setPayrollFilter] = useState<'all' | 'paid' | 'pending'>('all');
  const [localSelectedStaffDetail, setLocalSelectedStaffDetail] = useState<Staff | null>(null);
  const [nonStaffVersion, setNonStaffVersion] = useState(0);

  useEffect(() => {
    const handleNonStaffUpdated = () => setNonStaffVersion((v) => v + 1);
    window.addEventListener('non-staff-users-updated', handleNonStaffUpdated);
    return () => window.removeEventListener('non-staff-users-updated', handleNonStaffUpdated);
  }, []);

  // Confirm Modal state
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });

  // Staff Form Modal State
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const [staffFormData, setStaffFormData] = useState({
    name: '',
    designation: STAFF_DESIGNATIONS[0],
    phone: '',
    joinDate: new Date().toISOString().split('T')[0],
    baseSalary: '' as number | '',
    status: 'active' as 'active' | 'inactive',
    notes: ''
  });

  // Salary Payment Modal State
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [selectedStaffForPay, setSelectedStaffForPay] = useState<Staff | null>(null);
  const [payFormData, setPayFormData] = useState({
    baseSalary: '' as string | number,
    bonusOrAllowance: '' as string | number,
    deductionOrAdvance: '' as string | number,
    paymentDate: new Date().toISOString().split('T')[0],
    paymentMethod: 'নগদ (Cash)',
    voucherNumber: '',
    note: ''
  });

  // Filter salaries for selected month
  const currentMonthSalaries = salaries.filter(s => s.month === selectedMonth);

  // Map salary records by staffId for fast lookup
  const salaryMap = new Map<string, SalaryPayment>();
  currentMonthSalaries.forEach(s => salaryMap.set(s.staffId, s));

  // Helper to match staff with staffAccounts (by id, phone or name)
  const getMatchedStaffAccount = (staff: Staff): StaffAccount | undefined => {
    if (!staff || !staffAccounts || staffAccounts.length === 0) return undefined;
    if (staff.id) {
      const byId = staffAccounts.find(a => a.id === staff.id);
      if (byId) return byId;
    }
    const clean = (s: string) => (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const cleanPhone = (p: string) => (p || '').replace(/[^0-9]/g, '');
    const sPhone = cleanPhone(staff.phone);
    const sName = clean(staff.name);

    if (sPhone && sPhone.length >= 10) {
      const byPhone = staffAccounts.find(a => cleanPhone(a.phone) === sPhone);
      if (byPhone) return byPhone;
    }

    const byExactName = staffAccounts.find(a => clean(a.name) === sName);
    if (byExactName) return byExactName;

    const byFuzzy = staffAccounts.find(a => {
      const aName = clean(a.name);
      return aName.includes(sName) || sName.includes(aName);
    });
    return byFuzzy;
  };

  // Remaining due (কোম্পানি পাওনা) of staff or owner
  const getStaffCompanyDue = (staff: Staff): number => {
    const acc = getMatchedStaffAccount(staff);
    if (acc && (acc.remainingDue || 0) > 0) {
      return acc.remainingDue;
    }
    return 0;
  };

  // Unify staffList with staffAccounts so synced name, phone, avatarUrl & status propagate everywhere
  const unifiedStaff = React.useMemo(() => {
    const list: Staff[] = [];
    const seenIds = new Set<string>();
    const seenPhones = new Set<string>();
    const cleanPhone = (p: string) => normalizePhoneNumber(p || '');
    const cleanName = (n: string) => (n || '').trim().toLowerCase().replace(/\s+/g, ' ');

    (staffList || []).forEach(s => {
      if (
        s &&
        s.id &&
        !seenIds.has(s.id) &&
        !isSubAdminOrAdminAccountMatch({ id: s.id, phone: s.phone, role: s.designation })
      ) {
        list.push(s);
        seenIds.add(s.id);
        const p = cleanPhone(s.phone);
        if (p.length >= 10) seenPhones.add(p);
      }
    });

    (staffAccounts || []).forEach(acc => {
      if (!acc || !acc.id || !isActualStaffAccount(acc)) return;
      const p = cleanPhone(acc.phone);
      const n = cleanName(acc.name);
      const matchedIdx = list.findIndex(
        s =>
          s.id === acc.id ||
          (p.length >= 10 && cleanPhone(s.phone) === p) ||
          (!p && n && cleanName(s.name) === n)
      );
      if (matchedIdx !== -1 || seenIds.has(acc.id) || (p.length >= 10 && seenPhones.has(p))) {
        const idx = matchedIdx !== -1
          ? matchedIdx
          : list.findIndex(s => s.id === acc.id || (p.length >= 10 && cleanPhone(s.phone) === p));
        if (idx !== -1) {
          list[idx] = {
            ...list[idx],
            name: acc.name || list[idx].name,
            designation: acc.role || list[idx].designation || 'লাইন টেকনিশিয়ান',
            baseSalary: acc.baseSalary || list[idx].baseSalary || 15000,
            phone: acc.phone || list[idx].phone,
            avatarUrl: acc.avatarUrl !== undefined ? acc.avatarUrl : list[idx].avatarUrl,
            status: acc.isActive !== false ? 'active' : 'inactive',
            recordedBy: acc.recordedBy || list[idx].recordedBy
          };
        }
        return;
      }
      seenIds.add(acc.id);
      if (p.length >= 10) seenPhones.add(p);
      list.push({
        id: acc.id,
        name: acc.name,
        designation: acc.role || 'লাইন টেকনিশিয়ান',
        phone: acc.phone,
        joinDate: acc.createdAt ? new Date(acc.createdAt).toISOString().split('T')[0] : '2026-01-01',
        baseSalary: acc.baseSalary || 15000,
        status: acc.isActive !== false ? 'active' : 'inactive',
        avatarUrl: acc.avatarUrl,
        notes: '',
        recordedBy: acc.recordedBy,
        createdAt: acc.createdAt || new Date().toISOString()
      });
    });

    return list;
  }, [staffList, staffAccounts, nonStaffVersion]);

  const activeStaffDetail = useMemo(() => {
    if (selectedStaffId !== undefined) {
      if (!selectedStaffId) return null;
      return unifiedStaff.find(s => s.id === selectedStaffId) || null;
    }
    return localSelectedStaffDetail;
  }, [selectedStaffId, unifiedStaff, localSelectedStaffDetail]);

  const openStaffDetail = (staff: Staff | null) => {
    if (onSelectStaffDetail) {
      onSelectStaffDetail(staff);
    } else {
      setLocalSelectedStaffDetail(staff);
    }
  };

  // Compute live payroll summary
  const activeStaff = unifiedStaff.filter(s => s.status === 'active');
  const totalBasePay = activeStaff.reduce((acc, s) => acc + s.baseSalary, 0);

  // Total company dues across active staff
  const totalStaffCompanyDues = activeStaff.reduce((acc, s) => acc + getStaffCompanyDue(s), 0);

  let paidTotal = 0;
  let paidCount = 0;
  let pendingCount = 0;

  activeStaff.forEach(stf => {
    const sal = salaryMap.get(stf.id);
    if (sal && sal.paymentStatus === 'paid') {
      paidTotal += (Number(sal.baseSalary) || 0) + (Number(sal.bonusOrAllowance) || 0);
      paidCount++;
    } else {
      pendingCount++;
    }
  });

  const pendingTotal = activeStaff.reduce((acc, stf) => {
    const sal = salaryMap.get(stf.id);
    if (sal && sal.paymentStatus === 'paid') return acc;
    if (sal) return acc + sal.netSalary;
    const due = getStaffCompanyDue(stf);
    return acc + Math.max(0, stf.baseSalary - due);
  }, 0);

  // Open add staff
  const handleOpenAddStaff = () => {
    if (!isAdminLoggedIn) {
      if (onRequireLogin) onRequireLogin();
      return;
    }
    setEditingStaff(null);
    setStaffFormData({
      name: '',
      designation: STAFF_DESIGNATIONS[0],
      phone: '',
      joinDate: new Date().toISOString().split('T')[0],
      baseSalary: '',
      status: 'active',
      notes: ''
    });
    setIsStaffModalOpen(true);
  };

  // Open edit staff
  const handleOpenEditStaff = (stf: Staff) => {
    if (!checkModifyStaff(stf)) {
      showToast('আপনি শুধুমাত্র নিজের যোগ করা কর্মীর তথ্য ৩০ মিনিটের মধ্যে এডিট করতে পারবেন', 'error');
      return;
    }
    setEditingStaff(stf);
    setStaffFormData({
      name: stf.name,
      designation: stf.designation,
      phone: stf.phone,
      joinDate: stf.joinDate,
      baseSalary: stf.baseSalary,
      status: stf.status,
      notes: stf.notes || ''
    });
    setIsStaffModalOpen(true);
  };

  // Submit staff
  const handleStaffFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffFormData.name.trim() || !staffFormData.phone.trim()) {
      showToast('অনুগ্রহ করে নাম এবং মোবাইল নম্বর দিন', 'warning');
      return;
    }

    const payload = {
      ...staffFormData,
      baseSalary: Number(staffFormData.baseSalary) || 0
    };

    if (editingStaff) {
      await onUpdateStaff(editingStaff.id, payload);
    } else {
      await onAddStaff(payload);
    }
    setIsStaffModalOpen(false);
  };

  // Open Pay Salary Modal
  const handleOpenPayModal = (staff: Staff, targetMonth?: string) => {
    if (!isAdminLoggedIn) {
      if (onRequireLogin) onRequireLogin();
      return;
    }
    const effectiveMonth = targetMonth || selectedMonth;
    const existing = salaries.find(s => s.staffId === staff.id && s.month === effectiveMonth);
    if (existing && !checkModifySalary(existing)) {
      showToast('অন্যের তৈরি বেতন রেকর্ড পরিবর্তন করার অনুমতি নেই', 'error');
      return;
    }
    if (targetMonth && targetMonth !== selectedMonth) {
      onMonthChange(targetMonth);
    }
    const companyDue = getStaffCompanyDue(staff);
    setSelectedStaffForPay(staff);

    // Populate deduction from existing pending/carry-forward record or live company due
    const defaultDeduction = existing && existing.deductionOrAdvance !== undefined && existing.deductionOrAdvance !== null
      ? (existing.deductionOrAdvance || (companyDue > 0 ? companyDue : ''))
      : (companyDue > 0 ? companyDue : '');

    const defaultNote = existing?.note || (companyDue > 0
      ? `${getMonthBengaliName(effectiveMonth)} মাসের বেতন (কোম্পানি পাওনা কর্তন: ৳${companyDue})`
      : `${getMonthBengaliName(effectiveMonth)} মাসের বেতন`);

    setPayFormData({
      baseSalary: existing ? existing.baseSalary : (staff.baseSalary || ''),
      bonusOrAllowance: existing && existing.bonusOrAllowance ? existing.bonusOrAllowance : '',
      deductionOrAdvance: defaultDeduction,
      paymentDate: existing?.paymentDate || new Date().toISOString().split('T')[0],
      paymentMethod: existing?.paymentMethod || 'নগদ (Cash)',
      voucherNumber: existing?.voucherNumber || `VCH-SAL-${Date.now().toString().slice(-4)}`,
      note: defaultNote
    });
    setIsPayModalOpen(true);
  };

  // Submit Pay Salary
  const handlePaySalarySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaffForPay) return;

    const deductionAmount = Number(payFormData.deductionOrAdvance) || 0;
    const baseSalaryNum = Number(payFormData.baseSalary) || 0;
    const bonusNum = Number(payFormData.bonusOrAllowance) || 0;

    const success = await onDisburseSalary({
      staffId: selectedStaffForPay.id,
      month: selectedMonth,
      baseSalary: baseSalaryNum,
      bonusOrAllowance: bonusNum,
      deductionOrAdvance: deductionAmount,
      paymentStatus: 'paid',
      paymentDate: payFormData.paymentDate,
      paymentMethod: payFormData.paymentMethod,
      voucherNumber: payFormData.voucherNumber,
      note: payFormData.note
    });

    if (success) {
      setIsPayModalOpen(false);
    }
  };

  // Quick Mark as Pending / Revert
  const handleMarkPending = async (staff: Staff) => {
    const existing = salaryMap.get(staff.id);
    if (!existing) return;
    if (!checkModifySalary(existing)) {
      showToast('আপনি শুধুমাত্র নিজের এন্ট্রি করা বেতন রেকর্ড ৩০ মিনিটের মধ্যে বাতিল করতে পারবেন', 'error');
      return;
    }
    setConfirmState({
      isOpen: true,
      title: 'বেতন বকেয়া চিহ্নিতকরণ',
      message: `আপনি কি ${staff.name} এর বেতন বকেয়া হিসেবে চিহ্নিত করতে চান? (কোম্পানি খরচের খতিয়ান থেকে লেনদেন মুছে যাবে)`,
      onConfirm: async () => {
        setConfirmState(prev => ({ ...prev, isOpen: false }));
        await onDeleteSalary(existing.id);
      }
    });
  };

  const activeDetailModInfo = activeStaffDetail && getModifyInfo ? getModifyInfo(activeStaffDetail) : null;
  const activeDetailCountdown =
    isSubAdmin && activeDetailModInfo?.allowed && Number.isFinite(activeDetailModInfo.remainingMs)
      ? formatRemainingCountdown(activeDetailModInfo.remainingMs, true)
      : null;
  const activeDetailSal = activeStaffDetail ? salaryMap.get(activeStaffDetail.id) : undefined;

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {activeStaffDetail ? (
        <StaffSalaryDetailPage
          staff={activeStaffDetail}
          salaries={salaries}
          selectedMonth={selectedMonth}
          companyDue={getStaffCompanyDue(activeStaffDetail)}
          config={config}
          isAdminLoggedIn={isAdminLoggedIn}
          canModifyStaff={checkModifyStaff(activeStaffDetail)}
          canDisburseSalary={isAdminLoggedIn && (!activeDetailSal || (activeDetailSal.paymentStatus !== 'paid' && checkModifySalary(activeDetailSal)))}
          staffModifyCountdown={activeDetailCountdown}
          onBack={() => openStaffDetail(null)}
          onPaySalary={(stf, targetMonth) => handleOpenPayModal(stf, targetMonth)}
          onEditStaff={(stf) => handleOpenEditStaff(stf)}
          onDeleteStaff={(stf) => {
            if (!checkModifyStaff(stf)) {
              showToast('আপনি শুধুমাত্র নিজের যোগ করা কর্মীকে ৩০ মিনিটের মধ্যে মুছতে পারবেন', 'error');
              return;
            }
            setConfirmState({
              isOpen: true,
              title: 'স্টাফ মুছে ফেলার নিশ্চিতকরণ',
              message: `আপনি কি নিশ্চিতভাবে ${stf.name} কে মুছে ফেলতে চান?`,
              onConfirm: async () => {
                setConfirmState(prev => ({ ...prev, isOpen: false }));
                openStaffDetail(null);
                await onDeleteStaff(stf.id);
              }
            });
          }}
        />
      ) : (
        <>
      {/* Top Header Card with Month Selector and Tab Navigation */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-200/20">
              <Briefcase className="w-6 h-6" />
            </div>
            <div>
              <p className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight leading-tight">
                {config.companyName && config.companyName.trim() && config.companyName.trim() !== 'স্মার্ট ব্যবস্থাপনা'
                  ? config.companyName.trim()
                  : 'প্রত্যাশা ক্যাবল নেটওয়ার্ক'}
              </p>
              <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5">
                ব্রডব্যান্ড ইন্টারনেট সার্ভিস প্রোভাইডার
              </p>
              <h2 className="text-sm sm:text-base font-bold text-slate-700 dark:text-slate-200 tracking-tight mt-1">
                স্টাফ ও কর্মচারীদের বেতন হিসাব (Payroll)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                ইঞ্জিনিয়ার, টেকনিশিয়ান ও কর্মচারীদের মাসিক বেতন ও পে-স্লিপ
              </p>
            </div>
          </div>

          {/* Month Selector & Add Staff Button */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>বেতন মাস:</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={e => onMonthChange(e.target.value)}
                className="bg-transparent font-bold text-slate-900 dark:text-slate-100 border-none outline-hidden cursor-pointer"
              />
            </div>

            {isAdminLoggedIn && (
              <button
                onClick={handleOpenAddStaff}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>নতুন কর্মী যোগ</span>
              </button>
            )}
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-2 mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button
            onClick={() => setActiveTab('payroll')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'payroll'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            💼 মাসিক পে-রোল ও বেতন শিট ({getMonthBengaliName(selectedMonth)})
          </button>
          <button
            onClick={() => setActiveTab('directory')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'directory'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            👥 কর্মচারীদের তালিকা ({unifiedStaff.length} জন)
          </button>
        </div>
      </div>

      {/* Summary KPI Cards for Selected Month - CLICKABLE AS REQUESTED */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Card 1: Total Active Staff */}
        <button
          type="button"
          onClick={() => {
            setActiveTab('directory');
            setPayrollFilter('all');
          }}
          className={`text-left p-4 rounded-2xl border transition-all shadow-2xs hover:shadow-md active:scale-98 cursor-pointer ${
            activeTab === 'directory'
              ? 'bg-indigo-50/80 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 ring-2 ring-indigo-500/20'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-800'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
              মোট কর্মী
            </span>
            <Users className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
          </div>
          <div className="text-2xl font-black text-slate-800 dark:text-slate-100 mt-1">
            {activeStaff.length} জন
          </div>
          <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold mt-0.5 block">
            তালিকা দেখতে ক্লিক করুন →
          </span>
        </button>

        {/* Card 2: Total Base Budget */}
        <button
          type="button"
          onClick={() => {
            setActiveTab('payroll');
            setPayrollFilter('all');
          }}
          className={`text-left p-4 rounded-2xl border transition-all shadow-2xs hover:shadow-md active:scale-98 cursor-pointer ${
            activeTab === 'payroll' && payrollFilter === 'all'
              ? 'bg-slate-100/90 dark:bg-slate-800 border-slate-400 dark:border-slate-600 ring-2 ring-slate-500/20'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
              নির্ধারিত মূল বেতন
            </span>
            <DollarSign className="w-4 h-4 text-slate-600 dark:text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-800 dark:text-slate-100 mt-1">
            {formatCurrency(totalBasePay, config.currencySymbol)}
          </div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-0.5 block">
            সব কর্মী দেখুন ({activeStaff.length} জন) →
          </span>
        </button>

        {/* Card 3: Paid Salary */}
        <button
          type="button"
          onClick={() => {
            setActiveTab('payroll');
            setPayrollFilter('paid');
          }}
          className={`text-left p-4 rounded-2xl border transition-all shadow-2xs hover:shadow-md active:scale-98 cursor-pointer ${
            activeTab === 'payroll' && payrollFilter === 'paid'
              ? 'bg-emerald-100 dark:bg-emerald-950/80 border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-500/30'
              : 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/80 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider block">
              পরিশোধিত বেতন
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-800 dark:text-emerald-300 mt-1">
            {formatCurrency(paidTotal, config.currencySymbol)}
          </div>
          <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold mt-0.5 block">
            {paidCount} জন পরিশোধিত (ফিল্টার) →
          </span>
        </button>

        {/* Card 4: Pending Salary */}
        <button
          type="button"
          onClick={() => {
            setActiveTab('payroll');
            setPayrollFilter('pending');
          }}
          className={`text-left p-4 rounded-2xl border transition-all shadow-2xs hover:shadow-md active:scale-98 cursor-pointer ${
            activeTab === 'payroll' && payrollFilter === 'pending'
              ? 'bg-amber-100 dark:bg-amber-950/80 border-amber-400 dark:border-amber-600 ring-2 ring-amber-500/30'
              : 'bg-amber-50/50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/80 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 uppercase tracking-wider block">
              বকেয়া বেতন
            </span>
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-2xl font-black text-amber-800 dark:text-amber-300 mt-1">
            {formatCurrency(pendingTotal, config.currencySymbol)}
          </div>
          <span className="text-[10px] text-amber-700 dark:text-amber-400 font-bold mt-0.5 block">
            {pendingCount} জন বকেয়া (ফিল্টার) →
          </span>
        </button>
      </div>

      {/* TAB 1: MONTHLY PAYROLL SHEET */}
      {activeTab === 'payroll' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {getMonthBengaliName(selectedMonth)} মাসের বেতন হিসাব খতিয়ান
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                বেতন পরিশোধ করলে স্বয়ংক্রিয়ভাবে কোম্পানির খরচের খতিয়ান ও ব্যাকআপে রেকর্ড যোগ হয়
              </p>
            </div>
            {/* Quick Filter Buttons */}
            <div className="flex items-center gap-1.5 self-start sm:self-auto bg-slate-100 p-1 rounded-xl">
              <button
                onClick={() => setPayrollFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  payrollFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                সব কর্মী ({activeStaff.length})
              </button>
              <button
                onClick={() => setPayrollFilter('paid')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 ${
                  payrollFilter === 'paid'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                <span>পরিশোধিত ({paidCount})</span>
              </button>
              <button
                onClick={() => setPayrollFilter('pending')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 ${
                  payrollFilter === 'pending'
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'text-amber-700 hover:bg-amber-50'
                }`}
              >
                <Clock className="w-3 h-3" />
                <span>বকেয়া ({pendingCount})</span>
              </button>
            </div>
          </div>

          {/* Company dues auto-deduction status banner if any active staff has dues */}
          {totalStaffCompanyDues > 0 && (
            <div className="mx-4 sm:mx-5 my-3 p-3.5 bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-start sm:items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-700 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                </div>
                <div>
                  <p className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                    <span>স্টাফ কালেকশন ও কোম্পানি পাওনা কর্তন সমন্বয় সক্রিয়</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 text-[10px] font-black">
                      স্বয়ংক্রিয় কর্তন
                    </span>
                  </p>
                  <p className="text-[11px] text-amber-800/90 mt-0.5 leading-relaxed">
                    মালিক বা কর্মীদের কাছে কোম্পানির সর্বমোট <strong>৳{totalStaffCompanyDues.toLocaleString('bn-BD')}</strong> পাওনা রয়েছে। বেতন তৈরি ও পরিশোধের সময় এই অর্থ স্বয়ংক্রিয়ভাবে কর্তন করে নিট প্রদেয় নির্ধারণ হচ্ছে এবং কালেকশন খাতা থেকে সমন্বয় হবে।
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="text-[10px] text-amber-700 block font-semibold">মোট বকেয়া পাওনা</span>
                <span className="px-3 py-1 rounded-xl bg-amber-200 text-amber-950 font-black text-xs inline-block">
                  ৳{totalStaffCompanyDues.toLocaleString('bn-BD')}
                </span>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="px-4 py-3">কর্মীর নাম ও পদবি</th>
                  <th className="px-3 py-3">মূল বেতন</th>
                  <th className="px-3 py-3">ভাতা/ওভারটাইম (+)</th>
                  <th className="px-3 py-3">অগ্রিম/কর্তন (-)</th>
                  <th className="px-3 py-3 font-extrabold text-slate-800">মোট নিট প্রদেয়</th>
                  <th className="px-3 py-3">স্ট্যাটাস</th>
                  <th className="px-4 py-3 text-right">পদক্ষেপ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeStaff.filter(staff => {
                  const sal = salaryMap.get(staff.id);
                  const isPaid = sal && sal.paymentStatus === 'paid';
                  if (payrollFilter === 'paid') return isPaid;
                  if (payrollFilter === 'pending') return !isPaid;
                  return true;
                }).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      {payrollFilter === 'paid'
                        ? 'এই মাসে এখনো কোনো কর্মীর বেতন পরিশোধ করা হয়নি'
                        : payrollFilter === 'pending'
                        ? 'কোনো কর্মীর বেতন বকেয়া নেই (সবাই পরিশোধিত)'
                        : 'কোনো সক্রিয় কর্মচারী পাওয়া যায়নি। উপরে "নতুন কর্মী যোগ" বাটনে ক্লিক করুন।'}
                    </td>
                  </tr>
                ) : (
                  activeStaff.filter(staff => {
                    const sal = salaryMap.get(staff.id);
                    const isPaid = sal && sal.paymentStatus === 'paid';
                    if (payrollFilter === 'paid') return isPaid;
                    if (payrollFilter === 'pending') return !isPaid;
                    return true;
                  }).map(staff => {
                    const sal = salaryMap.get(staff.id);
                    const isPaid = sal && sal.paymentStatus === 'paid';
                    const companyDue = getStaffCompanyDue(staff);
                    const base = sal ? sal.baseSalary : staff.baseSalary;
                    const bonus = sal ? sal.bonusOrAllowance : 0;
                    const deduction = sal ? sal.deductionOrAdvance : (companyDue > 0 ? companyDue : 0);
                    const net = sal ? sal.netSalary : Math.max(0, base + bonus - deduction);

                    return (
                      <tr
                        key={staff.id}
                        onClick={() => openStaffDetail(staff)}
                        className="hover:bg-indigo-50/40 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            {staff.avatarUrl ? (
                              <img
                                src={staff.avatarUrl}
                                alt={staff.name}
                                className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-extrabold text-sm shrink-0">
                                {(staff.name || 'S').charAt(0)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-slate-100 text-sm flex items-center gap-1.5">
                                <span className="truncate">{staff.name}</span>
                                <span className="text-[10px] text-indigo-600 font-semibold shrink-0">রশিদ →</span>
                              </div>
                              <div className="text-slate-500 flex items-center gap-2 mt-0.5 flex-wrap">
                                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                                  {staff.designation}
                                </span>
                                <span className="text-[10px]">{staff.phone}</span>
                              </div>
                              {companyDue > 0 && (
                                <div className="mt-1">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-bold">
                                    <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                    <span>কোম্পানি পাওনা: ৳{companyDue.toLocaleString('bn-BD')} (বেতন থেকে কর্তনযোগ্য)</span>
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-3.5 font-semibold text-slate-800">
                          {formatCurrency(base, config.currencySymbol)}
                        </td>

                        <td className="px-3 py-3.5 text-emerald-600 font-medium">
                          {bonus > 0 ? `+${formatCurrency(bonus, config.currencySymbol)}` : '—'}
                        </td>

                        <td className="px-3 py-3.5 text-rose-600 font-medium">
                          {sal ? (
                            sal.deductionOrAdvance > 0 ? `-${formatCurrency(sal.deductionOrAdvance, config.currencySymbol)}` : '—'
                          ) : companyDue > 0 ? (
                            <span className="text-amber-700 font-bold block">
                              -{formatCurrency(companyDue, config.currencySymbol)}
                              <span className="text-[9px] text-amber-600 block">
                                {companyDue > base + bonus
                                  ? `(অতিরিক্ত ৳${(companyDue - (base + bonus)).toLocaleString('bn-BD')} পরের মাসে যাবে)`
                                  : '(পাওনা কর্তন)'}
                              </span>
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>

                        <td className="px-3 py-3.5 font-black text-sm text-slate-900">
                          {formatCurrency(net, config.currencySymbol)}
                          {sal && isPaid && (
                            <span className="text-[9px] text-indigo-700 font-bold block">
                              ব্যয়ে পূর্ণ বেতন: {formatCurrency(base + bonus, config.currencySymbol)}
                            </span>
                          )}
                          {!sal && companyDue > 0 && (
                            <span className="text-[9px] text-amber-700 font-bold block">
                              (পাওনা কর্তন শেষে)
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                              isPaid
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : 'bg-amber-100 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {isPaid ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>পরিশোধিত</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3 text-amber-600" />
                                <span>বকেয়া</span>
                              </>
                            )}
                          </span>
                          {isPaid && sal?.paymentDate && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {sal.paymentDate} • {sal.paymentMethod || 'নগদ'}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3.5 text-right" onClick={e => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            {isPaid ? (
                              <>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onViewSalarySlip(sal!);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold transition-colors cursor-pointer"
                                  title="বেতন স্লিপ প্রিন্ট করুন"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  <span>রসিদ</span>
                                </button>
                                {sal && checkModifySalary(sal) && (
                                  <>
                                    {isSubAdmin && getModifyInfo && (() => {
                                      const info = getModifyInfo(sal);
                                      return info.allowed && Number.isFinite(info.remainingMs) ? (
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[9px] font-bold">
                                          <Clock className="w-2.5 h-2.5" />
                                          {formatRemainingCountdown(info.remainingMs, true)}
                                        </span>
                                      ) : null;
                                    })()}
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleMarkPending(staff);
                                      }}
                                      className="px-2 py-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                                      title="রোলব্যাক / বাতিল করুন"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </>
                            ) : (
                              isAdminLoggedIn && (!sal || checkModifySalary(sal)) && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenPayModal(staff);
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs transition-colors cursor-pointer"
                                >
                                  <DollarSign className="w-3.5 h-3.5" />
                                  <span>বেতন প্রদান</span>
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: STAFF DIRECTORY */}
      {activeTab === 'directory' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                ইন্টারনেট কোম্পানির সকল কর্মচারীদের ডাটাবেজ
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                নেটওয়ার্ক ইঞ্জিনিয়ার, লাইন টেকনিশিয়ান ও বিল কালেকশন কর্মীদের তালিকা
              </p>
            </div>
            {isAdminLoggedIn && (
              <button
                onClick={handleOpenAddStaff}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>নতুন কর্মী যোগ</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5">
            {unifiedStaff.map(staff => {
              const currentSal = salaryMap.get(staff.id);
              const isPaid = currentSal && currentSal.paymentStatus === 'paid';
              const canModThisStaff = checkModifyStaff(staff);
              const staffModInfo = getModifyInfo ? getModifyInfo(staff) : null;
              return (
                <div
                  key={staff.id}
                  onClick={() => openStaffDetail(staff)}
                  className="p-4 rounded-2xl border border-slate-200 hover:border-indigo-400 hover:shadow-md transition-all bg-slate-50/50 flex flex-col justify-between gap-3 cursor-pointer group"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        {staff.avatarUrl ? (
                          <img
                            src={staff.avatarUrl}
                            alt={staff.name}
                            className="w-11 h-11 rounded-2xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-black text-base shrink-0">
                            {(staff.name || 'S').charAt(0)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h4 className="font-bold text-slate-900 text-base group-hover:text-indigo-600 transition-colors truncate">{staff.name}</h4>
                            <span className="text-[10px] text-indigo-500 font-bold opacity-0 group-hover:opacity-100 transition-opacity shrink-0">বিস্তারিত তথ্য →</span>
                          </div>
                          <span className="inline-block mt-0.5 px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold border border-indigo-200">
                            {staff.designation}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          staff.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {staff.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 mt-3 pt-3 border-t border-slate-200">
                      <div>
                        <span className="text-slate-400 block text-[10px]">মোবাইল নম্বর:</span>
                        <span className="font-semibold text-slate-800">{staff.phone}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">মূল মাসিক বেতন:</span>
                        <span className="font-bold text-slate-900">
                          {formatCurrency(staff.baseSalary, config.currencySymbol)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">যোগদানের তারিখ:</span>
                        <span>{staff.joinDate}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">চলতি মাস ({getMonthBengaliName(selectedMonth)}):</span>
                        <span className={`font-bold ${isPaid ? 'text-emerald-600' : 'text-amber-600'}`}>
                          {isPaid ? '✓ পরিশোধিত' : '⏳ বকেয়া'}
                        </span>
                      </div>
                      {staff.notes && (
                        <div className="col-span-2 text-[11px] text-slate-500 italic bg-white p-2 rounded-lg border border-slate-100 mt-1">
                          {staff.notes}
                        </div>
                      )}
                    </div>
                  </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200" onClick={e => e.stopPropagation()}>
                    <button
                      onClick={() => openStaffDetail(staff)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
                    >
                      <span>বিস্তারিত ও বেতন রশিদ →</span>
                    </button>
                    {canModThisStaff && (
                      <div className="flex items-center gap-1.5">
                        {isSubAdmin && staffModInfo?.allowed && Number.isFinite(staffModInfo.remainingMs) && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[9px] font-bold">
                            <Clock className="w-2.5 h-2.5" />
                            {formatRemainingCountdown(staffModInfo.remainingMs, true)}
                          </span>
                        )}
                        <button
                          onClick={() => handleOpenEditStaff(staff)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-medium transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>এডিট</span>
                        </button>
                        <button
                          onClick={() => {
                            if (!checkModifyStaff(staff)) {
                              showToast('আপনি শুধুমাত্র নিজের যোগ করা কর্মীকে ৩০ মিনিটের মধ্যে মুছতে পারবেন', 'error');
                              return;
                            }
                            setConfirmState({
                              isOpen: true,
                              title: 'স্টাফ মুছে ফেলার নিশ্চিতকরণ',
                              message: `আপনি কি নিশ্চিতভাবে ${staff.name} কে মুছে ফেলতে চান?`,
                              onConfirm: async () => {
                                setConfirmState(prev => ({ ...prev, isOpen: false }));
                                await onDeleteStaff(staff.id);
                              }
                            });
                          }}
                          className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                          title="মুছুন"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
        </>
      )}

      {/* MODAL 1: ADD / EDIT STAFF MODAL */}
      {isStaffModalOpen && (
        <div 
          onClick={() => setIsStaffModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-3xl shadow-2xl max-w-md w-full my-auto overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between p-5 bg-slate-50 border-b border-slate-200">
              <h3 className="font-bold text-slate-900 text-base">
                {editingStaff ? 'কর্মীর তথ্য এডিট করুন' : 'নতুন কর্মচারী যোগ করুন'}
              </h3>
              <button
                onClick={() => setIsStaffModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleStaffFormSubmit} className="p-5 space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">কর্মীর নাম *</label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: তানভীর আহমেদ"
                  value={staffFormData.name}
                  onChange={e => setStaffFormData({ ...staffFormData, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">পদবি (Designation) *</label>
                <select
                  value={staffFormData.designation}
                  onChange={e => setStaffFormData({ ...staffFormData, designation: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  {STAFF_DESIGNATIONS.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">মোবাইল নম্বর *</label>
                  <input
                    type="tel"
                    required
                    placeholder="017XX-XXXXXX"
                    value={staffFormData.phone}
                    onChange={e => setStaffFormData({ ...staffFormData, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">মূল মাসিক বেতন (৳) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="any"
                    placeholder="যেমন: ১৫০০০"
                    value={staffFormData.baseSalary === 0 ? '' : staffFormData.baseSalary}
                    onChange={e => setStaffFormData({ ...staffFormData, baseSalary: e.target.value === '' ? '' : Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">যোগদানের তারিখ</label>
                  <input
                    type="date"
                    value={staffFormData.joinDate}
                    onChange={e => setStaffFormData({ ...staffFormData, joinDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">কর্মীর অবস্থা</label>
                  <select
                    value={staffFormData.status}
                    onChange={e => setStaffFormData({ ...staffFormData, status: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  >
                    <option value="active">সক্রিয় (Active)</option>
                    <option value="inactive">নিষ্ক্রিয় (Inactive)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">কাজের বিবরণ / নোট (ঐচ্ছিক)</label>
                <textarea
                  rows={2}
                  placeholder="যেমন: লাইন মেইনটেন্যান্স ও স্প্লাইসিং এর দায়িত্বে"
                  value={staffFormData.notes}
                  onChange={e => setStaffFormData({ ...staffFormData, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsStaffModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-xs"
                >
                  {editingStaff ? 'আপডেট করুন' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: DISBURSE SALARY PAYMENT MODAL */}
      {isPayModalOpen && selectedStaffForPay && (
        <div 
          onClick={() => setIsPayModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-3xl shadow-2xl max-w-md sm:max-w-lg w-full my-auto max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="p-5 bg-gradient-to-r from-emerald-600 to-teal-700 text-white shrink-0">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs text-emerald-100 uppercase font-semibold tracking-wider">
                    বেতন পরিশোধ ফরম
                  </span>
                  <h3 className="font-bold text-lg text-white mt-0.5">
                    {selectedStaffForPay.name}
                  </h3>
                  <p className="text-xs text-emerald-100">
                    {selectedStaffForPay.designation} • {getMonthBengaliName(selectedMonth)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPayModalOpen(false)}
                  className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <form onSubmit={handlePaySalarySubmit} className="p-5 space-y-4 text-xs overflow-y-auto">
              {(() => {
                const companyDue = getStaffCompanyDue(selectedStaffForPay);
                if (companyDue <= 0) return null;
                return (
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-2xl flex items-center justify-between gap-2 shadow-2xs">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-700 flex items-center justify-center shrink-0">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-amber-950 dark:text-amber-200">
                          কোম্পানি পাওনা: ৳{companyDue.toLocaleString('bn-BD')}
                        </p>
                        <p className="text-[10px] text-amber-800 dark:text-amber-300 mt-0.5">
                          বেতন থেকে কর্তন করলে কালেকশন খাতা থেকে স্বয়ংক্রিয়ভাবে সমন্বয় হবে
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPayFormData(prev => ({
                          ...prev,
                          deductionOrAdvance: companyDue,
                          note: `${getMonthBengaliName(selectedMonth)} মাসের বেতন (কোম্পানি পাওনা কর্তন: ৳${companyDue})`
                        }));
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] shrink-0 cursor-pointer shadow-2xs transition-colors"
                    >
                      পাওনা কর্তন করুন
                    </button>
                  </div>
                );
              })()}

              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-medium text-slate-600">মূল বেতন (Base Salary):</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={payFormData.baseSalary}
                    onChange={e => setPayFormData({ ...payFormData, baseSalary: e.target.value })}
                    className="w-32 text-right font-bold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    placeholder="0"
                  />
                </div>
                <div className="flex justify-between items-center text-emerald-700">
                  <span className="font-medium">(+) ভাতা / বোনাস / ওভারটাইম:</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={payFormData.bonusOrAllowance}
                    onChange={e => setPayFormData({ ...payFormData, bonusOrAllowance: e.target.value })}
                    className="w-32 text-right font-bold px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    placeholder="0"
                  />
                </div>
                <div className="flex justify-between items-center text-rose-700">
                  <span className="font-medium">(-) অগ্রিম / কোম্পানি পাওনা কর্তন:</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={payFormData.deductionOrAdvance}
                    onChange={e => setPayFormData({ ...payFormData, deductionOrAdvance: e.target.value })}
                    className="w-32 text-right font-bold px-2.5 py-1.5 bg-white border border-rose-300 rounded-lg text-xs text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    placeholder="0"
                  />
                </div>
                {(() => {
                  const grossPay = (Number(payFormData.baseSalary) || 0) + (Number(payFormData.bonusOrAllowance) || 0);
                  const requestedDeduct = Math.max(0, Number(payFormData.deductionOrAdvance) || 0);
                  const appliedDeduct = Math.min(grossPay, requestedDeduct);
                  const netCashPay = Math.max(0, grossPay - appliedDeduct);
                  const companyDueNow = getStaffCompanyDue(selectedStaffForPay);
                  const settledCompanyDue = Math.min(appliedDeduct, companyDueNow);
                  const remainingCompanyDueAfter = Math.max(0, companyDueNow - settledCompanyDue);
                  const excessDeductRequested = Math.max(0, requestedDeduct - appliedDeduct);
                  const nextMonthRollover = Math.max(excessDeductRequested, remainingCompanyDueAfter);
                  const nextMonthName = getMonthBengaliName(getNextMonthKey(selectedMonth));

                  return (
                    <>
                      <div className="pt-2 border-t border-slate-200 space-y-1.5">
                        <div className="flex justify-between items-center text-xs text-indigo-900 font-bold">
                          <span>মোট মূল বেতন (কোম্পানির ব্যয়ে অটো এন্ট্রি হবে):</span>
                          <span>{formatCurrency(grossPay, config.currencySymbol)}</span>
                        </div>
                        {requestedDeduct > grossPay && (
                          <div className="flex justify-between items-center text-[11px] text-rose-700 font-semibold">
                            <span>এ মাসে বেতন থেকে কর্তন হবে:</span>
                            <span>-{formatCurrency(appliedDeduct, config.currencySymbol)}</span>
                          </div>
                        )}
                        <div className="flex justify-between items-center font-black text-sm text-slate-900 pt-1">
                          <span>হাতে প্রদেয় নিট নগদ বেতন:</span>
                          <span className="text-emerald-700 text-base">
                            {formatCurrency(netCashPay, config.currencySymbol)}
                          </span>
                        </div>
                      </div>

                      {nextMonthRollover > 0 && (requestedDeduct > 0 || companyDueNow > grossPay) && (
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-950 font-semibold flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>
                            বেতন থেকে কর্তনের পরও আরও <strong>{formatCurrency(nextMonthRollover, config.currencySymbol)}</strong> পাওনা অবশিষ্ট থাকবে, যা স্বয়ংক্রিয়ভাবে পরবর্তী মাস (<strong>{nextMonthName}</strong>)-এ এন্ট্রি হয়ে যাবে।
                          </span>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">পরিশোধের তারিখ *</label>
                  <input
                    type="date"
                    required
                    value={payFormData.paymentDate}
                    onChange={e => setPayFormData({ ...payFormData, paymentDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">পরিশোধের মাধ্যম *</label>
                  <select
                    value={payFormData.paymentMethod}
                    onChange={e => setPayFormData({ ...payFormData, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  >
                    {PAYMENT_METHODS.map(m => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">ভাউচার নম্বর</label>
                <input
                  type="text"
                  placeholder="VCH-SAL-0901"
                  value={payFormData.voucherNumber}
                  onChange={e => setPayFormData({ ...payFormData, voucherNumber: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">মন্তব্য (নোট)</label>
                <input
                  type="text"
                  placeholder="যেমন: সেপ্টেম্বর মাসের বেতন ও নাইট শিফট ভাতা"
                  value={payFormData.note}
                  onChange={e => setPayFormData({ ...payFormData, note: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-xl text-[11px] text-indigo-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <span>
                  বেতন পরিশোধ করলে কর্তন বাদ দিয়ে কর্মীকে নিট টাকা প্রদান করা হবে, তবে আয়-ব্যয় খতিয়ানে <strong>পূর্ণ বেতন (মূল + বোনাস)</strong> স্বয়ংক্রিয়ভাবে খরচ হিসাবে যুক্ত হবে।
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsPayModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>বেতন নিশ্চিত ও পরিশোধ করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reusable Confirm Modal */}
      <ConfirmModal
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        confirmText="হ্যাঁ, নিশ্চিত"
        cancelText="বাতিল"
        type="danger"
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
