import {
  AppPresenceRecord,
  AppUser,
  AuditLog,
  BannerAd,
  IpAccessLog,
  Language,
  NotificationItem,
  PaymentChannel,
  PopupNotice,
  RecycleBinItem,
  ServiceStatusConfig,
  StaffAccount,
  SupportTicket,
  Transaction,
  UserRole,
} from '../types';
import { getLocalDateString, getLocalYearMonth, toBengaliNumber, toEnglishNumber } from './formatters';
import {
  getPrevMonthKey,
  getMonthBengaliName,
  getTransactionMonth,
  isIncomeTransaction,
  parseNumber,
} from '../portals/ayByay/data/categories';
import {
  computeOwnersDividendLedger,
  isActualStaffAccount,
  isOwnerRoleAccount,
  normalizePersonName,
} from './ownerDueSync';
import { normalizeAttendanceRecord } from './staffSync';
import {
  computeUserUsageMetrics,
  formatUsageMinutesText,
  isPresenceLive,
  matchIpLogsForUser,
} from './presenceAndIpLog';
import { pruneNotificationsLast30Days } from './notificationRetention';
import type { BillServiceSummary } from '../portals/ayByay/utils/billSyncHelper';
import type { AiEntryPayload } from '../components/AiAssistantModal';

export interface BillCustomerHint {
  serviceType: string;
  monthBn: string;
  id?: string;
  name?: string;
  mobile?: string;
  address?: string;
  pay: number;
  due: number;
}

export interface SmartAccountingInput {
  message: string;
  lang: Language;
  canWrite: boolean;
  userName: string;
  userRole?: UserRole;
  transactions: Transaction[];
  ayByayTxns: any[];
  autoBillTxns?: any[];
  salaries: any[];
  staffAccounts: StaffAccount[];
  quickHisabOwners: any[];
  quickSummaryDoc: any;
  inventoryItems?: any[];
  inventoryLogs?: any[];
  attendanceRecords?: any[];
  billSummaries?: BillServiceSummary[];
  billCustomers?: BillCustomerHint[];
  supportTickets?: SupportTicket[];
  channels?: PaymentChannel[];
  banners?: BannerAd[];
  popupNotices?: PopupNotice[];
  notifications?: NotificationItem[];
  appUsers?: AppUser[];
  presenceRecords?: AppPresenceRecord[];
  ipLogs?: IpAccessLog[];
  recycleBinItems?: RecycleBinItem[];
  auditLogs?: AuditLog[];
  serviceStatuses?: Record<string, ServiceStatusConfig>;
  currentDistrict?: { nameBn?: string; nameEn?: string; divisionBn?: string; divisionEn?: string } | null;
}

export interface SmartAccountingResult {
  intent: 'answer' | 'create_transaction' | 'clarify';
  replyText: string;
  entry?: AiEntryPayload;
}

function fmtMoney(amount: number, isBn: boolean): string {
  const rounded = Math.round(Number(amount) || 0);
  const abs = Math.abs(rounded).toLocaleString(isBn ? 'bn-BD' : 'en-US');
  const formatted = isBn ? toBengaliNumber(abs) : abs;
  return rounded < 0 ? `-৳${formatted}` : `৳${formatted}`;
}

function fmtCount(n: number, isBn: boolean): string {
  return isBn ? toBengaliNumber(n) : String(n);
}

const isSalaryTx = (t: any): boolean =>
  Boolean(
    (t?.id && String(t.id).startsWith('tx-sal-')) ||
      t?.category === 'বেতন (Salary)' ||
      t?.category === 'কর্মচারীদের বেতন' ||
      (typeof t?.description === 'string' &&
        (t.description.includes('স্টাফ বেতন') || t.description.includes('বেতন')))
  );

function normalizeDateYMD(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const str = toEnglishNumber(raw).trim();
  const ymdDash = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymdDash) {
    return `${ymdDash[1]}-${ymdDash[2].padStart(2, '0')}-${ymdDash[3].padStart(2, '0')}`;
  }
  const ymdSlash = str.match(/^(\d{4})[\/\.](\d{1,2})[\/\.](\d{1,2})/);
  if (ymdSlash) {
    return `${ymdSlash[1]}-${ymdSlash[2].padStart(2, '0')}-${ymdSlash[3].padStart(2, '0')}`;
  }
  const dmy = str.match(/^(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})/);
  if (dmy) {
    const p1 = parseInt(dmy[1], 10);
    const p2 = parseInt(dmy[2], 10);
    const year = dmy[3];
    const day = p2 > 12 ? String(p2).padStart(2, '0') : String(p1).padStart(2, '0');
    const month = p2 > 12 ? String(p1).padStart(2, '0') : String(p2).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  const dt = new Date(str);
  if (!isNaN(dt.getTime())) {
    return getLocalDateString(dt);
  }
  return '';
}

function normalizeMethodLabel(rawMethod?: string): 'নগদ' | 'বিকাশ' | 'নগদ অ্যাপ' | 'ব্যাংক' | string {
  const m = String(rawMethod || '').trim().toLowerCase();
  if (!m) return 'নগদ';
  if (m.includes('নগদ অ্যাপ') || m.includes('নগদ (nagad)') || m.includes('nagad')) return 'নগদ অ্যাপ';
  if (m.includes('বিকাশ') || m.includes('bkash') || m.includes('b-kash')) return 'বিকাশ';
  if (m.includes('ব্যাংক') || m.includes('bank') || m.includes('চেক') || m.includes('cheque')) return 'ব্যাংক';
  if (m.includes('নগদ') || m.includes('ক্যাশ') || m.includes('cash')) return 'নগদ';
  return String(rawMethod).trim();
}

const METHOD_MATCHERS: Array<{ pattern: RegExp; method: 'নগদ' | 'বিকাশ' | 'নগদ অ্যাপ' | 'ব্যাংক' }> = [
  { pattern: /(নগদ\s*অ্যাপ|নগদ\s*এপ|নগদ\s*একাউন্ট|nagad\s*app|nagad)/i, method: 'নগদ অ্যাপ' },
  { pattern: /(বিকাশ|bkash|b-kash)/i, method: 'বিকাশ' },
  { pattern: /(ব্যাংক|bank|dbbl|ডাচ|islami|sonali|brac|চেক)/i, method: 'ব্যাংক' },
  { pattern: /(নগদ|ক্যাশ|হাতে|cash)/i, method: 'নগদ' },
];

function extractWriteMethod(text: string): 'নগদ' | 'বিকাশ' | 'নগদ অ্যাপ' | 'ব্যাংক' {
  for (const item of METHOD_MATCHERS) {
    if (item.pattern.test(text)) return item.method;
  }
  return 'নগদ';
}

const ENTRY_CATEGORY_RULES: Array<{ pattern: RegExp; catBn: string; catEn: string; defaultType: 'income' | 'expense' }> = [
  { pattern: /(চা|কফি|নাস্তা|নাশতা|খাবার|ভাত|বিরিয়ানি|হোটেল|আপ্যায়ন|tea|coffee|snack|lunch|dinner|food)/i, catBn: 'খাবার / আপ্যায়ন', catEn: 'Food & Tea', defaultType: 'expense' },
  { pattern: /(বাজার|সবজি|মাছ|মাংস|মুদি|market|bazar|bazaar|grocery)/i, catBn: 'বাজার / কেনাকাটা', catEn: 'Market & Groceries', defaultType: 'expense' },
  { pattern: /(অফিস\s*ভাড়া|বাসা\s*ভাড়া|দোকান\s*ভাড়া|রুম\s*ভাড়া|ভাড়া|rent)/i, catBn: 'অফিস ভাড়া', catEn: 'Office Rent', defaultType: 'expense' },
  { pattern: /(বেতন|স্যালারি|বোনাস|মজুরি|salary|payroll|bonus)/i, catBn: 'কর্মচারীদের বেতন', catEn: 'Staff Salary', defaultType: 'expense' },
  { pattern: /(তেল|পেট্রোল|অকটেন|ডিজেল|মবিল|রিকশা|সিএনজি|অটো|গাড়ি|বাইক|যাতায়াত|ভ্রমণ|fuel|petrol|transport)/i, catBn: 'যাতায়াত ও পরিবহন খরচ', catEn: 'Transport & Fuel', defaultType: 'expense' },
  { pattern: /(ব্যান্ডউইথ|আপস্ট্রিম|bandwidth|upstream)/i, catBn: 'ব্যান্ডউইথ/আপস্ট্রিম বিল', catEn: 'Bandwidth Bill', defaultType: 'expense' },
  { pattern: /(তার|ফাইবার|অনু|onu|olt|রাউটার|router|সুইচ|switch|স্প্লিটার|প্যাচ|কর্ড|মিস্ত্রি|মেরামত|সার্ভিসিং|fiber|cable)/i, catBn: 'অপটিক্যাল ফাইবার ও কেবল', catEn: 'Network & Technical', defaultType: 'expense' },
  { pattern: /(বিদ্যুৎ|কারেন্ট|ইলেকট্রিক|electricity|current\s*bill)/i, catBn: 'বিদ্যুৎ বিল', catEn: 'Electricity Bill', defaultType: 'expense' },
  { pattern: /(ইন্টারনেট|নেট\s*বিল|ওয়াইফাই|wifi|broadband|ব্রডব্যান্ড)/i, catBn: 'মাসিক ইন্টারনেট বিল', catEn: 'Internet Bill', defaultType: 'income' },
  { pattern: /(ডিস|ডিশ|কেবল\s*টিভি|dish|cable\s*tv)/i, catBn: 'ডিস বিল', catEn: 'Cable TV Bill', defaultType: 'income' },
  { pattern: /(নতুন\s*সংযোগ|সংযোগ\s*ফি|কানেকশন|installation|connection)/i, catBn: 'নতুন সংযোগ ফি', catEn: 'New Connection', defaultType: 'income' },
  { pattern: /(কালেকশন|আদায়|বকেয়া\s*জমা|বাকি\s*জমা|collection|recovery)/i, catBn: 'বকেয়া বিল', catEn: 'Collection', defaultType: 'income' },
];

const QUESTION_OR_REPORT_RE =
  /[?？]|(কত|কয়জন|কয়টি|কি|কী|কোন|কোথায়|কবে|কেমন|কেন|কীভাবে|কিভাবে|দেখাও|বলো|বলুন|বলেন|জানাও|জানান|জানতে|তালিকা|হিসাব|রিপোর্ট|সামারি|সারসংক্ষেপ|স্টেটাস|বাকি|বকেয়া|ব্যালেন্স|পাওনা|লাভ|লভ্যাংশ|ক্ষতি|জমাবো|কমাবো|বাড়াবো|পরামর্শ|স্টক|হাজিরা|উপস্থিত|ছুটি|total|how\s+much|how\s+many|what|when|where|who|which|show|tell|list|summary|balance|due|profit|loss|report|tips|save|advice|status|attendance|stock)/i;

const WRITE_VERB_RE =
  /(লিখে\s*রাখ|লিখ|এন্ট্রি|যোগ\s*কর|খরচ\s*হয়ে|খরচ\s*কর|দিলাম|দিয়েছি|কিনলাম|কিনেছি|পেলাম|পেয়েছি|আদায়\s*হল|আদায়\s*হয়েছে|জমা\s*দিলাম|জমা\s*হয়েছে|রিসিভ|বিক্রি|add\b|spent|paid|received|record\b)/i;

const INCOME_HINT_RE =
  /(আয়|জমা|পেলাম|পেয়েছি|আদায়|কালেকশন|রিসিভ|বিক্রি|ইনকাম|income|received|collection|collect|earned|deposit|cash\s*in)/i;

