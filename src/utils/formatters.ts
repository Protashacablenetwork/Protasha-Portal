import { Language } from '../types';

export const BN_DIGITS: { [key: string]: string } = {
  '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪',
  '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯'
};

export const EN_DIGITS: { [key: string]: string } = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9'
};

export function toBengaliNumber(val: number | string): string {
  const str = String(val ?? '');
  return str.replace(/[0-9]/g, d => BN_DIGITS[d] || d);
}

export function toEnglishNumber(val: string): string {
  return String(val ?? '').replace(/[০-৯]/g, d => EN_DIGITS[d] || d);
}

export function getLocalYearMonth(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function getLocalDateString(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function formatCurrency(amount: number, lang: Language): string {
  const formatted = Math.abs(amount).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
  return `৳ ${formatted}`;
}

export function formatSignedCurrency(amount: number, lang: Language): string {
  const num = Number(amount) || 0;
  const formatted = Math.abs(num).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
  return num < 0 ? `-৳ ${formatted}` : `৳ ${formatted}`;
}

export function formatTime12Hour(timeStr: string, lang: Language): string {
  const raw = String(timeStr || '').trim();
  if (!raw) return '';

  // Normalize Bengali digits to ASCII before parsing
  const ascii = toEnglishNumber(raw).replace(/\s+/g, ' ').trim();

  // Already has AM / PM (case-insensitive)
  const ampmMatch = ascii.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = parseInt(ampmMatch[2], 10);
    const period = ampmMatch[3].toUpperCase();
    if (Number.isFinite(h) && Number.isFinite(m)) {
      if (h === 0) h = 12;
      else if (h > 12) h = h % 12 || 12;
      const formatted = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
      return lang === 'bn' ? toBengaliNumber(formatted) : formatted;
    }
  }

  // Handle 24-hour HH:mm or HH:mm:ss format
  const h24Match = ascii.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24Match) {
    const h24 = parseInt(h24Match[1], 10);
    const m = parseInt(h24Match[2], 10);
    if (Number.isFinite(h24) && Number.isFinite(m) && h24 >= 0 && h24 <= 24 && m >= 0 && m <= 59) {
      const normalizedH24 = h24 === 24 ? 0 : h24;
      const period = normalizedH24 >= 12 ? 'PM' : 'AM';
      const h12 = normalizedH24 % 12 || 12;
      const formatted = `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
      return lang === 'bn' ? toBengaliNumber(formatted) : formatted;
    }
  }

  return lang === 'bn' ? toBengaliNumber(raw) : raw;
}

export function formatTime12HourFromMs(input: number | Date | string, lang: Language): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const period = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const formatted = `${String(hours).padStart(2, '0')}:${minutes} ${period}`;
  return lang === 'bn' ? toBengaliNumber(formatted) : formatted;
}

export function formatDateTime12Hour(input: number | Date | string, lang: Language): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const dateStr = getLocalDateString(d);
  const timeStr = formatTime12HourFromMs(d, 'en');
  return formatTransactionDate(dateStr, timeStr, lang);
}

export function formatTransactionDate(dateStr: string, timeStr: string, lang: Language): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length < 3) return dateStr;
  
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parts[2];

  const monthsBn = [
    'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
    'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
  ];
  const monthsEn = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const formattedTime = formatTime12Hour(timeStr || '', lang);

  if (lang === 'bn') {
    const d = toBengaliNumber(parseInt(day, 10));
    const m = monthsBn[monthIdx] || '';
    return `${m} ${d}${formattedTime ? `, ${formattedTime}` : ''}`;
  }

  const d = parseInt(day, 10);
  const m = monthsEn[monthIdx] || '';
  return `${m} ${d}${formattedTime ? `, ${formattedTime}` : ''}`;
}

export function getGreeting(lang: Language): string {
  const hour = new Date().getHours();
  if (lang === 'bn') {
    if (hour >= 5 && hour < 12) return 'শুভ সকাল';
    if (hour >= 12 && hour < 17) return 'শুভ অপরাহ্ন';
    if (hour >= 17 && hour < 20) return 'শুভ সন্ধ্যা';
    return 'শুভ রাত্রি';
  }
  if (hour >= 5 && hour < 12) return 'Good Morning';
  if (hour >= 12 && hour < 17) return 'Good Afternoon';
  if (hour >= 17 && hour < 20) return 'Good Evening';
  return 'Good Night';
}

export const translations = {
  bn: {
    app_name: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক',
    app_tagline: 'স্মার্ট ক্যাবল নেটওয়ার্ক ও হিসাব খাতা',
    account_number: 'অ্যাকাউন্ট নাম্বার / মোবাইল',
    pin_number: 'পিন নাম্বার',
    pin_placeholder: '••••••',
    forgot_pin: 'পিন নাম্বার ভুলে গিয়েছেন? পিন রিসেট করুন',
    login_btn: 'লগ ইন',
    visitor_prompt: 'হিসাব দেখতে চান?',
    visitor_action: 'ভিজিটর হিসেবে প্রবেশ করুন',
    tap_to_check_balance: 'ব্যালেন্স জানতে ট্যাপ করুন',
    tap_to_hide_balance: 'ট্যাপ করে ব্যালেন্স লুকান',
    all_transactions: 'সব লেনদেন',
    transactions: 'লেনদেন',
    services: 'সার্ভিস সমূহ',
    quick_channels: 'পেমেন্ট চ্যানেল ব্যালেন্স',
    in_btn: 'ইন',
    out_btn: 'আউট',
    all_btn: 'সব',
    income_entry: 'জমা এন্ট্রি',
    expense_entry: 'খরচ এন্ট্রি',
    add_customer: 'গ্রাহক যুক্ত',
    packages: 'ক্যাবল প্যাকেজ',
    bill_collection: 'বিল কালেকশন',
    channel_bill: 'চ্যানেল বিল পে',
    accounting_book: 'হিসাব খাতা',
    qr_payment: 'মার্চেন্ট পে',
    search_placeholder: 'নাম, মোবাইল বা লেনদেন আইডি খুঁজুন...',
    no_data: 'কোনো লেনদেন পাওয়া যায়নি',
    account_no: 'অ্যাকাউন্ট নং',
    amount: 'পরিমাণ',
    trx_id: 'ট্রানজেকশন আইডি',
    date_time: 'দিন ও সময়',
    call_btn: 'কল',
    sms_btn: 'এসএমএস',
    share_btn: 'শেয়ার করুন',
    receipt_btn: 'রশিদ দেখুন',
    edit_btn: 'এডিট',
    delete_btn: 'মুছুন',
    home: 'হোম',
    contacts: 'গ্রাহক তালিকা',
    my_account: 'আমার অ্যাকাউন্ট',
    settings: 'সেটিংস',
    dark_mode: 'ডার্ক মোড',
    virtual_card: 'ভার্চুয়াল কার্ড নম্বর',
    general: 'সাধারণ',
    language: 'ভাষা',
    account_type: 'অ্যাকাউন্টের ধরন',
    islamic: 'ইসলামিক',
    regular: 'সাধারণ',
    want_profit: 'মুনাফা পেতে চাই',
    yes: 'হ্যাঁ',
    no: 'না',
    change_pin: 'পিন পরিবর্তন',
    recycle_bin: 'রিসাইকেল বিন',
    audit_log: 'অডিট লগ',
    customize_footer: 'লগইন ফুটার কাস্টমাইজ',
    logout: 'লগআউট',
    new_income_title: 'নতুন জমা / বিল কালেকশন',
    new_expense_title: 'নতুন খরচ এন্ট্রি',
    save_btn: 'সংরক্ষণ করুন',
    cancel_btn: 'বাতিল',
    date: 'তারিখ',
    method: 'মাধ্যম',
    amount_tk: 'টাকার পরিমাণ (৳)',
    person_name: 'গ্রাহক / ব্যক্তির নাম',
    phone_label: 'মোবাইল নম্বর',
    note: 'বিবরণ / মন্তব্য',
    scan_qr: 'কিউআর স্ক্যান করুন',
    my_qr: 'আমার কিউআর কোড',
    scan_info: 'যেকোনো কিউআর কোড স্ক্যান করে দ্রুত বিল সংগ্রহ বা ট্রান্সফার করুন',
    notifications: 'নোটিফিকেশন'
  },
  en: {
    app_name: 'Protasha Cable Network',
    app_tagline: 'Smart Cable Network & Ledger',
    account_number: 'Account Number / Mobile',
    pin_number: 'PIN Number',
    pin_placeholder: '••••••',
    forgot_pin: 'Forgot PIN? Reset PIN',
    login_btn: 'Log In',
    visitor_prompt: 'Want to view records?',
    visitor_action: 'Enter as Visitor',
    tap_to_check_balance: 'Tap to check balance',
    tap_to_hide_balance: 'Tap to hide balance',
    all_transactions: 'All Transactions',
    transactions: 'Transactions',
    services: 'All Services',
    quick_channels: 'Channel Balances',
    in_btn: 'In',
    out_btn: 'Out',
    all_btn: 'All',
    income_entry: 'Income Entry',
    expense_entry: 'Expense Entry',
    add_customer: 'Add Customer',
    packages: 'Cable Packages',
    bill_collection: 'Bill Collection',
    channel_bill: 'Channel Bills',
    accounting_book: 'General Ledger',
    qr_payment: 'Merchant Pay',
    search_placeholder: 'Search name, mobile or Trx ID...',
    no_data: 'No transactions found',
    account_no: 'Account No',
    amount: 'Amount',
    trx_id: 'Transaction ID',
    date_time: 'Date & Time',
    call_btn: 'Call',
    sms_btn: 'SMS',
    share_btn: 'Share',
    receipt_btn: 'View Receipt',
    edit_btn: 'Edit',
    delete_btn: 'Delete',
    home: 'Home',
    contacts: 'Customers',
    my_account: 'My Account',
    settings: 'Settings',
    dark_mode: 'Dark Mode',
    virtual_card: 'Virtual Card Number',
    general: 'General',
    language: 'Language',
    account_type: 'Account Type',
    islamic: 'Islamic',
    regular: 'General',
    want_profit: 'Opt for Profit',
    yes: 'Yes',
    no: 'No',
    change_pin: 'Change PIN',
    recycle_bin: 'Recycle Bin',
    audit_log: 'Audit Log',
    customize_footer: 'Customize Login Footer',
    logout: 'Logout',
    new_income_title: 'New Income / Bill Collection',
    new_expense_title: 'New Expense Entry',
    save_btn: 'Save Record',
    cancel_btn: 'Cancel',
    date: 'Date',
    method: 'Method',
    amount_tk: 'Amount (৳)',
    person_name: 'Customer / Person Name',
    phone_label: 'Mobile Number',
    note: 'Description / Note',
    scan_qr: 'Scan QR Code',
    my_qr: 'My QR Code',
    scan_info: 'Scan customer QR or display your collection barcode',
    notifications: 'Notifications'
  }
};


export function formatPercentage(num: number, lang: Language, decimals: number = 2): string {
  const str = num.toFixed(decimals);
  if (lang === 'bn') {
    return toBengaliNumber(str);
  }
  return str;
}
