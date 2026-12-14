import { QuickHisabOwner, StaffAccount, StaffAttendanceRecord, StaffTransaction, UserSession } from '../types';
import { SalaryPayment } from '../portals/ayByay/types';
import { getMonthBengaliName, getTransactionMonth } from '../portals/ayByay/data/categories';
import { getLocalYearMonth, toEnglishNumber } from './formatters';
import { loadFirebase, loadFirestore, reportCloudError, CloudOperationType } from './cloudBridge';
import { normalizePhoneNumber } from './permissions';
import { safeStorage } from './safeStorage';
import { broadcastStaffAccounts, upsertSingleStaffToCloud } from './staffSync';

export interface NonStaffUserRef {
  id: string;
  phoneNorm: string;
  role: 'admin' | 'sub-admin';
}

const NON_STAFF_USER_REFS_KEY = 'protyasha_non_staff_user_refs';
let cachedNonStaffUserRefs: NonStaffUserRef[] | null = null;

export const getNonStaffUserRefs = (): NonStaffUserRef[] => {
  if (cachedNonStaffUserRefs !== null) return cachedNonStaffUserRefs;
  try {
    const raw = safeStorage.getItem(NON_STAFF_USER_REFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        cachedNonStaffUserRefs = parsed.filter(
          (r) => r && (typeof r.id === 'string' || typeof r.phoneNorm === 'string')
        );
        return cachedNonStaffUserRefs;
      }
    }
  } catch {}
  cachedNonStaffUserRefs = [];
  return cachedNonStaffUserRefs;
};

export const setNonStaffUserRefs = (refs: NonStaffUserRef[]): void => {
  const dedupedMap = new Map<string, NonStaffUserRef>();
  (refs || []).forEach((r) => {
    if (!r) return;
    const id = String(r.id || '').trim();
    const phoneNorm = String(r.phoneNorm || '').trim();
    const role = r.role === 'admin' ? 'admin' : 'sub-admin';
    if (!id && phoneNorm.length < 6) return;
    const key = `${role}:${id}:${phoneNorm}`;
    dedupedMap.set(key, { id, phoneNorm, role });
  });
  const next = Array.from(dedupedMap.values());
  const prevSerialized = JSON.stringify(getNonStaffUserRefs());
  const nextSerialized = JSON.stringify(next);
  cachedNonStaffUserRefs = next;
  if (prevSerialized !== nextSerialized) {
    try {
      safeStorage.setItem(NON_STAFF_USER_REFS_KEY, nextSerialized);
    } catch {}
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('non-staff-users-updated', { detail: next }));
      }
    } catch {}
  }
};

export const isOwnerRoleAccount = (acc?: Pick<StaffAccount, 'role'> | { role?: string; designation?: string } | null): boolean => {
  if (!acc || (acc as StaffAccount).isActive === false) return false;
  const roleText = `${acc.role || ''} ${(acc as any).designation || ''}`.toLowerCase();
  return (
    roleText.includes('মালিক') ||
    roleText.includes('অংশীদার') ||
    roleText.includes('owner') ||
    roleText.includes('partner')
  );
};

export const hasExplicitStaffRoleKeyword = (
  acc?: Pick<StaffAccount, 'role'> | { role?: string; designation?: string } | null
): boolean => {
  if (!acc) return false;
  const roleText = `${acc.role || ''} ${(acc as any).designation || ''}`.toLowerCase();
  if (roleText.includes('স্টাফ নয়') || roleText.includes('not staff')) return false;
  return (
    roleText.includes('স্টাফ') ||
    roleText.includes('staff') ||
    roleText.includes('টেকনিশিয়ান') ||
    roleText.includes('টেকনিশিয়ান') ||
    roleText.includes('technician') ||
    roleText.includes('স্প্লাইসার') ||
    roleText.includes('splicer') ||
    roleText.includes('ম্যানেজার') ||
    roleText.includes('manager') ||
    roleText.includes('কালেক্টর') ||
    roleText.includes('collector') ||
    roleText.includes('বিল সংগ্রাহক') ||
    roleText.includes('কর্মী')
  );
};

export const isDualOwnerStaffAccount = (
  acc?: Pick<StaffAccount, 'role'> | { role?: string; designation?: string } | null
): boolean => isOwnerRoleAccount(acc) && hasExplicitStaffRoleKeyword(acc);

export const isSubAdminOrAdminRoleText = (
  acc?: Pick<StaffAccount, 'role'> | { role?: string; designation?: string } | null
): boolean => {
  if (!acc) return false;
  const roleText = `${acc.role || ''} ${(acc as any).designation || ''}`.toLowerCase();
  const trimmed = roleText.trim();
  return (
    roleText.includes('সাব-অ্যাডমিন') ||
    roleText.includes('সাব-এডমিন') ||
    roleText.includes('সাব অ্যাডমিন') ||
    roleText.includes('সাব এডমিন') ||
    roleText.includes('সাবঅ্যাডমিন') ||
    roleText.includes('সাবএডমিন') ||
    roleText.includes('sub-admin') ||
    roleText.includes('sub admin') ||
    roleText.includes('subadmin') ||
    roleText.includes('sub_admin') ||
    trimmed === 'অ্যাডমিন' ||
    trimmed === 'এডমিন' ||
    trimmed === 'admin'
  );
};