const EXPENSE_HINT_RE =
  /(খরচ|ব্যয়|দিলাম|দিয়েছি|পরিশোধ|কিনলাম|কিনেছি|নষ্ট|ক্ষতি|spent|paid|expense|bought|cost)/i;

function extractAmountAndPhone(rawText: string): { amount: number | null; phone: string } {
  const ascii = toEnglishNumber(rawText);
  const phoneMatch = ascii.match(/\b01[3-9]\d{8}\b/);
  const phone = phoneMatch ? phoneMatch[0] : '';
  const withoutPhone = phone ? ascii.replace(phone, ' ') : ascii;

  const matches = [...withoutPhone.matchAll(/(?:৳|tk|taka|টাকা)?\s*(\d[\d,]*(?:\.\d{1,2})?)/gi)];
  const candidates = matches
    .map((m) => Number(String(m[1]).replace(/,/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0 && n < 100_000_000);

  if (candidates.length === 0) return { amount: null, phone };
  return { amount: candidates[0], phone };
}

function cleanEntrySubject(rawText: string, amount: number): string {
  let cleaned = toEnglishNumber(rawText);
  cleaned = cleaned.replace(/\b01[3-9]\d{8}\b/g, ' ');
  cleaned = cleaned.replace(new RegExp(String(amount).replace('.', '\\.'), 'g'), ' ');
  cleaned = cleaned.replace(
    /(টাকা|taka|tk|৳|নগদ\s*অ্যাপ|নগদ|বিকাশ|ব্যাংক|bkash|nagad|bank|cash|আয়-ব্যয়\s*পোর্টালে|আয়\s*ব্যয়\s*পোর্টালে|লিখে\s*রাখো|লিখে\s*রাখ|লিখো|লিখ|এন্ট্রি\s*করো|যোগ\s*করো|আজকে|আজ|দিলাম|দিয়েছি|পেলাম|পেয়েছি|হয়েছে|হলো|হল|থেকে|কাছ\s*থেকে|দিয়ে|এতে|তে|খরচ|ব্যয়|আয়|জমা)/gi,
    ' '
  );
  return cleaned.replace(/\s+/g, ' ').trim();
}

function detectEntryCategory(text: string, isBn: boolean): { category: string; defaultType: 'income' | 'expense' } {
  for (const rule of ENTRY_CATEGORY_RULES) {
    if (rule.pattern.test(text)) {
      return {
        category: isBn ? rule.catBn : rule.catEn,
        defaultType: rule.defaultType,
      };
    }
  }
  return { category: isBn ? 'সাধারণ হিসাব' : 'General Account', defaultType: 'expense' };
}

interface TimeScope {
  kind: 'today' | 'yesterday' | 'specific_date' | 'month' | 'all_time';
  dateYMD?: string;
  monthYM: string;
  labelBn: string;
  labelEn: string;
  explicitlyMentioned: boolean;
}

function resolveTimeScope(text: string): TimeScope {
  const now = new Date();
  const currentYM = getLocalYearMonth(now);
  const todayYMD = getLocalDateString(now);
  const ascii = toEnglishNumber(text);
  const lower = ascii.toLowerCase();

  // Explicit DD/MM/YYYY or YYYY-MM-DD in query
  const explicitYMD = lower.match(/\b(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})\b/);
  if (explicitYMD) {
    const ymd = `${explicitYMD[1]}-${explicitYMD[2].padStart(2, '0')}-${explicitYMD[3].padStart(2, '0')}`;
    return {
      kind: 'specific_date',
      dateYMD: ymd,
      monthYM: ymd.substring(0, 7),
      labelBn: `${toBengaliNumber(ymd)} তারিখে`,
      labelEn: `on ${ymd}`,
      explicitlyMentioned: true,
    };
  }
  const explicitDMY = lower.match(/\b(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})\b/);
  if (explicitDMY) {
    const ymd = `${explicitDMY[3]}-${explicitDMY[2].padStart(2, '0')}-${explicitDMY[1].padStart(2, '0')}`;
    return {
      kind: 'specific_date',
      dateYMD: ymd,
      monthYM: ymd.substring(0, 7),
      labelBn: `${toBengaliNumber(ymd)} তারিখে`,
      labelEn: `on ${ymd}`,
      explicitlyMentioned: true,
    };
  }

  if (/(গতকাল|গত\s*কাল|yesterday)/i.test(lower)) {
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    const yestYMD = getLocalDateString(yest);
    return {
      kind: 'yesterday',
      dateYMD: yestYMD,
      monthYM: getLocalYearMonth(yest),
      labelBn: `গতকাল (${toBengaliNumber(yestYMD)})`,
      labelEn: `yesterday (${yestYMD})`,
      explicitlyMentioned: true,
    };
  }

  if (/(আজ|আজকে|today)/i.test(lower)) {
    return {
      kind: 'today',
      dateYMD: todayYMD,
      monthYM: currentYM,
      labelBn: `আজ (${toBengaliNumber(todayYMD)})`,
      labelEn: `today (${todayYMD})`,
      explicitlyMentioned: true,
    };
  }

  if (/(গত\s*মাস|গতমাস|আগের\s*মাস|পূর্ববর্তী\s*মাস|previous\s*month|last\s*month)/i.test(lower)) {
    const prevYM = getPrevMonthKey(currentYM);
    return {
      kind: 'month',
      monthYM: prevYM,
      labelBn: `গত মাসে (${getMonthBengaliName(prevYM)})`,
      labelEn: `last month (${prevYM})`,
      explicitlyMentioned: true,
    };
  }

  const monthNames: Array<{ re: RegExp; monthIdx: number; en: string }> = [
    { re: /(জানুয়ারি|জানুয়ারি|january|\bjan\b)/i, monthIdx: 0, en: 'January' },
    { re: /(ফেব্রুয়ারি|ফেব্রুয়ারি|february|\bfeb\b)/i, monthIdx: 1, en: 'February' },
    { re: /(মার্চ|march|\bmar\b)/i, monthIdx: 2, en: 'March' },
    { re: /(এপ্রিল|april|\bapr\b)/i, monthIdx: 3, en: 'April' },
    { re: /(মে\s*মাস|মে\b|\bmay\b)/i, monthIdx: 4, en: 'May' },
    { re: /(জুন|june|\bjun\b)/i, monthIdx: 5, en: 'June' },
    { re: /(জুলাই|july|\bjul\b)/i, monthIdx: 6, en: 'July' },
    { re: /(আগস্ট|আগষ্ট|august|\baug\b)/i, monthIdx: 7, en: 'August' },
    { re: /(সেপ্টেম্বর|september|\bsep\b)/i, monthIdx: 8, en: 'September' },
    { re: /(অক্টোবর|october|\boct\b)/i, monthIdx: 9, en: 'October' },
    { re: /(নভেম্বর|november|\bnov\b)/i, monthIdx: 10, en: 'November' },
    { re: /(ডিসেম্বর|december|\bdec\b)/i, monthIdx: 11, en: 'December' },
  ];

  for (const m of monthNames) {
    if (m.re.test(lower)) {
      const explicitYearMatch = lower.match(/\b(20\d{2})\b/);
      const year = explicitYearMatch
        ? parseInt(explicitYearMatch[1], 10)
        : m.monthIdx > now.getMonth()
          ? now.getFullYear() - 1
          : now.getFullYear();
      const ym = `${year}-${String(m.monthIdx + 1).padStart(2, '0')}`;
      return {
        kind: 'month',
        monthYM: ym,
        labelBn: `${getMonthBengaliName(ym)} মাসে`,
        labelEn: `in ${m.en} ${year}`,
        explicitlyMentioned: true,
      };
    }
  }

  if (/(সর্বমোট|সবমিলিয়ে|সব\s*সময়|মোট\s*সব|all\s*time|overall)/i.test(lower)) {
    return {
      kind: 'all_time',
      monthYM: currentYM,
      labelBn: 'সর্বমোট (সব সময়)',
      labelEn: 'all-time',
      explicitlyMentioned: true,
    };
  }

  const explicitCurrent = /(এ\s*মাস|এই\s*মাস|চলতি\s*মাস|বর্তমান\s*মাস|this\s*month|current\s*month)/i.test(lower);
  return {
    kind: 'month',
    monthYM: currentYM,
    labelBn: explicitCurrent ? `এ মাসে (${getMonthBengaliName(currentYM)})` : `চলতি মাসে (${getMonthBengaliName(currentYM)})`,
    labelEn: explicitCurrent ? `this month (${currentYM})` : `this month (${currentYM})`,
    explicitlyMentioned: explicitCurrent,
  };
}

interface AyByayStats {
  income: number;
  expense: number;
  staffSalary: number;
  otherExpense: number;
  netProfit: number;
  incomeCount: number;
  expenseCount: number;
  mergedTxns: any[];
}

function mergeAyByayTransactions(ayByayTxns: any[], autoBillTxns: any[] = []): any[] {
  const mergedMap = new Map<string, any>();
  (ayByayTxns || []).forEach((item) => {
    if (item && (item.id || item.trxId) && !item.isDeleted && (!item.source || item.source === 'ay-byay')) {
      const id = String(item.id || item.trxId);
      mergedMap.set(id, { ...item, id });
    }
  });

  (autoBillTxns || []).forEach((autoTx) => {
    if (!autoTx || !autoTx.id) return;
    const existing = mergedMap.get(String(autoTx.id));
    if (!existing || Math.round(parseNumber(existing.amount)) !== Math.round(parseNumber(autoTx.amount))) {
      mergedMap.set(String(autoTx.id), {
        ...autoTx,
        date: existing?.date || autoTx.date,
      });
    }
  });

  return Array.from(mergedMap.values());
}

/**
 * Exact parity with BalanceCard.tsx & QuickHisabModal.tsx calculateMonthStats()
 */
function computeAyByayMonthStats(
  monthYM: string,
  mergedAyTxns: any[],
  salaries: any[],
  quickSummaryDoc: any
): AyByayStats {
  let inc = 0;
  let nonSalExp = 0;
  let salExpInTx = 0;
  let incCount = 0;
  let expCount = 0;
  let hasTxn = false;
  const monthTxns: any[] = [];

  mergedAyTxns.forEach((t) => {
    const d = t.date || t.createdAt;
    if (!d || typeof d !== 'string') return;
    if (getTransactionMonth(d) !== monthYM) return;
    hasTxn = true;
    monthTxns.push(t);
    const amt = parseNumber(t.amount);
    if (isIncomeTransaction(t)) {
      inc += amt;
      incCount++;
    } else {
      if (isSalaryTx(t)) {
        salExpInTx += amt;
      } else {
        nonSalExp += amt;
      }
      expCount++;
    }
  });

  const salFromList = (Array.isArray(salaries) ? salaries : [])
    .filter((s) => s && s.month === monthYM && s.paymentStatus === 'paid')
    .reduce((acc, s) => acc + parseNumber(s.netSalary), 0);

  const effectiveSalary = Math.max(salExpInTx, salFromList);
  const totalExp = nonSalExp + effectiveSalary;

  if (!hasTxn && salFromList <= 0 && quickSummaryDoc?.monthlyRecords?.[monthYM]) {
    const rec = quickSummaryDoc.monthlyRecords[monthYM];
    return {
      income: parseNumber(rec.totalIncome),
      expense: parseNumber(rec.totalExpense),
      staffSalary: parseNumber(rec.staffSalary),
      otherExpense: parseNumber(rec.otherExpense),
      netProfit: parseNumber(rec.netProfit),
      incomeCount: Number(rec.incomeCount) || 0,
      expenseCount: Number(rec.expenseCount) || 0,
      mergedTxns: monthTxns,
    };
  }

  return {
    income: inc,
    expense: totalExp,
    staffSalary: effectiveSalary,
    otherExpense: nonSalExp,
    netProfit: inc - totalExp,
    incomeCount: incCount,
    expenseCount: expCount,
    mergedTxns: monthTxns,
  };
}

