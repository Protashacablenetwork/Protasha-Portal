export type TransactionType = 'income' | 'expense';

export type PaymentMethod = string; // Supports 'নগদ', 'বিকাশ', 'রকেট', 'ব্যাংক', 'ক্যাশ' and custom admin-added channels (e.g. 'উপায়', 'সেলফিন', etc.)

export interface PaymentChannel {
  id: string;
  name: string;
  labelBn: string;
  labelEn: string;
  icon: string;
  imageUrl?: string;
  color: string;
  bg: string;
  border: string;
  isDefault?: boolean;
}

export interface Transaction {
  id: string;
  trxId: string;
  type: TransactionType;
  method: PaymentMethod;
  bankName?: string; // e.g. "ব্র্যাক ব্যাংক", "ইসলামী ব্যাংক", "ডাচ বাংলা ব্যাংক"
  amount: number;
  person: string;
  phone: string;
  date: string; // YYYY-MM-DD
  time: string; // e.g. "11:02 AM"
  note: string;
  category: string;
  source?: 'main' | 'ay-byay';
  isDeleted?: boolean;
  recordedBy?: string;
  recordedByGmail?: string;
  created: number;
}

export interface BannerAd {
  id: string;
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  badgeBn: string;
  badgeEn: string;
  imageUrl: string;
  linkUrl: string;
  isActive: boolean;
  priority: number;
}

export interface AuditLog {
  id: string;
  action: string;
  actionBn: string;
  user: string;
  details: string;
  time: number;
}

export interface NotificationItem {
  id: string;
  titleBn: string;
  titleEn: string;
  bodyBn: string;
  bodyEn: string;
  messageBn?: string;
  messageEn?: string;
  date?: string;
  timeBn: string;
  timeEn: string;
  timestamp?: number;
  createdAt?: number | string;
  type: 'offer' | 'cashback' | 'trx' | 'info' | 'weather' | 'alert';
  amount?: number;
  image?: string;
  isRead?: boolean;
  readBy?: string[];
  districtBn?: string;
  districtEn?: string;
  isPrayerAlert?: boolean;
  isFastingAlert?: boolean;
  isWeatherAlert?: boolean;
  isGlobal?: boolean;
  sehriIftarData?: {
    districtBn: string;
    districtEn: string;
    divisionBn?: string;
    dateStrBn: string;
    hijriDateBn: string;
    sehriEndBn: string;
    fajrBn: string;
    sunriseBn: string;
    iftarBn: string;
    fastDurationBn: string;
    slotType: 'daily_schedule' | 'sehri_reminder' | 'sehri_time' | 'iftar_reminder' | 'iftar_time';
    locationSource?: 'gps' | 'manual' | 'ip' | 'default';
  };
}

export interface FooterItem {
  bn: string;
  en: string;
  url: string;
  icon: string;
}

export interface FooterConfig {
  store: FooterItem;
  offer: FooterItem;
  help: FooterItem;
}

export type Language = 'bn' | 'en';

export type UserRole = 'admin' | 'sub-admin' | 'staff' | 'user' | 'visitor';

export type SubAdminPermissionKey =
  | 'transactions'
  | 'addTransactions'
  | 'ledger'
  | 'billManager'
  | 'ayByay'
  | 'quickHisab'
  | 'staffManager'
  | 'staffAttendance'
  | 'supportTickets';

export type SubAdminPermissions = Partial<Record<SubAdminPermissionKey, boolean>>;