export const isSubAdminOrAdminAccountMatch = (
  acc?: { id?: string; phone?: string; role?: string; designation?: string } | null,
  refsOverride?: NonStaffUserRef[]
): boolean => {
  if (!acc) return false;
  if (isSubAdminOrAdminRoleText(acc)) return true;
  const refs = refsOverride ?? getNonStaffUserRefs();
  if (!refs || refs.length === 0) return false;
  const accId = String(acc.id || '').trim();
  const accPhoneNorm = normalizePhoneNumber(acc.phone);
  return refs.some((ref) => {
    if (accId && ref.id && accId === ref.id) return true;
    if (accPhoneNorm.length >= 6 && ref.phoneNorm.length >= 6 && accPhoneNorm === ref.phoneNorm) {
      return true;
    }
    return false;
  });
};

export const isNonStaffRoleAccount = (
  acc?: Pick<StaffAccount, 'role'> | { role?: string; designation?: string } | null
): boolean => {
  if (!acc) return false;
  if (isDualOwnerStaffAccount(acc)) return false;
  const roleText = `${acc.role || ''} ${(acc as any).designation || ''}`.toLowerCase();
  const trimmed = roleText.trim();
  return (
    roleText.includes('মালিক') ||
    roleText.includes('অংশীদার') ||
    roleText.includes('owner') ||
    roleText.includes('partner') ||
    roleText.includes('সদস্য') ||
    roleText.includes('গ্রাহক') ||
    roleText.includes('customer') ||
    roleText.includes('member') ||
    roleText.includes('স্টাফ নয়') ||
    isSubAdminOrAdminRoleText(acc) ||
    trimmed === 'অন্যান্য' ||
    trimmed === 'other'
  );
};

export const isActualStaffAccount = (acc?: StaffAccount | null): boolean => {
  if (!acc || acc.isActive === false) return false;
  if (isNonStaffRoleAccount(acc)) return false;
  if (isSubAdminOrAdminAccountMatch(acc)) return false;
  return true;
};

export const normalizePersonName = (raw?: string | null, stripParens = true): string => {
  if (!raw) return '';
  let text = String(raw).normalize('NFC').trim().toLowerCase();
  if (stripParens) {
    text = text.replace(/\([^)]*\)/g, ' ');
  }
  text = text
    .replace(/^(মোঃ|মো:|মো\.|মোহাম্মদ|মুহাম্মদ|md\.|md|mohammad|mohammed|muhammad)\s*/gi, 'মো ')
    .replace(/[.:ঃ,\-_/|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
};

export const doesOwnerMatchAccount = (
  owner: Pick<QuickHisabOwner, 'name' | 'phone'>,
  acc: Pick<StaffAccount, 'name' | 'phone'>
): boolean => {
  if (!owner || !acc) return false;
  const ownerPhone = normalizePhoneNumber(toEnglishNumber(owner.phone || ''));
  const accPhone = normalizePhoneNumber(toEnglishNumber(acc.phone || ''));
  if (ownerPhone.length >= 6 && accPhone.length >= 6 && ownerPhone === accPhone) {
    return true;
  }

  const ownerNameBase = normalizePersonName(owner.name, true);
  const accNameBase = normalizePersonName(acc.name, true);
  if (ownerNameBase.length >= 2 && accNameBase.length >= 2 && ownerNameBase === accNameBase) {
    return true;
  }

  const ownerNameFull = normalizePersonName(owner.name, false);
  const accNameFull = normalizePersonName(acc.name, false);
  if (ownerNameFull.length >= 2 && accNameFull.length >= 2 && ownerNameFull === accNameFull) {
    return true;
  }

  return false;
};

export function getStaffTxMonthKey(tx?: Pick<StaffTransaction, 'date' | 'created'> | null): string {
  if (!tx) return '';
  const dateRaw = toEnglishNumber(String(tx.date || '').trim());
  if (dateRaw) {
    const parsed = getTransactionMonth(dateRaw);
    if (/^\d{4}-\d{2}$/.test(parsed)) return parsed;
  }
  if (typeof tx.created === 'number' && Number.isFinite(tx.created) && tx.created > 0) {
    return getLocalYearMonth(new Date(tx.created));
  }
  return '';
}

const isSalaryDeductionTx = (tx: StaffTransaction): boolean => {
  const idStr = String(tx.id || '');
  const noteStr = `${tx.note || ''} ${tx.reference || ''}`;
  return (
    tx.type === 'collection' &&
    (idStr.startsWith('stx-sal-') ||
      noteStr.includes('বেতন থেকে কোম্পানি পাওনা কর্তন') ||
      noteStr.includes('বেতন থেকে কর্তন') ||
      noteStr.includes('বেতন সমন্বয়'))
  );
};

const isDividendDeductionTx = (tx: StaffTransaction): boolean => {
  const idStr = String(tx.id || '');
  const noteStr = `${tx.note || ''} ${tx.reference || ''}`;
  return (
    tx.type === 'collection' &&
    (idStr.startsWith('stx-div-') ||
      noteStr.includes('লভ্যাংশ থেকে কর্তন') ||
      noteStr.includes('লভ্যাংশ সমন্বয়'))
  );
};

const findSalaryRecordForStaffMonth = (
  staffAcc: StaffAccount,
  monthKey: string,
  salaries: Array<Partial<SalaryPayment> & Record<string, any>>
): (Partial<SalaryPayment> & Record<string, any>) | undefined => {
  if (!Array.isArray(salaries) || salaries.length === 0) return undefined;
  const staffPhone = normalizePhoneNumber(toEnglishNumber(staffAcc.phone || ''));
  const staffNameNorm = normalizePersonName(staffAcc.name, true);
  return salaries.find((s) => {
    if (!s || String(s.month || '').slice(0, 7) !== monthKey) return false;
    if (String(s.staffId || '') === String(staffAcc.id)) return true;
    const sPhone = normalizePhoneNumber(toEnglishNumber((s as any).phone || (s as any).staffPhone || ''));
    if (staffPhone.length >= 6 && sPhone.length >= 6 && staffPhone === sPhone) return true;
    const sNameNorm = normalizePersonName(s.staffName, true);
    if (staffNameNorm.length >= 2 && sNameNorm.length >= 2 && staffNameNorm === sNameNorm) return true;
    return false;
  });
};

const computeStaffAttendanceDeductionForMonth = (
  staffAcc: StaffAccount,
  baseSalary: number,
  monthKey: string,
  attendanceRecords: StaffAttendanceRecord[]
): number => {
  if (baseSalary <= 0 || !Array.isArray(attendanceRecords) || attendanceRecords.length === 0) return 0;
  const [yrStr, moStr] = monthKey.split('-');
  const yr = Number(yrStr);
  const mo = Number(moStr);
  const daysInMonth = yr && mo ? new Date(yr, mo, 0).getDate() : 30;
  if (daysInMonth <= 0) return 0;

  const candidateIds = new Set<string>([String(staffAcc.id)]);
  try {
    const rawLinks = safeStorage.getItem('protyasha_staff_links');
    if (rawLinks) {
      const parsed = JSON.parse(rawLinks);
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([uid, sid]) => {
          if (String(sid) === String(staffAcc.id)) candidateIds.add(String(uid));
        });
      }
    }
  } catch {}

  const staffNameNorm = normalizePersonName(staffAcc.name, true);
  const byDate = new Map<string, StaffAttendanceRecord>();
  attendanceRecords.forEach((r) => {
    if (!r) return;
    const recDate = toEnglishNumber(String(r.date || '')).trim().slice(0, 10);
    const recMonth = toEnglishNumber(String(r.month || recDate || '')).trim().slice(0, 7);
    if (recMonth !== monthKey) return;
    const matchesId = candidateIds.has(String(r.staffId || ''));
    const matchesName =
      staffNameNorm.length >= 2 && normalizePersonName(r.staffName, true) === staffNameNorm;
    if (!matchesId && !matchesName) return;
    const key = recDate || String(r.id);
    const prev = byDate.get(key);
    if (!prev || String(r.staffId || '') === String(staffAcc.id)) {
      byDate.set(key, r);
    }
  });

  let deductibleDays = 0;
  byDate.forEach((r) => {
    if (r.status === 'absent') deductibleDays += 1;
    else if (r.status === 'half_day') deductibleDays += 0.5;
    else if (r.status === 'leave' && r.leaveType === 'unpaid') deductibleDays += 1;
  });

  if (deductibleDays <= 0) return 0;
  const dailyRate = baseSalary / daysInMonth;
  return Math.round(dailyRate * deductibleDays);
};