function normalizeMainTxns(transactions: Transaction[]) {
  return (transactions || [])
    .filter((t) => t && !t.isDeleted)
    .map((t) => {
      const ymd = normalizeDateYMD(t.date) || (t.created ? getLocalDateString(new Date(t.created)) : '');
      const ym = ymd ? ymd.substring(0, 7) : getTransactionMonth(t.date);
      const method = normalizeMethodLabel(t.method);
      const amount = parseNumber(t.amount);
      return {
        id: t.id,
        portal: 'main' as const,
        type: t.type === 'income' ? ('income' as const) : ('expense' as const),
        amount,
        dateYMD: ymd,
        monthYM: ym,
        method,
        rawMethod: t.method || 'নগদ',
        category: String(t.category || '').trim(),
        title: String(t.person || t.category || (t.type === 'income' ? 'আয়' : 'খরচ')).trim(),
        note: String(t.note || '').trim(),
        phone: String(t.phone || '').trim(),
        created: Number(t.created) || 0,
        searchBlob: `${t.category || ''} ${t.person || ''} ${t.note || ''} ${t.method || ''} ${t.bankName || ''} ${t.phone || ''}`.toLowerCase(),
      };
    });
}

function normalizeAyTxnsForSearch(mergedAyTxns: any[]) {
  return (mergedAyTxns || []).map((t) => {
    const rawDate = t.date || t.createdAt || '';
    const ymd = normalizeDateYMD(rawDate);
    const ym = ymd ? ymd.substring(0, 7) : getTransactionMonth(rawDate);
    const method = normalizeMethodLabel(t.paymentMethod || t.method);
    const amount = parseNumber(t.amount);
    const isInc = isIncomeTransaction(t);
    return {
      id: String(t.id || ''),
      portal: 'ay-byay' as const,
      type: isInc ? ('income' as const) : ('expense' as const),
      amount,
      dateYMD: ymd,
      monthYM: ym,
      method,
      rawMethod: t.paymentMethod || t.method || 'নগদ',
      category: String(t.category || '').trim(),
      title: String(t.description || t.category || t.person || (isInc ? 'আয়' : 'খরচ')).trim(),
      note: String(t.note || '').trim(),
      isSalary: !isInc && isSalaryTx(t),
      created: t.createdAt ? new Date(t.createdAt).getTime() || 0 : 0,
      searchBlob: `${t.category || ''} ${t.description || ''} ${t.person || ''} ${t.note || ''} ${t.paymentMethod || t.method || ''}`.toLowerCase(),
    };
  });
}

function filterByScope<T extends { dateYMD: string; monthYM: string }>(list: T[], scope: TimeScope): T[] {
  if (scope.kind === 'all_time') return list;
  if (scope.kind === 'today' || scope.kind === 'yesterday' || scope.kind === 'specific_date') {
    return list.filter((item) => item.dateYMD === scope.dateYMD);
  }
  return list.filter((item) => item.monthYM === scope.monthYM);
}

function stripBengaliSuffix(word: string): string {
  return word
    .replace(/(গুলো|গুলোর|গুলোতে|দেরকে|দের|েরকে|টার|টির|খানার|থেকে|কাছে|দিয়ে|করতে|করেছে|হয়েছে|হলো|হবে|এর|কে|তে|য়ে|রা|টা|টি|র|ে)$/g, '')
    .trim();
}

function findMatchingStaffOrOwner(
  query: string,
  staffAccounts: StaffAccount[],
  quickHisabOwners: any[]
): { staffMatches: StaffAccount[]; ownerMatches: any[] } {
  const normalizedQuery = toEnglishNumber(query).toLowerCase().trim();
  const queryTokens = normalizedQuery
    .split(/[\s,?!।]+/)
    .map((w) => stripBengaliSuffix(w))
    .filter((w) => w.length >= 2);

  const matchName = (fullName?: string, phone?: string, code?: string): boolean => {
    const cleanPhone = toEnglishNumber(phone || '').replace(/\D/g, '');
    if (cleanPhone.length >= 6 && normalizedQuery.replace(/\D/g, '').includes(cleanPhone.slice(-8))) {
      return true;
    }
    if (code && code.trim().length >= 2 && normalizedQuery.includes(code.trim().toLowerCase())) {
      return true;
    }
    const cleanName = String(fullName || '')
      .replace(/\(.*?\)/g, ' ')
      .replace(/^(মোঃ|মো:|মো\.|md\.|md)\s*/gi, '')
      .toLowerCase()
      .trim();
    if (!cleanName || cleanName.length < 2) return false;
    if (normalizedQuery.includes(cleanName)) return true;

    const nameWords = cleanName
      .split(/[\s.\-_]+/)
      .map((w) => stripBengaliSuffix(w))
      .filter((w) => w.length >= 3 && !['মিয়া', 'মিয়া', 'খান', 'আলী', 'শেখ', 'উদ্দিন', 'ইসলাম', 'হোসেন', 'আহমেদ', 'mia', 'ali'].includes(w));

    return nameWords.some((nw) => queryTokens.some((qt) => qt === nw || (qt.length >= 4 && nw.includes(qt))));
  };

  const staffMatches = (staffAccounts || []).filter((st) => matchName(st.name, st.phone, st.userCode));
  const ownerMatches = (quickHisabOwners || []).filter((o) => matchName(o.name, o.phone));

  return { staffMatches, ownerMatches };
}