export const SUB_ADMIN_PERMISSION_ITEMS: {
  key: SubAdminPermissionKey;
  labelBn: string;
  labelEn: string;
  descBn: string;
  descEn: string;
}[] = [
  {
    key: 'transactions',
    labelBn: 'লেনদেন ও চ্যানেল স্টেটমেন্ট (ভিউ)',
    labelEn: 'Transactions Statement (View)',
    descBn: 'সব লেনদেন সম্পূর্ণ দেখা যাবে (সাব-এডমিন সবসময় ভিউ করতে পারবেন)',
    descEn: 'View all transactions & channel statements (full view enabled)'
  },
  {
    key: 'addTransactions',
    labelBn: 'আয় / ব্যয় ডেটা এন্ট্রি',
    labelEn: 'Income/Expense Data Entry',
    descBn: 'নতুন লেনদেন এন্ট্রি এবং নিজ এন্ট্রি ৩০ মিনিটে এডিট/ডিলিট/স্থায়ী মুছে ফেলা',
    descEn: 'Add entries and edit/delete/permanently remove own entries within 30 mins'
  },
  {
    key: 'ledger',
    labelBn: 'হিসাব খাতা ও রিপোর্ট (ভিউ)',
    labelEn: 'Ledger & Reports (View)',
    descBn: 'বিস্তারিত হিসাব খাতা ও মাসিক রিপোর্ট দেখা (সাব-এডমিন সবসময় ভিউ করতে পারবেন)',
    descEn: 'View ledger & monthly reports (full view enabled)'
  },
  {
    key: 'billManager',
    labelBn: 'বিল ম্যানেজার প্রো (ভিউ)',
    labelEn: 'Bill Manager Pro (View)',
    descBn: 'গ্রাহক বিল ম্যানেজমেন্ট ও স্টেটমেন্ট দেখা (সাব-এডমিন সবসময় ভিউ করতে পারবেন)',
    descEn: 'Customer billing portal view (full view enabled)'
  },
  {
    key: 'ayByay',
    labelBn: 'দৈনিক আয়-ব্যয় পোর্টাল এন্ট্রি',
    labelEn: 'Daily Ay-Byay Data Entry',
    descBn: 'আয়-ব্যয়, ইনভেন্টরি ও বেতন এন্ট্রি (নিজ এন্ট্রি ৩০ মিনিটে এডিট/ডিলিট)',
    descEn: 'Add Ay-Byay, inventory & salary entries (own 30-min edit/delete)'
  },
  {
    key: 'quickHisab',
    labelBn: 'কুইক হিসাব ও মালিক এন্ট্রি',
    labelEn: 'Quick Hisab Owner Entry',
    descBn: 'নতুন মালিক এন্ট্রি করা (নিজ এন্ট্রি ৩০ মিনিটে এডিট/ডিলিট)',
    descEn: 'Add owners in Quick Hisab (edit/delete own within 30 mins)'
  },
  {
    key: 'staffManager',
    labelBn: 'স্টাফ কালেকশন ও কোম্পানি পাওনা এন্ট্রি',
    labelEn: 'Staff Dues & Collection Entry',
    descBn: 'স্টাফ/মালিক পাওনা ও কালেকশন এন্ট্রি (নিজ এন্ট্রি ৩০ মিনিটে এডিট/ডিলিট)',
    descEn: 'Add staff/owner collection entries (edit/delete own within 30 mins)'
  },
  {
    key: 'staffAttendance',
    labelBn: 'স্টাফ হাজিরা ও ছুটি এন্ট্রি',
    labelEn: 'Staff Attendance & Leave Entry',
    descBn: 'হাজিরা ও ছুটি এন্ট্রি (নিজ এন্ট্রি ৩০ মিনিটে এডিট/ডিলিট)',
    descEn: 'Record attendance & leaves (edit/delete own within 30 mins)'
  },
  {
    key: 'supportTickets',
    labelBn: 'গ্রাহক অভিযোগ ও সাপোর্ট এন্ট্রি',
    labelEn: 'Support Ticket Entry',
    descBn: 'নতুন টিকেট ও চ্যাট এন্ট্রি (নিজ এন্ট্রি ৩০ মিনিটে এডিট/ডিলিট)',
    descEn: 'Create tickets & replies (edit/delete own within 30 mins)'
  }
];

export const DEFAULT_SUB_ADMIN_PERMISSIONS: Record<SubAdminPermissionKey, boolean> = {
  transactions: true,
  addTransactions: true,
  ledger: true,
  billManager: true,
  ayByay: true,
  quickHisab: true,
  staffManager: true,
  staffAttendance: true,
  supportTickets: true
};

export interface AppUser {
  id: string;
  name: string;
  phone: string;
  gmail?: string;
  avatarUrl?: string;
  pin: string;
  role: UserRole;
  permissions?: SubAdminPermissions;
  createdAt: string;
  updatedAt?: string;
  status: 'active' | 'suspended';
  boundMethods?: ('phone' | 'gmail')[];
  recordedBy?: string;
}

export interface UserSession {
  id?: string;
  email?: string;
  role: UserRole;
  permissions?: SubAdminPermissions;
  name: string;
  phone: string;
  gmail?: string;
  avatarUrl?: string;
  virtualCardNumber?: string;
  accountType?: 'islamic' | 'general';
  profitPreference?: boolean;
  boundMethods?: ('phone' | 'gmail')[];
}