export interface ComputeOwnersLedgerOptions {
  selectedMonth?: string;
  ayByaySalaries?: Array<Partial<SalaryPayment> & Record<string, any>>;
  attendanceRecords?: StaffAttendanceRecord[];
}

export interface OwnerDividendBreakdown {
  owner: QuickHisabOwner;
  selectedMonth: string;
  shareUnits: number;
  sharePercentage: number;
  isHalf: boolean;
  grossShare: number;
  signedShareAmount: number;
  proportionalLossShare: number;
  matchedAccounts: StaffAccount[];
  matchedStaffAccounts: StaffAccount[];
  isAlsoStaff: boolean;
  staffRoles: string[];
  monthlyStaffSalaryGross: number;
  monthlySalaryPayableBeforeDeduction: number;
  salaryDeductionStatus: 'settled' | 'planned' | 'none';
  salaryAlreadyPaidInPayroll: boolean;
  deductedFromSalary: number;
  settledFromSalary: number;
  plannedFromSalary: number;
  remainingSalaryPayable: number;
  dueAfterSalaryDeduction: number;
  totalDue: number;
  totalCollected: number;
  accountRemainingDue: number;
  applicableCompanyDue: number;
  settledFromDividend: number;
  plannedFromDividend: number;
  deductedAmount: number;
  netPayable: number;
  unpaidDueAfterDividend: number;
  remainingUnsettledDueNow: number;
  transactions: StaffTransaction[];
}

export interface OwnersDividendLedgerResult {
  selectedMonth: string;
  totalShareUnits: number;
  netProfit: number;
  cashReserveRequested: number;
  effectiveCashReserve: number;
  distributableProfit: number;
  isLoss: boolean;
  byOwnerId: Record<string, OwnerDividendBreakdown>;
  totalGrossDividend: number;
  totalCompanyDueAllOwners: number;
  totalDeductedFromSalary: number;
  totalDeductedFromDividend: number;
  totalNetPayableAfterDeduction: number;
  ownersWithDueCount: number;
  ownersAlsoStaffCount: number;
}