function extractSearchKeywords(rawText: string): string[] {
  const stopWords = new Set([
    'কত', 'কয়', 'কয়টি', 'কয়টা', 'কি', 'কী', 'কোন', 'কেমন', 'কোথায়', 'কবে', 'কেন', 'কে', 'কার',
    'আজ', 'আজকে', 'গতকাল', 'গত', 'মাস', 'মাসে', 'এ', 'এই', 'চলতি', 'বর্তমান', 'আগের', 'সর্বমোট', 'মোট', 'সব',
    'টাকা', 'হয়েছে', 'হলো', 'হল', 'হয়', 'আছে', 'ছিল', 'থাকলে', 'দেখাও', 'বলো', 'বলুন', 'জানাও', 'হিসাব', 'রিপোর্ট',
    'আয়', 'ব্যয়', 'খরচ', 'ইনকাম', 'এক্সপেন্স', 'পোর্টাল', 'পোর্টালে', 'মূল', 'মেইন', 'খাতা', 'খাতায়', 'খাতে',
    'how', 'much', 'many', 'what', 'when', 'where', 'show', 'tell', 'total', 'today', 'yesterday', 'this', 'last',
    'month', 'income', 'expense', 'spent', 'earned', 'report', 'summary', 'taka', 'tk', 'all', 'the', 'is', 'in', 'on', 'for', 'of',
  ]);

  const cleaned = toEnglishNumber(rawText)
    .toLowerCase()
    .replace(/[?？!।,.:;'"()]/g, ' ');

  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const tok of rawTokens) {
    const stripped = stripBengaliSuffix(tok);
    if (stripped.length >= 2 && !stopWords.has(tok) && !stopWords.has(stripped) && !/^\d+$/.test(stripped)) {
      out.push(stripped);
    }
  }
  return Array.from(new Set(out));
}

export function runSmartAccountingAssistant(input: SmartAccountingInput): SmartAccountingResult {
  const {
    message,
    lang,
    canWrite,
    userRole = 'user',
    transactions,
    ayByayTxns,
    autoBillTxns = [],
    salaries,
    staffAccounts,
    quickHisabOwners,
    quickSummaryDoc,
    inventoryItems = [],
    inventoryLogs = [],
    attendanceRecords = [],
    billSummaries = [],
    billCustomers = [],
    supportTickets = [],
    channels = [],
    banners = [],
    popupNotices = [],
    notifications = [],
    appUsers = [],
    presenceRecords = [],
    ipLogs = [],
    recycleBinItems = [],
    auditLogs = [],
    serviceStatuses = {},
    currentDistrict = null,
  } = input;

  const isAdmin = userRole === 'admin';

  const isBn = lang === 'bn';
  const trimmed = message.trim();
  const ascii = toEnglishNumber(trimmed);
  const lower = ascii.toLowerCase();

  const { amount } = extractAmountAndPhone(trimmed);
  const isQuestion = QUESTION_OR_REPORT_RE.test(lower);
  const hasWriteVerb = WRITE_VERB_RE.test(lower);

  // =========================================================================
  // 1. NEW TRANSACTION ENTRY ("চা ২০", "ইন্টারনেট বিল আদায় ৫০০ বিকাশে")
  // =========================================================================
  if (!isQuestion && (amount !== null || hasWriteVerb)) {
    if (!canWrite) {
      return {
        intent: 'answer',
        replyText: isBn
          ? 'নতুন লেনদেন এন্ট্রি করার জন্য আপনার অ্যাকাউন্টে অ্যাডমিন বা লেনদেন যুক্ত করার অনুমতি প্রয়োজন। তবে আপনি হিসাবের যেকোনো তথ্য জিজ্ঞেস করতে পারবেন।'
          : 'Admin or transaction-entry permission is required to save new entries. You can still ask accounting questions.',
      };
    }

    if (amount === null || amount <= 0) {
      return {
        intent: 'clarify',
        replyText: isBn
          ? 'টাকার পরিমাণ উল্লেখ করুন (যেমন: "চা ২০" বা "ইন্টারনেট বিল আদায় ৫০০ বিকাশে"), তাহলে সাথে সাথে লিখে রাখব।'
          : 'Please include the amount (৳), e.g., "Tea 20" or "Internet bill 500 bKash".',
      };
    }

    const portal: 'main' | 'ay-byay' = /(আয়-ব্যয়\s*পোর্টাল|আয়\s*ব্যয়\s*পোর্টাল|ay-byay|aybyay)/i.test(lower)
      ? 'ay-byay'
      : 'main';
    const method = extractWriteMethod(trimmed);
    const { category, defaultType } = detectEntryCategory(trimmed, isBn);

    let txType: 'income' | 'expense' = defaultType;
    if (EXPENSE_HINT_RE.test(trimmed)) {
      txType = 'expense';
    } else if (INCOME_HINT_RE.test(trimmed)) {
      txType = 'income';
    }

    const subject = cleanEntrySubject(trimmed, amount);
    const person = subject || category;
    const todayYMD = getLocalDateString();

    const entry: AiEntryPayload = {
      portal,
      type: txType,
      amount,
      category,
      method,
      person,
      note: trimmed,
      date: todayYMD,
    };

    const replyText = isBn
      ? `${txType === 'income' ? 'আয়' : 'খরচ'} লিখে রাখলাম: ${person} ${fmtMoney(amount, true)} (${method})`
      : `Recorded ${txType}: ${person} ${fmtMoney(amount, false)} (${method})`;

    return {
      intent: 'create_transaction',
      replyText,
      entry,
    };
  }

  // =========================================================================
  // 2. PREPARE EXACT LIVE DATA MODELS (100% PARITY WITH SCREENS)
  // =========================================================================
  const timeScope = resolveTimeScope(trimmed);
  const currentYM = getLocalYearMonth();
  const todayYMD = getLocalDateString();

  const mergedAyRaw = mergeAyByayTransactions(ayByayTxns, autoBillTxns);
  const ayMonthStats = computeAyByayMonthStats(timeScope.monthYM, mergedAyRaw, salaries, quickSummaryDoc);
  const ayCurrentMonthStats = computeAyByayMonthStats(currentYM, mergedAyRaw, salaries, quickSummaryDoc);

  const mainNormalized = normalizeMainTxns(transactions);
  const ayNormalized = normalizeAyTxnsForSearch(mergedAyRaw);

  const wantsExpenseOnly =
    EXPENSE_HINT_RE.test(lower) && !/(আয়\s*(ও|এবং|-)\s*ব্যয়|আয়\s*(ও|এবং|-)\s*খরচ|আয়-ব্যয়|income\s*(&|and)\s*expense)/i.test(lower) && !INCOME_HINT_RE.test(lower);
  const wantsIncomeOnly =
    INCOME_HINT_RE.test(lower) && !/(আয়\s*(ও|এবং|-)\s*ব্যয়|আয়\s*(ও|এবং|-)\s*খরচ|আয়-ব্যয়|income\s*(&|and)\s*expense)/i.test(lower) && !EXPENSE_HINT_RE.test(lower);

  const mentionsAyPortal = /(আয়-ব্যয়\s*পোর্টাল|আয়\s*ব্যয়\s*পোর্টাল|অফিস\s*পোর্টাল|কোম্পানি\s*হিসাব|ay-byay|aybyay)/i.test(lower);
  const mentionsMainPortal = /(মূল\s*হিসাব|মূল\s*পোর্টাল|মেইন\s*হিসাব|main\s*portal|main\s*ledger)/i.test(lower);

  // =========================================================================
  // 3. SPECIFIC SAVING ADVICE
  // =========================================================================
  if (/(টাকা\s*জমাবো|খরচ\s*কমাবো|লাভ\s*বাড়াবো|সঞ্চয়|পরামর্শ|how\s*to\s*save|saving\s*tips|reduce\s*expense)/i.test(lower)) {
    const scopedAyExp = filterByScope(ayNormalized, timeScope).filter((t) => t.type === 'expense');
    const scopedMainExp = filterByScope(mainNormalized, timeScope).filter((t) => t.type === 'expense');
    const sourceList = scopedAyExp.length > 0 ? scopedAyExp : scopedMainExp;
    const byCat = new Map<string, number>();
    sourceList.forEach((t) => {
      const k = t.category || t.title || (isBn ? 'অন্যান্য' : 'Other');
      byCat.set(k, (byCat.get(k) || 0) + t.amount);
    });
    const sorted = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]);
    const totalExp = sourceList.reduce((s, t) => s + t.amount, 0);

    if (sorted.length === 0) {
      return {
        intent: 'answer',
        replyText: isBn
          ? `${timeScope.labelBn} কোনো বড় খরচ রেকর্ড নেই। প্রতিদিন ছোট খরচ নিয়মিত লিখুন এবং বিল আদায়ের দিনেই একটি অংশ রিজার্ভে আলাদা করে রাখুন।`
          : `No major expenses recorded ${timeScope.labelEn}. Track daily spending consistently and set aside a reserve share on collection days.`,
      };
    }

    const top1 = sorted[0];
    const top2 = sorted[1];
    const save10 = Math.round(totalExp * 0.1);
    return {
      intent: 'answer',
      replyText: isBn
        ? `${timeScope.labelBn} সবচেয়ে বেশি খরচ হয়েছে "${top1[0]}" খাতে (${fmtMoney(top1[1], true)})${top2 ? ` এবং "${top2[0]}" খাতে (${fmtMoney(top2[1], true)})` : ''}। এই খাতগুলোতে ১০% নিয়ন্ত্রণ করলেই প্রায় ${fmtMoney(save10, true)} সাশ্রয় হবে।`
        : `${timeScope.labelEn}, highest spending is in "${top1[0]}" (${fmtMoney(top1[1], false)})${top2 ? ` and "${top2[0]}" (${fmtMoney(top2[1], false)})` : ''}. A 10% cut saves about ${fmtMoney(save10, false)}.`,
    };
  }

  // =========================================================================
  // 4. SPECIFIC PERSON / STAFF / OWNER LOOKUP BY NAME/PHONE/CODE
  // =========================================================================
  const { staffMatches, ownerMatches } = findMatchingStaffOrOwner(trimmed, staffAccounts, quickHisabOwners);
  if (staffMatches.length > 0 || ownerMatches.length > 0) {
    const parts: string[] = [];

    if (ownerMatches.length > 0) {
      const cashReserveEntry = quickSummaryDoc?.monthlyCashReserves?.[timeScope.monthYM];
      const cashReserveAmt = Number(cashReserveEntry?.amount) || 0;
      const ledger = computeOwnersDividendLedger(
        quickHisabOwners,
        staffAccounts,
        ayMonthStats.netProfit,
        cashReserveAmt,
        { selectedMonth: timeScope.monthYM, ayByaySalaries: salaries }
      );

      ownerMatches.slice(0, 3).forEach((owner) => {
        const div = ledger.byOwnerId[String(owner.id)];
        if (div) {
          parts.push(
            isBn
              ? `👤 ${owner.name}${div.isAlsoStaff ? ' [মালিক ও স্টাফ — একই ব্যক্তি]' : ''} (শেয়ার মালিক — ${toBengaliNumber(div.shareUnits)} শেয়ার / ${toBengaliNumber(div.sharePercentage.toFixed(1))}%):\n• ${getMonthBengaliName(timeScope.monthYM)} মাসের লভ্যাংশ অংশ: ${fmtMoney(div.signedShareAmount, true)}\n• ${getMonthBengaliName(timeScope.monthYM)} মাসের কোম্পানি পাওনা: ${fmtMoney(div.applicableCompanyDue, true)}${div.isAlsoStaff ? `\n• ১ম ধাপ — স্টাফ বেতন থেকে কর্তন: ${fmtMoney(div.deductedFromSalary, true)}` : ''}\n• ${div.isAlsoStaff ? '২য় ধাপ — ' : ''}লভ্যাংশ থেকে কর্তন: ${fmtMoney(div.deductedAmount, true)}\n• নিট প্রাপ্য লভ্যাংশ: ${fmtMoney(div.netPayable, true)}`
              : `👤 ${owner.name}${div.isAlsoStaff ? ' [Owner & Staff]' : ''} (${div.shareUnits} shares / ${div.sharePercentage.toFixed(1)}%):\n• Monthly Profit Share (${timeScope.monthYM}): ${fmtMoney(div.signedShareAmount, false)}\n• Month Company Due: ${fmtMoney(div.applicableCompanyDue, false)}${div.isAlsoStaff ? `\n• Step 1 — Deducted from Salary: ${fmtMoney(div.deductedFromSalary, false)}` : ''}\n• Deducted from Dividend: ${fmtMoney(div.deductedAmount, false)}\n• Net Payable: ${fmtMoney(div.netPayable, false)}`
          );
        }
      });
    }

    const handledIds = new Set<string>();
    staffMatches.slice(0, 3).forEach((st) => {
      if (handledIds.has(String(st.id))) return;
      handledIds.add(String(st.id));
      const remDue =
        st.remainingDue !== undefined
          ? Number(st.remainingDue) || 0
          : (Number(st.totalDue) || 0) - (Number(st.totalCollected) || 0);
      const salRec = (salaries || []).find(
        (s) =>
          (String(s.staffId) === String(st.id) || String(s.staffName || '').trim() === st.name.trim()) &&
          s.month === timeScope.monthYM
      );
      const stNameNorm = normalizePersonName(st.name, true);
      const attRecs = (attendanceRecords || [])
        .map((a) => normalizeAttendanceRecord(a, a?.id))
        .filter((a): a is NonNullable<typeof a> => Boolean(a))
        .filter((a) => {
          if (!String(a.month || a.date || '').startsWith(timeScope.monthYM)) return false;
          if (String(a.staffId) === String(st.id)) return true;
          return stNameNorm.length >= 2 && normalizePersonName(a.staffName, true) === stNameNorm;
        });
      const presentDays = attRecs.filter((a) => a.status === 'present' || a.status === 'late').length;

      const salLine = salRec
        ? isBn
          ? `\n• ${getMonthBengaliName(timeScope.monthYM)} বেতন: ${fmtMoney(parseNumber(salRec.netSalary), true)} (${salRec.paymentStatus === 'paid' ? 'পরিশোধিত' : 'বাকি'})`
          : `\n• Salary (${timeScope.monthYM}): ${fmtMoney(parseNumber(salRec.netSalary), false)} (${salRec.paymentStatus})`
        : st.baseSalary
          ? isBn
            ? `\n• মূল বেতন: ${fmtMoney(Number(st.baseSalary) || 0, true)}`
            : `\n• Base Salary: ${fmtMoney(Number(st.baseSalary) || 0, false)}`
          : '';

      const attLine =
        attRecs.length > 0
          ? isBn
            ? `\n• ${getMonthBengaliName(timeScope.monthYM)} হাজিরা: ${toBengaliNumber(presentDays)} দিন উপস্থিত (মোট ${toBengaliNumber(attRecs.length)} রেকর্ড)`
            : `\n• Attendance (${timeScope.monthYM}): ${presentDays} present / ${attRecs.length} records`
          : '';

      parts.push(
        isBn
          ? `👤 ${st.name} (${st.role || 'স্টাফ'}):\n• মোট কোম্পানি পাওনা: ${fmtMoney(Number(st.totalDue) || 0, true)}\n• মোট কালেকশন জমা: ${fmtMoney(Number(st.totalCollected) || 0, true)}\n• অবশিষ্ট বকেয়া: ${fmtMoney(remDue, true)}${salLine}${attLine}`
          : `👤 ${st.name} (${st.role || 'Staff'}):\n• Total Due: ${fmtMoney(Number(st.totalDue) || 0, false)}\n• Collected: ${fmtMoney(Number(st.totalCollected) || 0, false)}\n• Remaining Due: ${fmtMoney(remDue, false)}${salLine}${attLine}`
      );
    });

    if (parts.length > 0) {
      return {
        intent: 'answer',
        replyText: parts.join('\n\n'),
      };
    }
  }

  // =========================================================================
  // 5. SPECIFIC CUSTOMER IN BILL MANAGER (by name, phone, or ID)
  // =========================================================================
  if (billCustomers.length > 0 && /(গ্রাহক|বিল|আইডি|বকেয়া|পরিশোধ|customer|bill|id)/i.test(lower)) {
    const kws = extractSearchKeywords(trimmed).filter((k) => !['গ্রাহক', 'বিল', 'আইডি', 'বকেয়া', 'পরিশোধ', 'কয়জন', 'মোট', 'গ্রাহকের'].includes(k));
    const digitQuery = toEnglishNumber(trimmed).replace(/\D/g, '');
    if (kws.length > 0 || digitQuery.length >= 4) {
      const matchedCust = billCustomers.filter((c) => {
        const blob = `${c.id || ''} ${c.name || ''} ${c.mobile || ''} ${c.address || ''}`.toLowerCase();
        if (digitQuery.length >= 4 && toEnglishNumber(blob).replace(/\D/g, '').includes(digitQuery)) return true;
        return kws.some((k) => blob.includes(k));
      });
      if (matchedCust.length > 0 && matchedCust.length <= 8) {
        const lines = matchedCust.map(
          (c) =>
            `• ${c.name || c.id} (${c.serviceType} · ${c.monthBn}) — পরিশোধ: ${fmtMoney(c.pay, isBn)}, বকেয়া: ${fmtMoney(c.due, isBn)}${c.mobile ? ` [${c.mobile}]` : ''}`
        );
        return {
          intent: 'answer',
          replyText: isBn
            ? `বিল ম্যানেজারে পাওয়া গ্রাহকের তথ্য (${fmtCount(matchedCust.length, true)}টি):\n${lines.join('\n')}`
            : `Customer Billing Records (${matchedCust.length}):\n${lines.join('\n')}`,
        };
      }
    }
  }

  // =========================================================================
  // 6. SPECIFIC PAYMENT CHANNEL QUERY (বিকাশ / নগদ অ্যাপ / ব্যাংক / নগদ)
  // =========================================================================
  const mentionedChannels: Array<'নগদ' | 'বিকাশ' | 'নগদ অ্যাপ' | 'ব্যাংক'> = [];
  if (/(বিকাশ|bkash|b-kash)/i.test(lower)) mentionedChannels.push('বিকাশ');
  if (/(নগদ\s*অ্যাপ|নগদ\s*এপ|nagad\s*app|nagad)/i.test(lower)) mentionedChannels.push('নগদ অ্যাপ');
  if (/(ব্যাংক|bank|চেক)/i.test(lower)) mentionedChannels.push('ব্যাংক');
  if (/(নগদ|ক্যাশ|হাতে|cash)/i.test(lower) && !/(নগদ\s*অ্যাপ|নগদ\s*এপ)/i.test(lower)) {
    mentionedChannels.push('নগদ');
  }

  if (mentionedChannels.length > 0) {
    const scopeApplied = timeScope.explicitlyMentioned ? filterByScope(mainNormalized, timeScope) : mainNormalized;
    const channelResponses = mentionedChannels.map((ch) => {
      const list = scopeApplied.filter((t) => t.method === ch);
      const inc = list.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
      const exp = list.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      const net = inc - exp;

      const scopeLabel = timeScope.explicitlyMentioned
        ? timeScope.labelBn
        : isBn
          ? 'সর্বমোট'
          : 'Overall';

      if (wantsIncomeOnly) {
        return isBn
          ? `• ${ch} (${scopeLabel} আয়): ${fmtMoney(inc, true)} (${fmtCount(list.filter((t) => t.type === 'income').length, true)}টি এন্ট্রি)`
          : `• ${ch} Income (${scopeLabel}): ${fmtMoney(inc, false)}`;
      }
      if (wantsExpenseOnly) {
        return isBn
          ? `• ${ch} (${scopeLabel} খরচ): ${fmtMoney(exp, true)} (${fmtCount(list.filter((t) => t.type === 'expense').length, true)}টি এন্ট্রি)`
          : `• ${ch} Expense (${scopeLabel}): ${fmtMoney(exp, false)}`;
      }
      return isBn
        ? `💳 ${ch} (${scopeLabel}):\n• ব্যালেন্স/নিট: ${fmtMoney(net, true)}\n• আয়: ${fmtMoney(inc, true)} · খরচ: ${fmtMoney(exp, true)} (মোট ${fmtCount(list.length, true)}টি লেনদেন)`
        : `💳 ${ch} (${scopeLabel}):\n• Net Balance: ${fmtMoney(net, false)}\n• Income: ${fmtMoney(inc, false)} · Expense: ${fmtMoney(exp, false)} (${list.length} entries)`;
    });

    return {
      intent: 'answer',
      replyText: channelResponses.join('\n\n'),
    };
  }

  // =========================================================================
  // 7. CURRENT BALANCE / BALANCE CARD QUERY ("বর্তমান ব্যালেন্স কত?")
  // =========================================================================
  if (/(বর্তমান\s*ব্যালেন্স|ব্যালেন্স\s*কত|ব্যালেন্স\s*দেখাও|হাতে\s*কত|মোট\s*টাকা|current\s*balance|balance)/i.test(lower)) {
    const channelNames: Array<'নগদ' | 'বিকাশ' | 'নগদ অ্যাপ' | 'ব্যাংক'> = ['নগদ', 'বিকাশ', 'নগদ অ্যাপ', 'ব্যাংক'];
    const chLines = channelNames.map((m) => {
      const mList = mainNormalized.filter((t) => t.method === m);
      const inc = mList.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
      const exp = mList.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      return `• ${m}: ${fmtMoney(inc - exp, isBn)}`;
    });
    const mainIncAll = mainNormalized.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const mainExpAll = mainNormalized.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

    return {
      intent: 'answer',
      replyText: isBn
        ? `১) হোম ব্যালেন্স কার্ড — কোম্পানি আয়-ব্যয় (${getMonthBengaliName(currentYM)}):\n• চলতি নিট ব্যালেন্স: ${fmtMoney(ayCurrentMonthStats.netProfit, true)}\n• আয়: ${fmtMoney(ayCurrentMonthStats.income, true)} · ব্যয়: ${fmtMoney(ayCurrentMonthStats.expense, true)}\n\n২) মূল লেনদেন খাতার চ্যানেল ব্যালেন্স (মোট ${fmtMoney(mainIncAll - mainExpAll, true)}):\n${chLines.join('\n')}`
        : `1) Home Balance Card — Company Ay-Byay (${currentYM}):\n• Net Balance: ${fmtMoney(ayCurrentMonthStats.netProfit, false)}\n• Income: ${fmtMoney(ayCurrentMonthStats.income, false)} · Expense: ${fmtMoney(ayCurrentMonthStats.expense, false)}\n\n2) Main Ledger Channel Balances (Total ${fmtMoney(mainIncAll - mainExpAll, false)}):\n${chLines.join('\n')}`,
    };
  }

  // =========================================================================
  // 8. QUICK HISAB / NET PROFIT / DIVIDEND / SHARE QUERY
  // =========================================================================
  if (/(কুইক\s*হিসাব|লভ্যাংশ|শেয়ার|মালিক|ক্যাশ\s*রিজার্ভ|নিট\s*লাভ|লাভ\s*কত|quick\s*hisab|dividend|net\s*profit|profit|partner)/i.test(lower)) {
    const cashReserveEntry = quickSummaryDoc?.monthlyCashReserves?.[timeScope.monthYM];
    const cashReserveAmt = Number(cashReserveEntry?.amount) || 0;
    const ledger = computeOwnersDividendLedger(
      quickHisabOwners,
      staffAccounts,
      ayMonthStats.netProfit,
      cashReserveAmt,
      { selectedMonth: timeScope.monthYM, ayByaySalaries: salaries }
    );

    const perShare = ledger.totalShareUnits > 0 ? ledger.distributableProfit / ledger.totalShareUnits : 0;
    const ownerLines = quickHisabOwners
      .slice(0, 10)
      .map((o) => {
        const d = ledger.byOwnerId[String(o.id)];
        if (!d) return `• ${o.name}`;
        return isBn
          ? `• ${o.name} (${toBengaliNumber(d.shareUnits)} শেয়ার): নিট প্রাপ্য ${fmtMoney(d.netPayable, true)}${d.applicableCompanyDue > 0 ? ` [বকেয়া ${fmtMoney(d.applicableCompanyDue, true)}]` : ''}`
          : `• ${o.name} (${d.shareUnits} shares): Net ${fmtMoney(d.netPayable, false)}${d.applicableCompanyDue > 0 ? ` [Due ${fmtMoney(d.applicableCompanyDue, false)}]` : ''}`;
      })
      .join('\n');

    return {
      intent: 'answer',
      replyText: isBn
        ? `📊 কুইক হিসাব (${getMonthBengaliName(timeScope.monthYM)}):\n• মোট আয়: ${fmtMoney(ayMonthStats.income, true)}\n• মোট ব্যয়: ${fmtMoney(ayMonthStats.expense, true)} (বেতন: ${fmtMoney(ayMonthStats.staffSalary, true)})\n• নিট লাভ/ক্ষতি: ${fmtMoney(ayMonthStats.netProfit, true)}\n• ক্যাশ রিজার্ভ: ${fmtMoney(ledger.effectiveCashReserve, true)}\n• বণ্টনযোগ্য লাভ: ${fmtMoney(ledger.distributableProfit, true)} (প্রতি শেয়ার ≈ ${fmtMoney(perShare, true)})\n• মালিকদের কোম্পানি বকেয়া: ${fmtMoney(ledger.totalCompanyDueAllOwners, true)}\n• মালিকদের নিট পরিশোধযোগ্য: ${fmtMoney(ledger.totalNetPayableAfterDeduction, true)}${ownerLines ? `\n\nঅংশীদারদের হিসাব:\n${ownerLines}` : ''}`
        : `📊 Quick Hisab (${timeScope.monthYM}):\n• Income: ${fmtMoney(ayMonthStats.income, false)}\n• Expense: ${fmtMoney(ayMonthStats.expense, false)} (Salary: ${fmtMoney(ayMonthStats.staffSalary, false)})\n• Net Profit: ${fmtMoney(ayMonthStats.netProfit, false)}\n• Cash Reserve: ${fmtMoney(ledger.effectiveCashReserve, false)}\n• Distributable Profit: ${fmtMoney(ledger.distributableProfit, false)} (Per share ≈ ${fmtMoney(perShare, false)})\n• Total Partner Net Payable: ${fmtMoney(ledger.totalNetPayableAfterDeduction, false)}${ownerLines ? `\n\nPartners:\n${ownerLines}` : ''}`,
    };
  }

  // =========================================================================
  // 9. BILL MANAGER PRO SHEETS QUERY (নেট বিল / ডিস বিল / নেট সংযোগ / বকেয়া বিল)
  // =========================================================================
  if (/(নেট\s*বিল|ডিস\s*বিল|ডিশ\s*বিল|নেট\s*সংযোগ|বকেয়া\s*বিল|বিল\s*ম্যানেজার|গ্রাহক\s*সংখ্যা|net\s*bill|dish\s*bill|bill\s*manager)/i.test(lower)) {
    const requestedServices: string[] = [];
    if (/(নেট\s*বিল|net\s*bill)/i.test(lower)) requestedServices.push('নেট বিল');
    if (/(ডিস\s*বিল|ডিশ\s*বিল|dish\s*bill)/i.test(lower)) requestedServices.push('ডিস বিল');
    if (/(নেট\s*সংযোগ|new\s*conn|connection)/i.test(lower)) requestedServices.push('নেট সংযোগ');
    if (/(বকেয়া\s*বিল|due\s*bill)/i.test(lower)) requestedServices.push('বকেয়া বিল');

    const targetMonthBill = billSummaries.filter(
      (b) =>
        b &&
        b.monthYM === timeScope.monthYM &&
        (requestedServices.length === 0 || requestedServices.includes(b.serviceType))
    );

    if (targetMonthBill.length > 0) {
      const totalPay = targetMonthBill.reduce((s, b) => s + b.totalPay, 0);
      const totalDue = targetMonthBill.reduce((s, b) => s + b.totalDue, 0);
      const totalCount = targetMonthBill.reduce((s, b) => s + b.count, 0);
      const lines = targetMonthBill.map((b) =>
        isBn
          ? `• ${b.serviceType} (${b.bnMonth}): পরিশোধ ${fmtMoney(b.totalPay, true)}, বকেয়া ${fmtMoney(b.totalDue, true)} (${fmtCount(b.count, true)} জন)`
          : `• ${b.serviceType} (${b.monthYM}): Paid ${fmtMoney(b.totalPay, false)}, Due ${fmtMoney(b.totalDue, false)} (${b.count} customers)`
      );
      return {
        intent: 'answer',
        replyText: isBn
          ? `🧾 বিল ম্যানেজার হিসাব (${getMonthBengaliName(timeScope.monthYM)}):\n${lines.join('\n')}\n\nমোট আদায়: ${fmtMoney(totalPay, true)} · মোট বকেয়া: ${fmtMoney(totalDue, true)} (${fmtCount(totalCount, true)} জন গ্রাহক)`
          : `🧾 Bill Manager (${timeScope.monthYM}):\n${lines.join('\n')}\n\nTotal Paid: ${fmtMoney(totalPay, false)} · Due: ${fmtMoney(totalDue, false)} (${totalCount} customers)`,
      };
    }
  }

  // =========================================================================
  // 10. SALARIES & STAFF ATTENDANCE QUERY (বেতন / হাজিরা)
  // =========================================================================
  if (/(বেতন|স্যালারি|salary|salaries|payroll|হাজিরা|উপস্থিত|অনুপস্থিত|ছুটি|attendance|present|absent|leave)/i.test(lower)) {
    const wantsAttendance = /(হাজিরা|উপস্থিত|অনুপস্থিত|ছুটি|attendance|present|absent|leave)/i.test(lower);
    if (wantsAttendance) {
      const isDay = timeScope.kind === 'today' || timeScope.kind === 'yesterday' || timeScope.kind === 'specific_date';
      const scopedAtt = (attendanceRecords || []).filter((a) =>
        isDay ? a.date === timeScope.dateYMD : String(a.month || a.date || '').startsWith(timeScope.monthYM)
      );
      if (scopedAtt.length === 0) {
        return {
          intent: 'answer',
          replyText: isBn
            ? `${timeScope.labelBn} কোনো স্টাফ হাজিরার রেকর্ড পাওয়া যায়নি।`
            : `No staff attendance records found ${timeScope.labelEn}.`,
        };
      }
      const present = scopedAtt.filter((a) => a.status === 'present').length;
      const late = scopedAtt.filter((a) => a.status === 'late').length;
      const absent = scopedAtt.filter((a) => a.status === 'absent').length;
      const leave = scopedAtt.filter((a) => a.status === 'leave').length;
      return {
        intent: 'answer',
        replyText: isBn
          ? `📋 স্টাফ হাজিরা (${timeScope.labelBn}):\n• উপস্থিত: ${fmtCount(present, true)} · বিলম্বে: ${fmtCount(late, true)}\n• অনুপস্থিত: ${fmtCount(absent, true)} · ছুটি: ${fmtCount(leave, true)}\n• মোট হাজিরা এন্ট্রি: ${fmtCount(scopedAtt.length, true)}টি`
          : `📋 Attendance (${timeScope.labelEn}):\n• Present: ${present} · Late: ${late}\n• Absent: ${absent} · Leave: ${leave}`,
      };
    }

    const monthSals = (salaries || []).filter((s) => s && s.month === timeScope.monthYM);
    const paidSals = monthSals.filter((s) => s.paymentStatus === 'paid');
    const pendingSals = monthSals.filter((s) => s.paymentStatus !== 'paid');
    const paidTotal = Math.max(
      ayMonthStats.staffSalary,
      paidSals.reduce((s, r) => s + parseNumber(r.netSalary), 0)
    );
    const salLines = paidSals
      .slice(0, 8)
      .map((r) => `• ${r.staffName || 'স্টাফ'}: ${fmtMoney(parseNumber(r.netSalary), isBn)}`)
      .join('\n');

    return {
      intent: 'answer',
      replyText: isBn
        ? `💼 বেতন হিসাব (${getMonthBengaliName(timeScope.monthYM)}):\n• মোট পরিশোধিত বেতন: ${fmtMoney(paidTotal, true)} (${fmtCount(paidSals.length, true)} জন)\n• বকেয়া/অপরিশোধিত বেতন রেকর্ড: ${fmtCount(pendingSals.length, true)} জন${salLines ? `\n\nপরিশোধের তালিকা:\n${salLines}` : ''}`
        : `💼 Payroll (${timeScope.monthYM}):\n• Total Paid Salary: ${fmtMoney(paidTotal, false)} (${paidSals.length} paid)\n• Pending Records: ${pendingSals.length}${salLines ? `\n\nPaid List:\n${salLines}` : ''}`,
    };
  }

  // =========================================================================
  // 11. STAFF COMPANY DUES QUERY (স্টাফ বকেয়া / কালেকশন)
  // =========================================================================
  if (/(স্টাফ|staff|বকেয়া|পাওনা|কালেকশন|due|collection)/i.test(lower)) {
    const actualStaff = (staffAccounts || []).filter(isActualStaffAccount);
    const ownerAccounts = (staffAccounts || []).filter(isOwnerRoleAccount);

    const getRem = (st: StaffAccount) =>
      st.remainingDue !== undefined ? Number(st.remainingDue) || 0 : (Number(st.totalDue) || 0) - (Number(st.totalCollected) || 0);

    const staffDueTotal = actualStaff.reduce((s, st) => s + getRem(st), 0);
    const staffCollectedTotal = actualStaff.reduce((s, st) => s + (Number(st.totalCollected) || 0), 0);
    const ownerDueTotal = ownerAccounts.reduce((s, st) => s + getRem(st), 0);

    const topStaffDues = [...actualStaff]
      .filter((st) => getRem(st) > 0)
      .sort((a, b) => getRem(b) - getRem(a))
      .slice(0, 8);

    const staffLines = topStaffDues
      .map((st, idx) => `${fmtCount(idx + 1, isBn)}. ${st.name}: ${fmtMoney(getRem(st), isBn)}`)
      .join('\n');

    return {
      intent: 'answer',
      replyText: isBn
        ? `👷 সক্রিয় স্টাফ: ${fmtCount(actualStaff.length, true)} জন\n• স্টাফদের মোট বকেয়া (পাওনা): ${fmtMoney(staffDueTotal, true)}\n• স্টাফদের মোট কালেকশন জমা: ${fmtMoney(staffCollectedTotal, true)}${ownerDueTotal > 0 ? `\n• মালিক/অংশীদারদের পৃথক কোম্পানি বকেয়া: ${fmtMoney(ownerDueTotal, true)}` : ''}${staffLines ? `\n\nস্টাফদের বকেয়ার তালিকা:\n${staffLines}` : '\n\nকোনো স্টাফের হাতে বকেয়া নেই।'}`
        : `👷 Active Staff: ${actualStaff.length}\n• Staff Total Remaining Due: ${fmtMoney(staffDueTotal, false)}\n• Staff Total Collected: ${fmtMoney(staffCollectedTotal, false)}${ownerDueTotal > 0 ? `\n• Separate Owners Company Due: ${fmtMoney(ownerDueTotal, false)}` : ''}${staffLines ? `\n\nStaff Dues:\n${staffLines}` : ''}`,
    };
  }

  // =========================================================================
  // 12. INVENTORY / STOCK QUERY (স্টক / ইনভেন্টরি / রাউটার / অনু)
  // =========================================================================
  if (/(স্টক|ইনভেন্টরি|মালামাল|stock|inventory)/i.test(lower)) {
    if (!inventoryItems || inventoryItems.length === 0) {
      return {
        intent: 'answer',
        replyText: isBn
          ? 'ইনভেন্টরিতে এই মুহূর্তে কোনো পণ্যের তথ্য সংরক্ষিত নেই।'
          : 'No inventory items are currently recorded.',
      };
    }
    const lowStock = inventoryItems.filter((it) => Number(it.quantity) <= Number(it.minAlert || 2));
    const lines = inventoryItems
      .slice(0, 8)
      .map((it) => `• ${it.name}: ${fmtCount(Number(it.quantity) || 0, isBn)} ${it.unit || 'pcs'}`)
      .join('\n');
    return {
      intent: 'answer',
      replyText: isBn
        ? `📦 ইনভেন্টরি ও স্টক (মোট ${fmtCount(inventoryItems.length, true)}টি আইটেম · লো-স্টক ${fmtCount(lowStock.length, true)}টি):\n${lines}`
        : `📦 Inventory (${inventoryItems.length} items · ${lowStock.length} low-stock):\n${lines}`,
    };
  }

  // =========================================================================
  // 13. DYNAMIC KEYWORD / CATEGORY SEARCH (ANY WORD IN TRANSACTIONS)
  // =========================================================================
  const searchKeywords = extractSearchKeywords(trimmed);
  if (searchKeywords.length > 0) {
    const combinedPool = [...ayNormalized, ...mainNormalized];
    const scopedPool = filterByScope(combinedPool, timeScope);
    const matched = scopedPool.filter((item) => {
      if (wantsExpenseOnly && item.type !== 'expense') return false;
      if (wantsIncomeOnly && item.type !== 'income') return false;
      if (mentionsAyPortal && item.portal !== 'ay-byay') return false;
      if (mentionsMainPortal && item.portal !== 'main') return false;
      return searchKeywords.some((kw) => item.searchBlob.includes(kw));
    });

    if (matched.length === 0) {
      return {
        intent: 'answer',
        replyText: isBn
          ? `${timeScope.labelBn} "${searchKeywords.join(' ')}" সম্পর্কিত কোনো লেনদেন পাওয়া যায়নি (৳০)।`
          : `No transactions matching "${searchKeywords.join(' ')}" were found ${timeScope.labelEn} (৳0).`,
      };
    }

    const expTotal = matched.filter((m) => m.type === 'expense').reduce((s, m) => s + m.amount, 0);
    const incTotal = matched.filter((m) => m.type === 'income').reduce((s, m) => s + m.amount, 0);
    const topItems = [...matched]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5)
      .map(
        (m) =>
          `• ${m.title}${m.category && m.category !== m.title ? ` (${m.category})` : ''}: ${fmtMoney(m.amount, isBn)} — ${isBn ? toBengaliNumber(m.dateYMD) : m.dateYMD}`
      )
      .join('\n');

    if (wantsExpenseOnly || (expTotal > 0 && incTotal === 0)) {
      return {
        intent: 'answer',
        replyText: isBn
          ? `${timeScope.labelBn} "${searchKeywords.join(' ')}" বাবদ মোট খরচ: ${fmtMoney(expTotal, true)} (${fmtCount(matched.filter((m) => m.type === 'expense').length, true)}টি এন্ট্রি)\n\nবিস্তারিত:\n${topItems}`
          : `${timeScope.labelEn}, total "${searchKeywords.join(' ')}" expense: ${fmtMoney(expTotal, false)} (${matched.length} entries)\n\nDetails:\n${topItems}`,
      };
    }
    if (wantsIncomeOnly || (incTotal > 0 && expTotal === 0)) {
      return {
        intent: 'answer',
        replyText: isBn
          ? `${timeScope.labelBn} "${searchKeywords.join(' ')}" বাবদ মোট আয়: ${fmtMoney(incTotal, true)} (${fmtCount(matched.filter((m) => m.type === 'income').length, true)}টি এন্ট্রি)\n\nবিস্তারিত:\n${topItems}`
          : `${timeScope.labelEn}, total "${searchKeywords.join(' ')}" income: ${fmtMoney(incTotal, false)} (${matched.length} entries)\n\nDetails:\n${topItems}`,
      };
    }

    return {
      intent: 'answer',
      replyText: isBn
        ? `${timeScope.labelBn} "${searchKeywords.join(' ')}": আয় ${fmtMoney(incTotal, true)}, খরচ ${fmtMoney(expTotal, true)} (${fmtCount(matched.length, true)}টি এন্ট্রি)\n\nবিস্তারিত:\n${topItems}`
        : `${timeScope.labelEn} "${searchKeywords.join(' ')}": Income ${fmtMoney(incTotal, false)}, Expense ${fmtMoney(expTotal, false)} (${matched.length} entries)\n\nDetails:\n${topItems}`,
    };
  }

  // =========================================================================
  // 14. SCOPED INCOME / EXPENSE / DAILY OR MONTHLY SUMMARY (EXACT PARITY)
  // =========================================================================
  if (timeScope.kind === 'today' || timeScope.kind === 'yesterday' || timeScope.kind === 'specific_date') {
    const dayMain = mainNormalized.filter((t) => t.dateYMD === timeScope.dateYMD);
    const dayAy = ayNormalized.filter((t) => t.dateYMD === timeScope.dateYMD);

    const filterType = <T extends { type: 'income' | 'expense' }>(arr: T[]): T[] =>
      wantsExpenseOnly ? arr.filter((t) => t.type === 'expense') : wantsIncomeOnly ? arr.filter((t) => t.type === 'income') : arr;

    const fMain = filterType(dayMain);
    const fAy = filterType(dayAy);

    if (wantsExpenseOnly) {
      const mExp = fMain.reduce((s, t) => s + t.amount, 0);
      const aExp = fAy.reduce((s, t) => s + t.amount, 0);
      const combinedList = [...fAy, ...fMain]
        .slice(0, 6)
        .map((t) => `• ${t.title}: ${fmtMoney(t.amount, isBn)} (${t.method})`)
        .join('\n');

      return {
        intent: 'answer',
        replyText: isBn
          ? `${timeScope.labelBn} মোট খরচ:\n• কোম্পানি আয়-ব্যয় পোর্টাল: ${fmtMoney(aExp, true)} (${fmtCount(fAy.length, true)}টি)\n• মূল লেনদেন খাতা: ${fmtMoney(mExp, true)} (${fmtCount(fMain.length, true)}টি)\n• সর্বমোট খরচ: ${fmtMoney(aExp + mExp, true)}${combinedList ? `\n\nখরচের বিবরণ:\n${combinedList}` : ''}`
          : `${timeScope.labelEn} Expenses:\n• Ay-Byay Portal: ${fmtMoney(aExp, false)} (${fAy.length})\n• Main Ledger: ${fmtMoney(mExp, false)} (${fMain.length})\n• Total: ${fmtMoney(aExp + mExp, false)}${combinedList ? `\n\nItems:\n${combinedList}` : ''}`,
      };
    }

    if (wantsIncomeOnly) {
      const mInc = fMain.reduce((s, t) => s + t.amount, 0);
      const aInc = fAy.reduce((s, t) => s + t.amount, 0);
      const combinedList = [...fAy, ...fMain]
        .slice(0, 6)
        .map((t) => `• ${t.title}: ${fmtMoney(t.amount, isBn)} (${t.method})`)
        .join('\n');

      return {
        intent: 'answer',
        replyText: isBn
          ? `${timeScope.labelBn} মোট আয়:\n• কোম্পানি আয়-ব্যয় পোর্টাল: ${fmtMoney(aInc, true)} (${fmtCount(fAy.length, true)}টি)\n• মূল লেনদেন খাতা: ${fmtMoney(mInc, true)} (${fmtCount(fMain.length, true)}টি)\n• সর্বমোট আয়: ${fmtMoney(aInc + mInc, true)}${combinedList ? `\n\nআয়ের বিবরণ:\n${combinedList}` : ''}`
          : `${timeScope.labelEn} Income:\n• Ay-Byay Portal: ${fmtMoney(aInc, false)} (${fAy.length})\n• Main Ledger: ${fmtMoney(mInc, false)} (${fMain.length})\n• Total: ${fmtMoney(aInc + mInc, false)}${combinedList ? `\n\nItems:\n${combinedList}` : ''}`,
      };
    }

    const mInc = dayMain.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const mExp = dayMain.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    const aInc = dayAy.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const aExp = dayAy.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

    return {
      intent: 'answer',
      replyText: isBn
        ? `${timeScope.labelBn} হিসাব:\n• আয়-ব্যয় পোর্টাল — আয়: ${fmtMoney(aInc, true)}, খরচ: ${fmtMoney(aExp, true)} (${fmtCount(dayAy.length, true)}টি)\n• মূল লেনদেন খাতা — আয়: ${fmtMoney(mInc, true)}, খরচ: ${fmtMoney(mExp, true)} (${fmtCount(dayMain.length, true)}টি)`
        : `${timeScope.labelEn} Summary:\n• Ay-Byay Portal — Income: ${fmtMoney(aInc, false)}, Expense: ${fmtMoney(aExp, false)} (${dayAy.length})\n• Main Ledger — Income: ${fmtMoney(mInc, false)}, Expense: ${fmtMoney(mExp, false)} (${dayMain.length})`,
    };
  }

  // Monthly / All-Time Executive Summary
  const targetMain = timeScope.kind === 'all_time' ? mainNormalized : mainNormalized.filter((t) => t.monthYM === timeScope.monthYM);
  const mInc = targetMain.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const mExp = targetMain.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

  let ayInc = ayMonthStats.income;
  let ayExp = ayMonthStats.expense;
  let aySal = ayMonthStats.staffSalary;
  if (timeScope.kind === 'all_time') {
    const months = new Set<string>(ayNormalized.map((t) => t.monthYM).filter(Boolean));
    (salaries || []).forEach((s) => {
      if (s?.month) months.add(s.month);
    });
    ayInc = 0;
    ayExp = 0;
    aySal = 0;
    months.forEach((ym) => {
      const st = computeAyByayMonthStats(ym, mergedAyRaw, salaries, quickSummaryDoc);
      ayInc += st.income;
      ayExp += st.expense;
      aySal += st.staffSalary;
    });
  }

  if (mentionsAyPortal && !mentionsMainPortal) {
    if (wantsExpenseOnly) {
      return {
        intent: 'answer',
        replyText: isBn
          ? `আয়-ব্যয় পোর্টালে ${timeScope.labelBn} মোট ব্যয়: ${fmtMoney(ayExp, true)} (বেতন: ${fmtMoney(aySal, true)}, অন্যান্য খরচ: ${fmtMoney(ayExp - aySal, true)})`
          : `Ay-Byay Portal total expense ${timeScope.labelEn}: ${fmtMoney(ayExp, false)} (Salary: ${fmtMoney(aySal, false)})`,
      };
    }
    if (wantsIncomeOnly) {
      return {
        intent: 'answer',
        replyText: isBn
          ? `আয়-ব্যয় পোর্টালে ${timeScope.labelBn} মোট আয়: ${fmtMoney(ayInc, true)}`
          : `Ay-Byay Portal total income ${timeScope.labelEn}: ${fmtMoney(ayInc, false)}`,
      };
    }
    return {
      intent: 'answer',
      replyText: isBn
        ? `আয়-ব্যয় পোর্টাল (${timeScope.labelBn}):\n• মোট আয়: ${fmtMoney(ayInc, true)}\n• মোট ব্যয়: ${fmtMoney(ayExp, true)} (বেতন: ${fmtMoney(aySal, true)})\n• নিট স্থিতি: ${fmtMoney(ayInc - ayExp, true)}`
        : `Ay-Byay Portal (${timeScope.labelEn}):\n• Income: ${fmtMoney(ayInc, false)}\n• Expense: ${fmtMoney(ayExp, false)} (Salary: ${fmtMoney(aySal, false)})\n• Net: ${fmtMoney(ayInc - ayExp, false)}`,
    };
  }

  if (wantsExpenseOnly) {
    return {
      intent: 'answer',
      replyText: isBn
        ? `${timeScope.labelBn} খরচের হিসাব:\n• কোম্পানি আয়-ব্যয় পোর্টাল: ${fmtMoney(ayExp, true)} (বেতন ${fmtMoney(aySal, true)} সহ)\n• মূল লেনদেন খাতা: ${fmtMoney(mExp, true)}`
        : `Expenses (${timeScope.labelEn}):\n• Ay-Byay Portal: ${fmtMoney(ayExp, false)} (incl. salary ${fmtMoney(aySal, false)})\n• Main Ledger: ${fmtMoney(mExp, false)}`,
    };
  }

  if (wantsIncomeOnly) {
    return {
      intent: 'answer',
      replyText: isBn
        ? `${timeScope.labelBn} আয়ের হিসাব:\n• কোম্পানি আয়-ব্যয় পোর্টাল: ${fmtMoney(ayInc, true)}\n• মূল লেনদেন খাতা: ${fmtMoney(mInc, true)}`
        : `Income (${timeScope.labelEn}):\n• Ay-Byay Portal: ${fmtMoney(ayInc, false)}\n• Main Ledger: ${fmtMoney(mInc, false)}`,
    };
  }

  const actualStaff = (staffAccounts || []).filter(isActualStaffAccount);
  const staffDue = actualStaff.reduce(
    (s, st) => s + (st.remainingDue !== undefined ? Number(st.remainingDue) || 0 : (Number(st.totalDue) || 0) - (Number(st.totalCollected) || 0)),
    0
  );

  return {
    intent: 'answer',
    replyText: isBn
      ? `${timeScope.labelBn} হিসাবের সারসংক্ষেপ:\n• কোম্পানি আয়-ব্যয় (ব্যালেন্স কার্ড) — আয়: ${fmtMoney(ayInc, true)}, ব্যয়: ${fmtMoney(ayExp, true)}, নিট: ${fmtMoney(ayInc - ayExp, true)}\n• মূল লেনদেন খাতা — আয়: ${fmtMoney(mInc, true)}, খরচ: ${fmtMoney(mExp, true)}, নিট: ${fmtMoney(mInc - mExp, true)}\n• সক্রিয় স্টাফ বকেয়া: ${fmtMoney(staffDue, true)} (${fmtCount(actualStaff.length, true)} জন)`
      : `Summary (${timeScope.labelEn}):\n• Ay-Byay (Balance Card) — Income: ${fmtMoney(ayInc, false)}, Expense: ${fmtMoney(ayExp, false)}, Net: ${fmtMoney(ayInc - ayExp, false)}\n• Main Ledger — Income: ${fmtMoney(mInc, false)}, Expense: ${fmtMoney(mExp, false)}, Net: ${fmtMoney(mInc - mExp, false)}\n• Active Staff Dues: ${fmtMoney(staffDue, false)} (${actualStaff.length} staff)`,
  };
}