export interface StaffTransaction {
  id: string;
  staffId: string;
  type: 'due' | 'collection'; // 'due' = কোম্পানি পাওনা যোগ, 'collection' = স্টাফ কালেকশন জমা
  amount: number;
  date: string; // YYYY-MM-DD
  time: string; // e.g. "10:30 AM"
  userName?: string; // ইউজার আইডি (e.g. pcn42)
  customerName?: string; // নাম (e.g. মোঃ কাজল আলী)
  customerAddress?: string; // ঠিকানা (e.g. চর শিমুল চূড়া)
  reference?: string; // রেফারেন্স (e.g. বিল রসিদ / রেফারেন্স)
  note?: string;
  recordedBy?: string;
  created: number;
}

export interface StaffAccount {
  id: string;
  name: string;
  phone: string;
  role: string; // e.g. "লাইন টেকনিশিয়ান", "কালেকশন অফিসার", "বিল সংগ্রাহক"
  userCode?: string; // ইউজার কোড
  address?: string; // ঠিকানা
  reference?: string; // রেফারেন্স
  avatarUrl?: string;
  totalDue: number;        // মোট কোম্পানি পাওনা
  totalCollected: number;  // মোট সংগৃহীত / জমা
  remainingDue: number;    // অবশিষ্ট পাওনা (totalDue - totalCollected)
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  baseSalary?: number;
  isActive?: boolean;
  recordedBy?: string;
  transactions: StaffTransaction[];
}

export interface ServiceStatusConfig {
  isActive: boolean;
  title?: string;
  customMessage?: string;
  logoUrl?: string;
}