export function computeOwnersDividendLedger(
  owners: QuickHisabOwner[],
  staffAccounts: StaffAccount[],
  netProfit: number,
  cashReserve = 0,
  options?: ComputeOwnersLedgerOptions
): OwnersDividendLedgerResult {
  const safeOwners = Array.isArray(owners) ? owners : [];
  const totalShareUnits =
    safeOwners.reduce((sum, o) => sum + (Number(o.shareUnits) || 0), 0) || 12.5;

  const targetMonth =
    options?.selectedMonth && /^\d{4}-\d{2}$/.test(options.selectedMonth)
      ? options.selectedMonth
      : getLocalYearMonth();
  const ayByaySalaries = Array.isArray(options?.ayByaySalaries) ? options.ayByaySalaries : [];
  const attendanceRecords = Array.isArray(options?.attendanceRecords) ? options.attendanceRecords : [];

  const isLoss = netProfit < 0;
  const cashReserveRequested = Math.max(0, Number(cashReserve) || 0);
  const effectiveCashReserve =
    netProfit > 0 ? Math.min(netProfit, cashReserveRequested) : 0;
  const distributableProfit =
    netProfit > 0 ? Math.max(0, netProfit - effectiveCashReserve) : 0;

  // Pool all active accounts that represent either an Owner role or a real Staff role
  // so dual Owner+Staff people (single combined role OR two separate entries) are matched completely.
  const eligibleAccounts = (staffAccounts || []).filter(
    (acc) => acc && acc.isActive !== false && (isOwnerRoleAccount(acc) || isActualStaffAccount(acc))
  );

  // Per-account current-month due pools (prevents double-counting across cards)
  const accountMonthDueMeta = new Map<
    string,
    {
      monthTxs: StaffTransaction[];
      monthTotalDue: number;
      monthTotalCollected: number;
      otherCollected: number;
      settledSalaryRemainingPool: number;
      settledDividendRemainingPool: number;
      applicableDueRemainingPool: number;
      unsettledDueRemainingPool: number;
    }
  >();

  eligibleAccounts.forEach((acc) => {
    const monthTxs = (acc.transactions || []).filter((tx) => getStaffTxMonthKey(tx) === targetMonth);
    const monthTotalDue = monthTxs
      .filter((t) => t.type === 'due')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const monthTotalCollected = monthTxs
      .filter((t) => t.type === 'collection')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const settledSal = monthTxs
      .filter(isSalaryDeductionTx)
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const settledDiv = monthTxs
      .filter(isDividendDeductionTx)
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const otherCollected = Math.max(0, monthTotalCollected - settledSal - settledDiv);
    const applicableDue = Math.max(0, monthTotalDue - otherCollected);
    const unsettledDue = Math.max(0, applicableDue - settledSal - settledDiv);

    accountMonthDueMeta.set(String(acc.id), {
      monthTxs,
      monthTotalDue,
      monthTotalCollected,
      otherCollected,
      settledSalaryRemainingPool: settledSal,
      settledDividendRemainingPool: settledDiv,
      applicableDueRemainingPool: applicableDue,
      unsettledDueRemainingPool: unsettledDue
    });
  });

  // Track available monthly salary capacity per staff account ID so duplicate cards never double-use salary
  const staffSalaryCapacityPool = new Map<
    string,
    {
      grossSalary: number;
      payableBeforeDue: number;
      availableForNewDeduction: number;
      isPaidInPayroll: boolean;
    }
  >();

  eligibleAccounts.forEach((acc) => {
    if (!isActualStaffAccount(acc)) return;
    const salRec = findSalaryRecordForStaffMonth(acc, targetMonth, ayByaySalaries);
    const baseFromAcc = Math.max(0, Number(acc.baseSalary) || 0);
    const meta = accountMonthDueMeta.get(String(acc.id));
    const alreadySettledSalary = meta?.settledSalaryRemainingPool || 0;

    if (salRec && salRec.paymentStatus === 'paid') {
      const gross = Math.max(0, (Number(salRec.baseSalary) || baseFromAcc) + (Number(salRec.bonusOrAllowance) || 0));
      const paidDeduct = Math.max(0, Number(salRec.deductionOrAdvance) || 0);
      const effectiveGross = Math.max(gross, alreadySettledSalary);
      const effectivePayableBefore = Math.max(effectiveGross, paidDeduct, alreadySettledSalary);
      staffSalaryCapacityPool.set(String(acc.id), {
        grossSalary: effectiveGross,
        payableBeforeDue: effectivePayableBefore,
        availableForNewDeduction: 0,
        isPaidInPayroll: true
      });
    } else {
      const baseSal = salRec ? (Number(salRec.baseSalary) || baseFromAcc) : baseFromAcc;
      const bonus = salRec ? Math.max(0, Number(salRec.bonusOrAllowance) || 0) : 0;
      const gross = Math.max(0, baseSal + bonus);
      const attDed = computeStaffAttendanceDeductionForMonth(acc, baseSal, targetMonth, attendanceRecords);
      const payableBeforeDue = Math.max(0, gross - attDed);
      const remainingAvail = Math.max(0, payableBeforeDue - alreadySettledSalary);
      staffSalaryCapacityPool.set(String(acc.id), {
        grossSalary: gross,
        payableBeforeDue,
        availableForNewDeduction: remainingAvail,
        isPaidInPayroll: false
      });
    }
  });

  const byOwnerId: Record<string, OwnerDividendBreakdown> = {};
  const countedAccountIds = new Set<string>();

  let totalGrossDividend = 0;
  let totalCompanyDueAllOwners = 0;
  let totalDeductedFromSalary = 0;
  let totalDeductedFromDividend = 0;
  let totalNetPayableAfterDeduction = 0;
  let ownersWithDueCount = 0;
  let ownersAlsoStaffCount = 0;

  safeOwners.forEach((owner) => {
    const shareUnits = Number(owner.shareUnits) || 0;
    const isHalf = Boolean(owner.isHalf || shareUnits === 0.5);
    const sharePercentage = totalShareUnits > 0 ? (shareUnits / totalShareUnits) * 100 : 0;
    const grossShare =
      distributableProfit > 0 ? (distributableProfit * shareUnits) / totalShareUnits : 0;
    const signedShareAmount = isLoss
      ? (netProfit * shareUnits) / totalShareUnits
      : grossShare;
    const proportionalLossShare = isLoss
      ? Math.abs((netProfit * shareUnits) / totalShareUnits)
      : 0;

    const matchedAccounts = eligibleAccounts.filter((acc) => doesOwnerMatchAccount(owner, acc));
    const matchedStaffAccounts = matchedAccounts.filter(
      (acc) => isActualStaffAccount(acc) || isDualOwnerStaffAccount(acc)
    );
    const isAlsoStaff = matchedStaffAccounts.length > 0;
    if (isAlsoStaff) ownersAlsoStaffCount += 1;

    const staffRoles = Array.from(
      new Set(
        matchedStaffAccounts
          .map((a) => String(a.role || '').trim())
          .filter(Boolean)
      )
    );

    // Current-month-only ledger totals
    let totalDue = 0;
    let totalCollected = 0;
    let applicableCompanyDue = 0;
    let poolSettledSalary = 0;
    let poolSettledDividend = 0;
    let poolUnsettledDue = 0;

    matchedAccounts.forEach((acc) => {
      const id = String(acc.id);
      const meta = accountMonthDueMeta.get(id);
      if (!meta) return;
      totalDue += meta.monthTotalDue;
      totalCollected += meta.monthTotalCollected;
      applicableCompanyDue += meta.applicableDueRemainingPool;
      poolSettledSalary += meta.settledSalaryRemainingPool;
      poolSettledDividend += meta.settledDividendRemainingPool;
      poolUnsettledDue += meta.unsettledDueRemainingPool;

      if (!countedAccountIds.has(id)) {
        countedAccountIds.add(id);
        totalCompanyDueAllOwners += meta.applicableDueRemainingPool;
      }
    });

    const accountRemainingDue = Math.max(0, totalDue - totalCollected);

    // Staff salary capacity summary for this dual Owner+Staff person
    let monthlyStaffSalaryGross = 0;
    let monthlySalaryPayableBeforeDeduction = 0;
    let availableSalaryForNewDeduction = 0;
    let salaryAlreadyPaidInPayroll = false;

    matchedStaffAccounts.forEach((acc) => {
      const cap = staffSalaryCapacityPool.get(String(acc.id));
      if (!cap) return;
      monthlyStaffSalaryGross += cap.grossSalary;
      monthlySalaryPayableBeforeDeduction += cap.payableBeforeDue;
      availableSalaryForNewDeduction += cap.availableForNewDeduction;
      if (cap.isPaidInPayroll) salaryAlreadyPaidInPayroll = true;
    });

    // STEP 1: Deduct company due from Staff Salary FIRST (when owner is also staff)
    const settledFromSalary = Math.min(applicableCompanyDue, poolSettledSalary);
    const cappedUnsettledDue = Math.min(Math.max(0, applicableCompanyDue - settledFromSalary), poolUnsettledDue);
    const plannedFromSalary = isAlsoStaff
      ? Math.min(availableSalaryForNewDeduction, cappedUnsettledDue)
      : 0;
    const deductedFromSalary = settledFromSalary + plannedFromSalary;
    const remainingSalaryPayable = Math.max(0, monthlySalaryPayableBeforeDeduction - deductedFromSalary);
    const dueAfterSalaryDeduction = Math.max(0, applicableCompanyDue - deductedFromSalary);

    const salaryDeductionStatus: 'settled' | 'planned' | 'none' =
      plannedFromSalary > 0
        ? 'planned'
        : settledFromSalary > 0
        ? 'settled'
        : 'none';

    // STEP 2: Only if company due still remains after salary, deduct from Owner Dividend
    const settledFromDividend = Math.min(dueAfterSalaryDeduction, poolSettledDividend);
    const remainingDueAfterSalAndSettledDiv = Math.max(0, dueAfterSalaryDeduction - settledFromDividend);
    const remainingGrossAfterSettledDiv = Math.max(0, grossShare - settledFromDividend);
    const plannedFromDividend = Math.min(remainingGrossAfterSettledDiv, remainingDueAfterSalAndSettledDiv);
    const deductedAmount = settledFromDividend + plannedFromDividend;

    const netPayable = Math.max(0, grossShare - deductedAmount);
    const unpaidDueAfterDividend = Math.max(0, dueAfterSalaryDeduction - deductedAmount);
    const remainingUnsettledDueNow = Math.max(0, applicableCompanyDue - settledFromSalary - settledFromDividend);

    // Deplete pools across matched accounts so another card for same person won't reuse them
    let salPlannedToConsume = plannedFromSalary;
    let salSettledToConsume = settledFromSalary;
    let divSettledToConsume = settledFromDividend;
    let totalDueToConsume = deductedFromSalary + deductedAmount;
    let unsettledToConsume = plannedFromSalary + plannedFromDividend;

    matchedStaffAccounts.forEach((acc) => {
      const cap = staffSalaryCapacityPool.get(String(acc.id));
      if (!cap || salPlannedToConsume <= 0) return;
      const take = Math.min(cap.availableForNewDeduction, salPlannedToConsume);
      cap.availableForNewDeduction -= take;
      salPlannedToConsume -= take;
    });

    matchedAccounts.forEach((acc) => {
      const meta = accountMonthDueMeta.get(String(acc.id));
      if (!meta) return;
      if (salSettledToConsume > 0) {
        const take = Math.min(meta.settledSalaryRemainingPool, salSettledToConsume);
        meta.settledSalaryRemainingPool -= take;
        salSettledToConsume -= take;
      }
      if (divSettledToConsume > 0) {
        const take = Math.min(meta.settledDividendRemainingPool, divSettledToConsume);
        meta.settledDividendRemainingPool -= take;
        divSettledToConsume -= take;
      }
      if (totalDueToConsume > 0) {
        const take = Math.min(meta.applicableDueRemainingPool, totalDueToConsume);
        meta.applicableDueRemainingPool -= take;
        totalDueToConsume -= take;
      }
      if (unsettledToConsume > 0) {
        const take = Math.min(meta.unsettledDueRemainingPool, unsettledToConsume);
        meta.unsettledDueRemainingPool -= take;
        unsettledToConsume -= take;
      }
    });

    if (applicableCompanyDue > 0) {
      ownersWithDueCount += 1;
    }

    // Current-month-only ledger transactions, deduplicated & sorted chronologically
    const txMap = new Map<string, StaffTransaction>();
    matchedAccounts.forEach((acc) => {
      const meta = accountMonthDueMeta.get(String(acc.id));
      (meta?.monthTxs || []).forEach((tx) => {
        if (tx && tx.id) txMap.set(String(tx.id), tx);
      });
    });
    const mergedTransactions = Array.from(txMap.values()).sort((a, b) => {
      const tA = a.created || new Date(a.date).getTime() || 0;
      const tB = b.created || new Date(b.date).getTime() || 0;
      return tA - tB;
    });

    totalGrossDividend += grossShare;
    totalDeductedFromSalary += deductedFromSalary;
    totalDeductedFromDividend += deductedAmount;
    totalNetPayableAfterDeduction += netPayable;

    byOwnerId[String(owner.id)] = {
      owner,
      selectedMonth: targetMonth,
      shareUnits,
      sharePercentage,
      isHalf,
      grossShare,
      signedShareAmount,
      proportionalLossShare,
      matchedAccounts,
      matchedStaffAccounts,
      isAlsoStaff,
      staffRoles,
      monthlyStaffSalaryGross,
      monthlySalaryPayableBeforeDeduction,
      salaryDeductionStatus,
      salaryAlreadyPaidInPayroll,
      deductedFromSalary,
      settledFromSalary,
      plannedFromSalary,
      remainingSalaryPayable,
      dueAfterSalaryDeduction,
      totalDue,
      totalCollected,
      accountRemainingDue,
      applicableCompanyDue,
      settledFromDividend,
      plannedFromDividend,
      deductedAmount,
      netPayable,
      unpaidDueAfterDividend,
      remainingUnsettledDueNow,
      transactions: mergedTransactions
    };
  });

  return {
    selectedMonth: targetMonth,
    totalShareUnits,
    netProfit,
    cashReserveRequested,
    effectiveCashReserve,
    distributableProfit,
    isLoss,
    byOwnerId,
    totalGrossDividend,
    totalCompanyDueAllOwners,
    totalDeductedFromSalary,
    totalDeductedFromDividend,
    totalNetPayableAfterDeduction,
    ownersWithDueCount,
    ownersAlsoStaffCount
  };
}