/**
 * Compiles a compact, role-safe snapshot of the ENTIRE application state
 * for server-side Gemini AI reasoning. Never includes PINs or restricted admin logs for non-admins.
 */
export function buildWholeAppAiSnapshot(input: Omit<SmartAccountingInput, 'message'>): Record<string, any> {
  const {
    lang,
    userName,
    userRole = 'user',
    canWrite,
    transactions = [],
    ayByayTxns = [],
    autoBillTxns = [],
    salaries = [],
    staffAccounts = [],
    quickHisabOwners = [],
    quickSummaryDoc,
    inventoryItems = [],
    inventoryLogs = [],
    attendanceRecords = [],
    billSummaries = [],
    billCustomers = [],
    supportTickets = [],
    channels = [],
    banners = [],
    popupNotices = [],
    notifications = [],
    appUsers = [],
    presenceRecords = [],
    ipLogs = [],
    recycleBinItems = [],
    auditLogs = [],
    serviceStatuses = {},
    currentDistrict = null,
  } = input;

  const isAdmin = userRole === 'admin';
  const currentYM = getLocalYearMonth();
  const prevYM = getPrevMonthKey(currentYM);
  const todayYMD = getLocalDateString();
  const nowMs = Date.now();

  const mergedAyRaw = mergeAyByayTransactions(ayByayTxns, autoBillTxns);
  const ayCur = computeAyByayMonthStats(currentYM, mergedAyRaw, salaries, quickSummaryDoc);
  const ayPrev = computeAyByayMonthStats(prevYM, mergedAyRaw, salaries, quickSummaryDoc);

  const mainNormalized = normalizeMainTxns(transactions);
  const ayNormalized = normalizeAyTxnsForSearch(mergedAyRaw);

  const mainIncAll = mainNormalized.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const mainExpAll = mainNormalized.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const mainChannelBalances = ['নগদ', 'বিকাশ', 'নগদ অ্যাপ', 'ব্যাংক'].map((ch) => {
    const list = mainNormalized.filter((t) => t.method === ch);
    const inc = list.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const exp = list.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    return { channel: ch, income: Math.round(inc), expense: Math.round(exp), netBalance: Math.round(inc - exp), count: list.length };
  });

  const cashReserveEntry = quickSummaryDoc?.monthlyCashReserves?.[currentYM];
  const dividendLedger = computeOwnersDividendLedger(
    quickHisabOwners,
    staffAccounts,
    ayCur.netProfit,
    Number(cashReserveEntry?.amount) || 0,
    { selectedMonth: currentYM, ayByaySalaries: salaries }
  );

  const actualStaff = (staffAccounts || []).filter(isActualStaffAccount);
  const staffSummary = actualStaff.map((st) => ({
    name: st.name,
    role: st.role,
    phone: st.phone,
    totalDue: Math.round(Number(st.totalDue) || 0),
    totalCollected: Math.round(Number(st.totalCollected) || 0),
    remainingDue: Math.round(
      st.remainingDue !== undefined ? Number(st.remainingDue) || 0 : (Number(st.totalDue) || 0) - (Number(st.totalCollected) || 0)
    ),
    baseSalary: Number(st.baseSalary) || 0,
  }));

  const monthAtt = (attendanceRecords || []).filter((a) => String(a?.month || a?.date || '').startsWith(currentYM));
  const todayAtt = (attendanceRecords || []).filter((a) => a?.date === todayYMD);

  const registeredUsers = (appUsers || []).filter((u) => u && u.role !== 'visitor');
  const regPresence = (presenceRecords || []).filter(
    (p) => p && p.userType !== 'visitor' && p.userType !== 'unregistered' && p.role !== 'visitor'
  );
  const regLogs = (ipLogs || []).filter(
    (l) => l && l.userType !== 'visitor' && l.userType !== 'unregistered' && l.role !== 'visitor'
  );

  const usersUsageSummary = registeredUsers.slice(0, 30).map((u) => {
    const uPres = regPresence.find((p) => (u.id && p.userId === u.id) || (u.phone && p.userPhone === u.phone));
    const live = uPres ? isPresenceLive(uPres, nowMs) : false;
    const uLogs = matchIpLogsForUser({ id: u.id, phone: u.phone }, regLogs);
    const metrics = computeUserUsageMetrics(uLogs, nowMs, uPres, live);
    return {
      name: u.name,
      role: u.role,
      status: u.status,
      isOnline: live,
      currentScreen: uPres?.currentScreen || '',
      latestSessionMinutes: Math.round(metrics.latestSessionMinutes * 10) / 10,
      avgMinutesPerDay: Math.round(metrics.avgMinutesPerDay * 10) / 10,
      activeDaysCount: metrics.activeDaysCount,
      avgMinutesPerSession: Math.round(metrics.avgMinutesPerSession * 10) / 10,
      monthlyMinutes: Math.round(metrics.monthlyMinutes * 10) / 10,
      totalSessions: metrics.totalSessions,
    };
  });

  const sehriNotif = (notifications || []).find((n) => n && n.sehriIftarData);

  const snapshot: Record<string, any> = {
    meta: {
      appName: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক (Protyasha Cable Network)',
      todayDate: todayYMD,
      currentMonth: currentYM,
      currentMonthBn: getMonthBengaliName(currentYM),
      previousMonth: prevYM,
      previousMonthBn: getMonthBengaliName(prevYM),
      preferredLang: lang,
      viewer: { name: userName, role: userRole, canWrite },
      district: currentDistrict?.nameBn || currentDistrict?.nameEn || 'ঢাকা',
    },
    ayByayPortal: {
      currentMonth: { monthBn: getMonthBengaliName(currentYM), ...ayCur },
      previousMonth: { monthBn: getMonthBengaliName(prevYM), ...ayPrev },
      recentTransactions: ayNormalized.slice(0, 25).map((t) => ({
        type: t.type,
        title: t.title,
        category: t.category,
        amount: t.amount,
        method: t.method,
        date: t.dateYMD,
      })),
    },
    mainLedger: {
      overallIncome: Math.round(mainIncAll),
      overallExpense: Math.round(mainExpAll),
      overallNetBalance: Math.round(mainIncAll - mainExpAll),
      totalEntries: mainNormalized.length,
      channelBalances: mainChannelBalances,
      recentTransactions: mainNormalized.slice(0, 25).map((t) => ({
        type: t.type,
        title: t.title,
        category: t.category,
        amount: t.amount,
        method: t.method,
        date: t.dateYMD,
      })),
    },
    quickHisabDividend: {
      month: currentYM,
      netProfit: Math.round(ayCur.netProfit),
      effectiveCashReserve: Math.round(dividendLedger.effectiveCashReserve),
      distributableProfit: Math.round(dividendLedger.distributableProfit),
      totalShareUnits: dividendLedger.totalShareUnits,
      totalCompanyDueAllOwners: Math.round(dividendLedger.totalCompanyDueAllOwners),
      totalNetPayableAfterDeduction: Math.round(dividendLedger.totalNetPayableAfterDeduction),
      partners: quickHisabOwners.map((o) => {
        const d = dividendLedger.byOwnerId[String(o.id)];
        return {
          name: o.name,
          shareUnits: d?.shareUnits ?? o.shareUnits,
          sharePercentage: d ? Number(d.sharePercentage.toFixed(1)) : 0,
          signedShareAmount: d ? Math.round(d.signedShareAmount) : 0,
          applicableCompanyDue: d ? Math.round(d.applicableCompanyDue) : 0,
          deductedFromSalary: d ? Math.round(d.deductedFromSalary) : 0,
          deductedAmount: d ? Math.round(d.deductedAmount) : 0,
          netPayable: d ? Math.round(d.netPayable) : 0,
        };
      }),
    },
    billManager: {
      serviceSummaries: billSummaries.map((b) => ({
        serviceType: b.serviceType,
        monthYM: b.monthYM,
        bnMonth: b.bnMonth,
        totalPay: Math.round(b.totalPay),
        totalDue: Math.round(b.totalDue),
        customerCount: b.count,
      })),
      totalCachedCustomersCount: billCustomers.length,
    },
    staffAndPayroll: {
      staffCount: staffSummary.length,
      totalStaffRemainingDue: staffSummary.reduce((s, x) => s + x.remainingDue, 0),
      staff: staffSummary,
      currentMonthSalaries: (salaries || [])
        .filter((s) => s && s.month === currentYM)
        .map((s) => ({
          staffName: s.staffName,
          netSalary: Math.round(parseNumber(s.netSalary)),
          paymentStatus: s.paymentStatus,
        })),
      attendance: {
        todayTotal: todayAtt.length,
        todayPresent: todayAtt.filter((a) => a.status === 'present' || a.status === 'late').length,
        monthTotal: monthAtt.length,
        monthPresent: monthAtt.filter((a) => a.status === 'present' || a.status === 'late').length,
        monthAbsent: monthAtt.filter((a) => a.status === 'absent').length,
        monthLeave: monthAtt.filter((a) => a.status === 'leave').length,
      },
    },
    inventory: {
      totalItems: inventoryItems.length,
      lowStockItems: inventoryItems
        .filter((it) => Number(it.quantity) <= Number(it.minAlert || 2))
        .map((it) => ({ name: it.name, quantity: it.quantity, unit: it.unit || 'pcs' })),
      items: inventoryItems.slice(0, 30).map((it) => ({
        name: it.name,
        category: it.category,
        quantity: it.quantity,
        unit: it.unit || 'pcs',
      })),
      recentLogsCount: inventoryLogs.length,
    },
    supportTickets: {
      total: supportTickets.length,
      pending: supportTickets.filter((t) => t.status === 'pending').length,
      reviewing: supportTickets.filter((t) => t.status === 'reviewing').length,
      inProgress: supportTickets.filter((t) => t.status === 'in_progress').length,
      resolved: supportTickets.filter((t) => t.status === 'resolved').length,
      recentTickets: supportTickets.slice(0, 15).map((t) => ({
        ticketNumber: t.ticketNumber,
        customerName: t.customerName,
        category: t.category,
        priority: t.priority,
        status: t.status,
        assignedStaffName: t.assignedStaffName || '',
        area: t.area || '',
        createdAt: t.createdAt,
      })),
    },
    appChannelsAndBanners: {
      channels: channels.map((c) => ({ name: c.name, labelBn: c.labelBn })),
      activeBannersCount: banners.filter((b) => b.isActive).length,
      banners: banners.filter((b) => b.isActive).map((b) => ({ titleBn: b.titleBn, subtitleBn: b.subtitleBn })),
      lockedServices: Object.entries(serviceStatuses || {})
        .filter(([, cfg]) => cfg && cfg.isActive === false)
        .map(([k, cfg]) => ({ service: k, title: cfg.title || k })),
    },
    noticesAndSchedules: {
      activePopupNotices: popupNotices
        .filter((p) => p.isActive)
        .map((p) => ({ title: p.title, priority: p.priority, audience: p.audience, message: p.message })),
      recentNotifications: pruneNotificationsLast30Days(notifications, 20).slice(0, 10).map((n) => ({
        titleBn: n.titleBn,
        bodyBn: n.bodyBn,
        timeBn: n.timeBn,
        type: n.type,
      })),
      sehriIftar: sehriNotif?.sehriIftarData || null,
    },
    usersAndUsage: {
      registeredUsersCount: registeredUsers.length,
      onlineRegisteredCount: usersUsageSummary.filter((u) => u.isOnline).length,
      users: usersUsageSummary,
    },
    recycleBinCount: recycleBinItems.length,
    appModulesGuide: [
      'হোম ড্যাশবোর্ড ও চ্যানেল ব্যালেন্স কার্ড',
      'মূল লেনদেন খাতা ও রসিদ প্রিন্ট',
      'আয়-ব্যয় পোর্টাল, মাসিক PDF রিপোর্ট, বেতন খাতা ও ইনভেন্টরি',
      'কুইক হিসাব ও মালিক শেয়ার লভ্যাংশ বণ্টন',
      'বিল ম্যানেজার প্রো (নেট বিল, ডিস বিল, নেট সংযোগ, বকেয়া বিল)',
      'স্টাফ কালেকশন, কোম্পানি পাওনা ও দৈনিক হাজিরা',
      'গ্রাহক সাপোর্ট টিকেট ও লাইভ ট্র্যাকিং',
      'সেহরি-ইফতার ও নামাজের সময়সূচী, জেলাভিত্তিক আবহাওয়া, পপআপ নোটিশ, গুগল ড্রাইভ ব্যাকআপ ও রিসাইকেল বিন',
    ],
  };

  if (isAdmin) {
    const visPresence = (presenceRecords || []).filter(
      (p) => p && (p.userType === 'visitor' || p.userType === 'unregistered' || p.role === 'visitor')
    );
    snapshot.adminOnlySecurityAndVisitors = {
      visitorPresenceTotal: visPresence.length,
      visitorOnlineNow: visPresence.filter((p) => isPresenceLive(p, nowMs)).length,
      recentAuditLogs: (auditLogs || [])
        .filter((a) => a && Number(a.time || 0) >= nowMs - 30 * 24 * 60 * 60 * 1000)
        .slice(0, 15)
        .map((a) => ({
        actionBn: a.actionBn || a.action,
        user: a.user,
        details: a.details,
      })),
    };
  }

  return snapshot;
}