export interface QuickHisabOwner {
  id: string | number;
  name: string;
  shareUnits: number; // 1.0, 0.5, or custom number of shares
  phone?: string;     // মোবাইল নাম্বার
  address?: string;   // ঠিকানা
  avatarUrl?: string; // ছবি
  notes?: string;     // হিসাব মন্তব্য / বিবরণ
  isHalf?: boolean;
  recordedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type SupportTicketCategory =
  | 'line_cut'
  | 'onu_router'
  | 'slow_net'
  | 'dish_signal'
  | 'billing'
  | 'new_line'
  | 'other';

export type SupportTicketPriority = 'urgent' | 'high' | 'normal';

export type SupportTicketStatus = 'pending' | 'reviewing' | 'in_progress' | 'resolved';

export interface SupportTicketActivity {
  id: string;
  action: 'created' | 'status_changed' | 'assigned' | 'resolved' | 'edited';
  titleBn: string;
  titleEn: string;
  actorName: string;
  actorRole?: string;
  note?: string;
  status?: SupportTicketStatus;
  timestamp: string;
}

export interface SupportTicketMessage {
  id: string;
  ticketId: string;
  senderId?: string;
  senderName: string;
  senderRole?: 'admin' | 'sub-admin' | 'user' | 'visitor' | 'staff';
  text: string;
  type?: 'message' | 'system';
  createdAt: string;
}

export interface StaffSupportSession {
  staffId: string;
  name: string;
  phone: string;
  roleTitle: string;
  loggedInAt: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  customerName: string;
  customerPhone: string;
  customerCode?: string;
  area?: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  assignedStaffId?: string;
  assignedStaffName?: string;
  description?: string;
  resolutionNote?: string;
  createdBy?: string;
  createdById?: string;
  createdByPhone?: string;
  createdByRole?: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolvedByRole?: string | null;
  messageCount?: number;
  lastMessageText?: string | null;
  lastMessageBy?: string | null;
  lastMessageAt?: string | null;
  isPublicTrackingEnabled?: boolean;
  activityHistory?: SupportTicketActivity[];
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'leave' | 'half_day';

export type LeaveType = 'casual' | 'sick' | 'emergency' | 'unpaid' | 'none';

export interface StaffAttendanceRecord {
  id: string; // `${staffId}_${date}`
  staffId: string;
  staffName: string;
  staffRole?: string;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  status: AttendanceStatus;
  checkInTime?: string;
  leaveType?: LeaveType;
  note?: string;
  recordedBy?: string;
  createdAt?: string;
  updatedAt: string;
}

export type PopupNoticePriority = 'info' | 'important' | 'urgent' | 'policy';

export type PopupNoticeAudience = 'all' | 'users' | 'staff';

export interface PopupNotice {
  id: string;
  title: string;
  message: string;
  priority: PopupNoticePriority;
  audience: PopupNoticeAudience;
  consentLabel: string;
  requiresConsent: boolean;
  isActive: boolean;
  imageUrl?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PopupNoticeAcknowledgement {
  id: string;
  noticeId: string;
  userKey: string;
  userName: string;
  userPhone?: string;
  userRole?: string;
  consentText?: string;
  deviceLabel?: string;
  acknowledgedAt: string;
}

export type RecycleBinEntityType =
  | 'transaction'
  | 'ay_byay_tx'
  | 'staff'
  | 'staff_tx'
  | 'support_ticket'
  | 'attendance'
  | 'owner'
  | 'user'
  | 'banner'
  | 'channel'
  | 'popup_notice'
  | 'notification'
  | 'salary'
  | 'inventory_item'
  | 'inventory_log';

export interface RecycleBinItem {
  id: string;
  entityType: RecycleBinEntityType;
  originalId: string;
  title: string;
  subtitle?: string;
  amount?: number;
  deletedBy?: string;
  deletedByName?: string;
  deletedAt: string;
  created?: number;
  recordedBy?: string;
  payload: Record<string, any>;
}

export type IpAccessUserType = 'registered' | 'visitor' | 'unregistered';

export interface IpAccessLog {
  id: string;
  ip: string;
  userType: IpAccessUserType;
  role: string;
  userId?: string;
  userName: string;
  userPhone?: string;
  deviceId: string;
  deviceLabel: string;
  location?: string;
  isp?: string;
  currentScreen?: string;
  eventType: 'app_open' | 'login' | 'visitor_enter';
  sessionKey?: string;
  createdAt: string;
  updatedAt: string;
  timestamp: number;
}

export interface AppPresenceRecord {
  id: string;
  deviceId: string;
  deviceLabel: string;
  ip: string;
  location?: string;
  isRegistered: boolean;
  userType: IpAccessUserType;
  role: string;
  userId?: string;
  userName: string;
  userPhone?: string;
  currentScreen?: string;
  isOnline: boolean;
  startedAt: number;
  lastActiveAt: number;
  updatedAt: string;
}

export type SecurityThreatSeverity = 'critical' | 'high' | 'medium';

export type SecurityThreatType =
  | 'bot_detected'
  | 'honeypot_triggered'
  | 'brute_force_pin'
  | 'xss_injection'
  | 'sqli_nosql_injection'
  | 'path_traversal_probe'
  | 'rate_limit_flood'
  | 'automated_scanner'
  | 'blocked_ip_access';

export interface SecurityThreatLog {
  id: string;
  threatType: SecurityThreatType;
  severity: SecurityThreatSeverity;
  titleBn: string;
  titleEn: string;
  details: string;
  ip: string;
  deviceId: string;
  deviceLabel: string;
  userAgent?: string;
  target?: string;
  blocked: boolean;
  actionTaken: string;
  userName?: string;
  userPhone?: string;
  source: 'client' | 'server';
  createdAt: string;
  timestamp: number;
}

export interface SecurityBlocklistConfig {
  id: string;
  blockedIps: string[];
  blockedDeviceIds: string[];
  updatedAt: string;
  updatedBy?: string;
}

export type SystemLockTemplateId =
  | 'emergency_govt'
  | 'cyber_shield'
  | 'software_update'
  | 'minimal_luxury'
  | 'amber_warning'
  | 'emerald_safe'
  | 'crimson_alert';

export interface SystemLockConfig {
  isLocked: boolean;
  templateId: SystemLockTemplateId;
  badgeText: string;
  headlinePrefix: string;
  headlineHighlight: string;
  headlineSuffix: string;
  message: string;
  messageHighlight: string;
  showBoxes: boolean;
  leftBoxTitle: string;
  leftBoxSubtitle: string;
  rightBoxTitle: string;
  rightBoxSubtitle: string;
  footerTitle: string;
  footerSubtitle: string;
  supportPhone?: string;
  estimatedTime?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_SYSTEM_LOCK_CONFIG: SystemLockConfig = {
  isLocked: false,
  templateId: 'emergency_govt',
  badgeText: 'জরুরি বিজ্ঞপ্তি',
  headlinePrefix: 'সিস্টেম সাময়িকভাবে',
  headlineHighlight: 'বন্ধ',
  headlineSuffix: 'রয়েছে',
  message: 'নতুন সফটওয়্যার আপডেট এবং সিস্টেমের গতি ও নিরাপত্তা বৃদ্ধির জন্য {highlight} চলমান রয়েছে।',
  messageHighlight: 'সিস্টেম রক্ষণাবেক্ষণ কাজ',
  showBoxes: true,
  leftBoxTitle: 'সফটওয়্যার আপডেট',
  leftBoxSubtitle: 'নতুন ফিচার ও সিকিউরিটি আপগ্রেড',
  rightBoxTitle: 'প্রত্যাশা টিম',
  rightBoxSubtitle: 'বিষয়টি নিয়ে কাজ করছে',
  footerTitle: 'কাজ সম্পন্ন না হওয়া পর্যন্ত পুরো অ্যাপ সাময়িকভাবে বন্ধ থাকবে',
  footerSubtitle: 'সমাধান হলে আপনাদের জানানো হবে। অনুগ্রহ করে ধৈর্য ধরুন।',
  supportPhone: '01777877207',
  estimatedTime: 'শীঘ্রই চালু হবে',
  updatedAt: ''
};

export type PinResetStatus = 'pending' | 'verified' | 'completed' | 'expired' | 'cancelled';

export interface PinResetRequest {
  id: string;
  accountId: string;
  accountSource: 'users' | 'staff';
  userName: string;
  phone: string;
  role: UserRole;
  otpCode: string;
  status: PinResetStatus;
  attemptCount: number;
  wrongVerifyCount: number;
  deviceId: string;
  deviceLabel: string;
  ip: string;
  lastSentAt: number;
  cooldownUntil: number;
  expiresAt: number;
  verifiedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OtpDeviceBlock {
  id: string;
  deviceId: string;
  deviceLabel: string;
  ip: string;
  phone?: string | null;
  userName?: string | null;
  attemptsUsed: number;
  blockedUntil: number;
  isBlocked: boolean;
  reason?: string | null;
  updatedAt: string;
}

export type LoginTemplateId =
  | 'classic'
  | 'sunset_coral'
  | 'crimson_fitness'
  | 'sky_neumorphic'
  | 'blush_character'
  | 'cyan_wave'
  | 'pcn_telecom_red'
  | 'pcn_portal_showcase'
  | 'ice_frost_3d'
  | 'emerald_fintech'
  | 'midnight_glass'
  | 'royal_violet_split'
  | 'bengal_heritage'
  | 'fiber_aurora_router'
  | 'onu_prism_lounge'
  | 'crimson_ftth_core'
  | 'emerald_gpon_link'
  | 'solar_amber_mesh'
  | 'midnight_noc_hub';

export type LoginTemplateStartPage = 'auto' | 'welcome' | 'login';

export type LoginColorOverrideMode = 'solid' | 'gradient';

export interface LoginTemplateColorOverride {
  mode: LoginColorOverrideMode;
  primary: string;
  secondary: string;
  gradientAngle?: number;
}

export interface LoginTemplateLocaleCopy {
  brandTitle: string;
  brandSubtitle: string;
  portalBadge: string;
  welcomeBadge: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
  welcomeLoginBtn: string;
  welcomeRegisterBtn: string;
  loginTitle: string;
  loginSubtitle: string;
  phoneLabel: string;
  phonePlaceholder: string;
  pinLabel: string;
  loginBtn: string;
  resetPinLink: string;
  noAccountPrompt: string;
  goToRegisterLink: string;
  registerTitle: string;
  registerSubtitle: string;
  nameLabel: string;
  namePlaceholder: string;
  regPhoneLabel: string;
  regPhonePlaceholder: string;
  setPinLabel: string;
  confirmPinLabel: string;
  registerBtn: string;
  hasAccountPrompt: string;
  goToLoginLink: string;
  visitorBtn: string;
  noticeTag: string;
  noticeText: string;
  sidebarTagline: string;
  featureOne: string;
  featureTwo: string;
  copyright: string;
}

export interface LoginThemeConfig {
  templateId: LoginTemplateId;
  startPage: LoginTemplateStartPage;
  logoUrl: string;
  showNoticeBar: boolean;
  showFooterLinks: boolean;
  templateColors?: Partial<Record<LoginTemplateId, LoginTemplateColorOverride>>;
  copy: {
    bn: LoginTemplateLocaleCopy;
    en: LoginTemplateLocaleCopy;
  };
  updatedAt: string;
  updatedBy?: string;
}