async function syncPendingPayrollDeduction(params: {
  staffAcc: StaffAccount;
  monthKey: string;
  monthLabel: string;
  totalSalaryDeduction: number;
  actorName: string;
}): Promise<void> {
  try {
    const [{ staffDb, safeSetDoc }, { doc, collection, getDocs }] = await Promise.all([
      loadFirebase(),
      loadFirestore()
    ]);

    const existingSals: SalaryPayment[] = [];
    try {
      const snap = await getDocs(collection(staffDb, 'ay_byay_salaries'));
      snap.forEach((dSnap) => {
        const d = dSnap.data() as SalaryPayment;
        if (d) existingSals.push(d);
      });
    } catch {
      try {
        const raw = safeStorage.getItem('isp_cache_salaries');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) existingSals.push(...parsed);
        }
      } catch {}
    }

    const existing = findSalaryRecordForStaffMonth(params.staffAcc, params.monthKey, existingSals) as
      | SalaryPayment
      | undefined;

    if (existing && existing.paymentStatus === 'paid') {
      // Payroll already finalized & paid — do not overwrite paid salary record
      return;
    }

    const baseSal = Number(existing?.baseSalary ?? params.staffAcc.baseSalary ?? 0);
    const bonus = Number(existing?.bonusOrAllowance ?? 0);
    const nextDeduct = Math.max(0, Math.round(params.totalSalaryDeduction));
    const netSalary = Math.max(0, baseSal + bonus - nextDeduct);
    const salId = existing?.id || `sal-${params.staffAcc.id}-${params.monthKey}`;

    const nextRecord: SalaryPayment = {
      id: salId,
      staffId: existing?.staffId || String(params.staffAcc.id),
      staffName: existing?.staffName || params.staffAcc.name,
      staffDesignation: existing?.staffDesignation || params.staffAcc.role || 'স্টাফ',
      month: params.monthKey,
      baseSalary: baseSal,
      bonusOrAllowance: bonus,
      deductionOrAdvance: nextDeduct,
      netSalary,
      paymentStatus: 'pending',
      paymentDate: existing?.paymentDate || '',
      paymentMethod: existing?.paymentMethod || 'নগদ ক্যাশ',
      voucherNumber: existing?.voucherNumber || `QD-${params.monthKey.replace('-', '')}`,
      note: `কুইক হিসাব: ${params.monthLabel} মাসের কোম্পানি পাওনা বেতন থেকে সমন্বয় (৳${nextDeduct})`,
      recordedBy: existing?.recordedBy || params.actorName || 'অ্যাডমিন',
      createdAt: existing?.createdAt || new Date().toISOString()
    };

    await Promise.all([
      safeSetDoc(doc(staffDb, 'ay_byay_salaries', salId), nextRecord).catch((err) => {
        void reportCloudError(err, CloudOperationType.WRITE, `ay_byay_salaries/${salId}`);
      }),
      safeSetDoc(doc(staffDb, 'staff_salaries', salId), nextRecord).catch(() => {})
    ]);

    try {
      const cachedRaw = safeStorage.getItem('isp_cache_salaries');
      const cachedList: SalaryPayment[] = cachedRaw ? JSON.parse(cachedRaw) : [];
      const filtered = Array.isArray(cachedList)
        ? cachedList.filter((s) => s && s.id !== salId && !(String(s.staffId) === String(nextRecord.staffId) && s.month === params.monthKey))
        : [];
      const nextCache = [nextRecord, ...filtered];
      safeStorage.setItem('isp_cache_salaries', JSON.stringify(nextCache));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aybyay-data-changed'));
      }
    } catch {}
  } catch {}
}

export async function recordOwnerDueWaterfallSettlement({
  staffAccounts,
  matchedAccounts,
  matchedStaffAccounts = [],
  salaryAmountToDeduct = 0,
  dividendAmountToDeduct = 0,
  selectedMonth,
  monthLabel,
  ownerName,
  user,
  onSaveStaffAccounts
}: {
  staffAccounts: StaffAccount[];
  matchedAccounts: StaffAccount[];
  matchedStaffAccounts?: StaffAccount[];
  salaryAmountToDeduct?: number;
  dividendAmountToDeduct?: number;
  selectedMonth: string;
  monthLabel: string;
  ownerName: string;
  user: UserSession | null;
  onSaveStaffAccounts?: (updated: StaffAccount[]) => void;
}): Promise<{ updatedList: StaffAccount[]; settledSalary: number; settledDividend: number; settledAmount: number }> {
  let remSalToApply = Math.max(0, Math.round(salaryAmountToDeduct * 100) / 100);
  let remDivToApply = Math.max(0, Math.round(dividendAmountToDeduct * 100) / 100);

  if ((remSalToApply <= 0 && remDivToApply <= 0) || matchedAccounts.length === 0) {
    return { updatedList: staffAccounts, settledSalary: 0, settledDividend: 0, settledAmount: 0 };
  }

  const now = new Date();
  // Use a date inside selectedMonth when settling a non-current month so current-month ledger stays accurate
  const currentYM = getLocalYearMonth(now);
  const txDateStr =
    selectedMonth === currentYM ? now.toISOString().split('T')[0] : `${selectedMonth}-28`;
  const timeFormatted = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

  const matchedIds = new Set(matchedAccounts.map((m) => String(m.id)));
  const matchedStaffIds = new Set(
    (matchedStaffAccounts.length > 0 ? matchedStaffAccounts : matchedAccounts.filter((a) => isActualStaffAccount(a) || isDualOwnerStaffAccount(a)))
      .map((m) => String(m.id))
  );

  // Build ordered target IDs: for dividend, prefer owner-role accounts first then staff/dual accounts
  const divOrderIds = [
    ...matchedAccounts.filter((a) => isOwnerRoleAccount(a)).map((a) => String(a.id)),
    ...matchedAccounts.filter((a) => !isOwnerRoleAccount(a)).map((a) => String(a.id))
  ];
  // For salary, prefer staff-role / dual-role accounts first
  const salOrderIds = [
    ...Array.from(matchedStaffIds),
    ...matchedAccounts.filter((a) => !matchedStaffIds.has(String(a.id))).map((a) => String(a.id))
  ];

  let workingList = [...staffAccounts];
  let settledSalary = 0;
  let settledDividend = 0;
  const touchedAccounts = new Map<string, StaffAccount>();

  const getMonthUnsettledDue = (acc: StaffAccount): number => {
    const monthTxs = (acc.transactions || []).filter((tx) => getStaffTxMonthKey(tx) === selectedMonth);
    const mDue = monthTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const mColl = monthTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    return Math.max(0, mDue - mColl);
  };

  const applyTxToAccount = (accId: string, tx: StaffTransaction) => {
    const idx = workingList.findIndex((a) => String(a.id) === accId);
    if (idx === -1) return;
    const acc = workingList[idx];
    const nextTxs = [...(acc.transactions || []), tx];
    const newTotalDue = nextTxs
      .filter((t) => t.type === 'due')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const newTotalCollected = nextTxs
      .filter((t) => t.type === 'collection')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const updatedAccount: StaffAccount = {
      ...acc,
      totalDue: newTotalDue,
      totalCollected: newTotalCollected,
      remainingDue: newTotalDue - newTotalCollected,
      transactions: nextTxs
    };
    workingList[idx] = updatedAccount;
    touchedAccounts.set(accId, updatedAccount);
  };

  // STEP 1: Apply Salary Deduction First
  for (const accId of salOrderIds) {
    if (remSalToApply <= 0 || !matchedIds.has(accId)) continue;
    const acc = workingList.find((a) => String(a.id) === accId);
    if (!acc) continue;
    const accMonthRem = getMonthUnsettledDue(acc);
    if (accMonthRem <= 0) continue;

    const applyAmt = Math.min(accMonthRem, remSalToApply);
    if (applyAmt <= 0) continue;
    const rounded = Math.round(applyAmt);

    applyTxToAccount(accId, {
      id: `stx-sal-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      staffId: acc.id,
      type: 'collection',
      amount: rounded,
      date: txDateStr,
      time: timeFormatted,
      userName: acc.userCode || '',
      customerName: ownerName,
      customerAddress: acc.address || '',
      reference: `বেতন সমন্বয় (${selectedMonth})`,
      note: `বেতন থেকে কোম্পানি পাওনা কর্তন (${monthLabel})`,
      recordedBy: user?.name || 'অ্যাডমিন',
      created: Date.now()
    });

    remSalToApply -= applyAmt;
    settledSalary += rounded;
  }

  // STEP 2: Apply Remaining Dividend Deduction Second
  for (const accId of divOrderIds) {
    if (remDivToApply <= 0 || !matchedIds.has(accId)) continue;
    const acc = workingList.find((a) => String(a.id) === accId);
    if (!acc) continue;
    const accMonthRem = getMonthUnsettledDue(acc);
    if (accMonthRem <= 0) continue;

    const applyAmt = Math.min(accMonthRem, remDivToApply);
    if (applyAmt <= 0) continue;
    const rounded = Math.round(applyAmt);

    applyTxToAccount(accId, {
      id: `stx-div-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      staffId: acc.id,
      type: 'collection',
      amount: rounded,
      date: txDateStr,
      time: timeFormatted,
      userName: acc.userCode || '',
      customerName: ownerName,
      customerAddress: acc.address || '',
      reference: `লভ্যাংশ সমন্বয় (${selectedMonth})`,
      note: `লভ্যাংশ থেকে কর্তন (${monthLabel})`,
      recordedBy: user?.name || 'অ্যাডমিন',
      created: Date.now() + 1
    });

    remDivToApply -= applyAmt;
    settledDividend += rounded;
  }

  // Persist each updated staff/owner account cleanly
  for (const updatedAccount of touchedAccounts.values()) {
    const result = await upsertSingleStaffToCloud(updatedAccount, workingList);
    workingList = result.updatedList;
  }

  // Sync settled salary deduction into Ay-Byay pending salary queue so payroll sees it automatically
  if (settledSalary > 0) {
    const primaryStaffAcc =
      workingList.find((a) => matchedStaffIds.has(String(a.id))) ||
      Array.from(touchedAccounts.values())[0];
    if (primaryStaffAcc) {
      const totalMonthSalarySettled = (primaryStaffAcc.transactions || [])
        .filter((tx) => getStaffTxMonthKey(tx) === selectedMonth && isSalaryDeductionTx(tx))
        .reduce((s, t) => s + (Number(t.amount) || 0), 0);

      await syncPendingPayrollDeduction({
        staffAcc: primaryStaffAcc,
        monthKey: selectedMonth,
        monthLabel,
        totalSalaryDeduction: totalMonthSalarySettled || settledSalary,
        actorName: user?.name || 'অ্যাডমিন'
      });
    }
  }

  const settledAmount = settledSalary + settledDividend;
  if (settledAmount > 0) {
    broadcastStaffAccounts(workingList);
    onSaveStaffAccounts?.(workingList);
  }

  return { updatedList: workingList, settledSalary, settledDividend, settledAmount };
}

export async function recordOwnerDividendDeduction({
  staffAccounts,
  matchedAccounts,
  amountToDeduct,
  selectedMonth,
  monthLabel,
  ownerName,
  user,
  onSaveStaffAccounts
}: {
  staffAccounts: StaffAccount[];
  matchedAccounts: StaffAccount[];
  amountToDeduct: number;
  selectedMonth: string;
  monthLabel: string;
  ownerName: string;
  user: UserSession | null;
  onSaveStaffAccounts?: (updated: StaffAccount[]) => void;
}): Promise<{ updatedList: StaffAccount[]; settledAmount: number }> {
  const res = await recordOwnerDueWaterfallSettlement({
    staffAccounts,
    matchedAccounts,
    dividendAmountToDeduct: amountToDeduct,
    selectedMonth,
    monthLabel,
    ownerName,
    user,
    onSaveStaffAccounts
  });
  return { updatedList: res.updatedList, settledAmount: res.settledAmount };
}

