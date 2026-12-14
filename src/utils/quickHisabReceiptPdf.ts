import { jsPDF } from 'jspdf';
import { Language, QuickHisabOwner } from '../types';
import { formatCurrency, formatSignedCurrency, toBengaliNumber } from './formatters';
import { getMonthBengaliName } from '../portals/ayByay/data/categories';
import { OwnerDividendBreakdown, OwnersDividendLedgerResult } from './ownerDueSync';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const raw = String(text || '');
  if (ctx.measureText(raw).width <= maxWidth) return raw;
  let trimmed = raw;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

export interface QuickHisabSummaryInfo {
  totalIncome: number;
  totalExpense: number;
  staffSalary: number;
  otherExpense: number;
  netProfit: number;
}

export interface OwnerReceiptPdfParams {
  breakdown: OwnerDividendBreakdown;
  ownerIndex: number;
  ledger: OwnersDividendLedgerResult;
  summary: QuickHisabSummaryInfo;
  selectedMonth: string;
  cashReserveNote?: string;
  receiptNo: string;
  lang: Language;
}

export interface MasterReceiptPdfParams {
  owners: QuickHisabOwner[];
  ledger: OwnersDividendLedgerResult;
  summary: QuickHisabSummaryInfo;
  selectedMonth: string;
  cashReserveNote?: string;
  receiptNo: string;
  lang: Language;
}

const FONT_STACK = "'Hind Siliguri', 'Noto Sans Bengali', 'Plus Jakarta Sans', system-ui, sans-serif";

/**
 * Generates an official A4 Bengali PDF Dividend/Loss Receipt for an individual owner.
 */
export async function generateOwnerDividendReceiptPdf({
  breakdown,
  ownerIndex,
  ledger,
  summary,
  selectedMonth,
  cashReserveNote,
  receiptNo,
  lang
}: OwnerReceiptPdfParams): Promise<boolean> {
  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {}

  const isBn = lang === 'bn';
  const W = 1240;
  const H = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  const {
    owner,
    shareUnits,
    sharePercentage,
    isHalf,
    grossShare,
    signedShareAmount,
    isAlsoStaff,
    staffRoles,
    monthlySalaryPayableBeforeDeduction,
    deductedFromSalary,
    remainingSalaryPayable,
    dueAfterSalaryDeduction,
    applicableCompanyDue,
    deductedAmount,
    netPayable,
    unpaidDueAfterDividend
  } = breakdown;
  const { totalShareUnits, effectiveCashReserve, distributableProfit, isLoss } = ledger;
  const hasProfitToShare = !isLoss && distributableProfit > 0;
  const monthLabel = isBn ? getMonthBengaliName(selectedMonth) : selectedMonth;

  // White A4 background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Outer Frame
  ctx.strokeStyle = isLoss ? '#fecdd3' : hasProfitToShare ? '#a7f3d0' : '#cbd5e1';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, 44, 44, W - 88, H - 88, 28);
  ctx.stroke();

  // Header Banner (Green for profit, Crimson for loss, Slate for zero/reserved)
  const grad = ctx.createLinearGradient(44, 44, W - 44, 270);
  if (isLoss) {
    grad.addColorStop(0, '#881337');
    grad.addColorStop(0.55, '#be123c');
    grad.addColorStop(1, '#9f1239');
  } else if (hasProfitToShare) {
    grad.addColorStop(0, '#064e3b');
    grad.addColorStop(0.55, '#047857');
    grad.addColorStop(1, '#0f766e');
  } else {
    grad.addColorStop(0, '#1e293b');
    grad.addColorStop(1, '#334155');
  }
  ctx.fillStyle = grad;
  drawRoundedRect(ctx, 44, 44, W - 88, 224, 28);
  ctx.fill();

  // Header Texts
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 40px ${FONT_STACK}`;
  ctx.fillText(isBn ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক' : 'Protasha Cable Network', 88, 114);

  ctx.fillStyle = isLoss ? '#ffe4e6' : hasProfitToShare ? '#d1fae5' : '#e2e8f0';
  ctx.font = `600 21px ${FONT_STACK}`;
  ctx.fillText(
    isBn
      ? 'দত্তপাড়া আনন্দ বাজার (টানা ব্রীজ), হাজী আবেদ আলী মার্কেট, ইসলামপুর, জামালপুর'
      : 'Dattapara Ananda Bazar, Islampur, Jamalpur · Helpline: 01777877207',
    88,
    152
  );
  ctx.fillText(isBn ? 'হেল্পলাইন: ০১৭৭৭-৮৭৭২০৭' : 'Smart Dividend & Profit Accounting Voucher', 88, 184);

  // Status Tag inside header right
  const badgeText = isLoss
    ? isBn ? 'লস / ঘাটতি বিবরণী' : 'LOSS STATEMENT'
    : hasProfitToShare
    ? isBn ? 'লাভ বণ্টন রশিদ' : 'PROFIT DIVIDEND RECEIPT'
    : isBn ? 'ক্যাশ সংরক্ষণ রশিদ' : 'RESERVE STATEMENT';
  ctx.font = `700 20px ${FONT_STACK}`;
  const badgeW = Math.max(240, ctx.measureText(badgeText).width + 48);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  drawRoundedRect(ctx, W - 88 - badgeW, 76, badgeW, 48, 14);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, W - 88 - badgeW / 2, 108);

  ctx.font = `600 20px ${FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${isBn ? 'রশিদ নং' : 'Receipt'}: #${receiptNo}`, W - 88, 160);
  ctx.fillText(`${isBn ? 'হিসাবের মাস' : 'Month'}: ${monthLabel}`, W - 88, 194);
  ctx.fillText(
    `${isBn ? 'তারিখ' : 'Date'}: ${new Date().toLocaleDateString(isBn ? 'bn-BD' : 'en-GB')}`,
    W - 88,
    228
  );
  ctx.textAlign = 'left';

  // Owner Profile Card
  let y = 304;
  ctx.fillStyle = '#f8fafc';
  drawRoundedRect(ctx, 84, y, W - 168, 178, 22);
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Owner Index Circle
  ctx.fillStyle = isLoss ? '#e11d48' : hasProfitToShare ? '#059669' : '#334155';
  drawRoundedRect(ctx, 114, y + 34, 92, 92, 22);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 34px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(isBn ? toBengaliNumber(ownerIndex + 1) : String(ownerIndex + 1), 160, y + 92);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 34px ${FONT_STACK}`;
  ctx.fillText(fitText(ctx, owner.name, 520), 232, y + 66);

  if (isAlsoStaff) {
    const dualTag = isBn ? 'মালিক ও স্টাফ (একই ব্যক্তি)' : 'Owner & Staff';
    ctx.font = `700 17px ${FONT_STACK}`;
    const tagW = ctx.measureText(dualTag).width + 26;
    const tagX = Math.min(W - 110 - tagW, 246 + Math.min(520, ctx.measureText(fitText(ctx, owner.name, 520)).width));
    ctx.fillStyle = '#e0e7ff';
    drawRoundedRect(ctx, tagX, y + 38, tagW, 34, 10);
    ctx.fill();
    ctx.fillStyle = '#3730a3';
    ctx.textAlign = 'center';
    ctx.fillText(dualTag, tagX + tagW / 2, y + 61);
    ctx.textAlign = 'left';
  }

  ctx.fillStyle = isHalf ? '#b45309' : '#4338ca';
  ctx.font = `700 23px ${FONT_STACK}`;
  const shareLabel = isHalf
    ? isBn
      ? `অর্ধেক মালিক (${toBengaliNumber(shareUnits)} / ${toBengaliNumber(totalShareUnits)} অংশ) · ${sharePercentage.toFixed(2)}%`
      : `Half Owner (${shareUnits} / ${totalShareUnits} Share) · ${sharePercentage.toFixed(2)}%`
    : isBn
    ? `পূর্ণ মালিক (${toBengaliNumber(shareUnits)} / ${toBengaliNumber(totalShareUnits)} অংশ) · ${sharePercentage.toFixed(2)}%`
    : `Full Owner (${shareUnits} / ${totalShareUnits} Share) · ${sharePercentage.toFixed(2)}%`;
  ctx.fillText(fitText(ctx, isAlsoStaff ? `${shareLabel} · ${staffRoles[0] || (isBn ? 'স্টাফ' : 'Staff')}` : shareLabel, 850), 232, y + 106);

  ctx.fillStyle = '#475569';
  ctx.font = `500 21px ${FONT_STACK}`;
  const contactLine = [
    owner.phone ? `${isBn ? 'মোবাইল' : 'Phone'}: ${owner.phone}` : '',
    owner.address ? `${isBn ? 'ঠিকানা' : 'Address'}: ${owner.address}` : '',
    isAlsoStaff ? `${isBn ? 'বেতন' : 'Salary'}: ${formatCurrency(monthlySalaryPayableBeforeDeduction, lang)}` : ''
  ]
    .filter(Boolean)
    .join('   ·   ');
  ctx.fillText(fitText(ctx, contactLine || (isBn ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক অংশীদার' : 'Company Partner'), 850), 232, y + 144);

  // Breakdown Rows Box
  y += 210;
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 25px ${FONT_STACK}`;
  ctx.fillText(
    isBn ? 'বিস্তারিত আয়-ব্যয়, ক্যাশ রিজার্ভ ও লভ্যাংশ হিসাব' : 'Detailed Profit/Loss & Share Breakdown',
    88,
    y
  );

  y += 22;
  const rows: { label: string; value: string; color: string; bg?: string; bold?: boolean }[] = [
    {
      label: isBn ? `কোম্পানির মোট আয় (${monthLabel})` : `Company Total Income (${monthLabel})`,
      value: formatCurrency(summary.totalIncome, lang),
      color: '#047857'
    },
    {
      label: isBn
        ? `কোম্পানির মোট ব্যয় (বেতন ${formatCurrency(summary.staffSalary, lang)} + অন্যান্য ${formatCurrency(summary.otherExpense, lang)})`
        : `Company Total Expense (Salary + Others)`,
      value: `- ${formatCurrency(summary.totalExpense, lang)}`,
      color: '#be123c'
    },
    {
      label:
        summary.netProfit < 0
          ? isBn
            ? 'কোম্পানির নিট লস / ঘাটতি (ব্যয় বেশি)'
            : 'Company Net Loss / Deficit'
          : isBn
          ? 'কোম্পানির মোট নিট লাভ'
          : 'Company Net Profit',
      value: formatSignedCurrency(summary.netProfit, lang),
      color: summary.netProfit < 0 ? '#dc2626' : '#059669',
      bg: summary.netProfit < 0 ? '#fff1f2' : '#ecfdf5',
      bold: true
    }
  ];

  if (effectiveCashReserve > 0) {
    rows.push({
      label: isBn
        ? `(-) এডমিন ক্যাশ রিজার্ভ / হাতে রাখা টাকা${cashReserveNote ? ` (${cashReserveNote})` : ''}`
        : `(-) Admin Cash Reserve${cashReserveNote ? ` (${cashReserveNote})` : ''}`,
      value: `- ${formatCurrency(effectiveCashReserve, lang)}`,
      color: '#b45309',
      bg: '#fffbeb'
    });
    rows.push({
      label: isBn
        ? `(=) মালিকদের মাঝে বণ্টনযোগ্য নিট তহবিল (${toBengaliNumber(totalShareUnits)} অংশে)`
        : `(=) Distributable Profit Pool (${totalShareUnits} Shares)`,
      value: formatCurrency(distributableProfit, lang),
      color: '#047857',
      bold: true
    });
  }

  rows.push({
    label: isLoss
      ? isBn
        ? `মালিকের আনুপাতিক লস / ঘাটতি অংশ (${toBengaliNumber(shareUnits)}/${toBengaliNumber(totalShareUnits)})`
        : `Owner Proportional Loss Share (${shareUnits}/${totalShareUnits})`
      : isBn
      ? `মালিকের মোট লভ্যাংশ (${toBengaliNumber(shareUnits)}/${toBengaliNumber(totalShareUnits)} অংশ)`
      : `Owner Gross Dividend (${shareUnits}/${totalShareUnits} Share)`,
    value: isLoss ? formatSignedCurrency(signedShareAmount, lang) : formatCurrency(grossShare, lang),
    color: isLoss ? '#dc2626' : '#059669',
    bold: true
  });

  if (applicableCompanyDue > 0 || deductedFromSalary > 0 || deductedAmount > 0 || isAlsoStaff) {
    rows.push({
      label: isBn ? `মালিকের নিকট কোম্পানি পাওনা (${monthLabel} মাস)` : `Company Due (${monthLabel})`,
      value: formatCurrency(applicableCompanyDue, lang),
      color: '#be123c'
    });
    if (isAlsoStaff) {
      rows.push({
        label: isBn
          ? `১ম ধাপ: (-) স্টাফ বেতন থেকে পাওনা কর্তন (বাকি বেতন: ${formatCurrency(remainingSalaryPayable, lang)})`
          : `Step 1: (-) Deducted from Salary (Rem: ${formatCurrency(remainingSalaryPayable, lang)})`,
        value: deductedFromSalary > 0 ? `- ${formatCurrency(deductedFromSalary, lang)}` : formatCurrency(0, lang),
        color: '#4338ca',
        bg: '#eef2ff'
      });
      rows.push({
        label: isBn ? '(=) বেতন কর্তনের পর অবশিষ্ট কোম্পানি পাওনা' : '(=) Remaining Due After Salary Deduction',
        value: formatCurrency(dueAfterSalaryDeduction, lang),
        color: '#334155'
      });
    }
    rows.push({
      label: isBn
        ? `${isAlsoStaff ? '২য় ধাপ: ' : ''}(-) মালিকের লভ্যাংশ থেকে কোম্পানি পাওনা কর্তন`
        : `${isAlsoStaff ? 'Step 2: ' : ''}(-) Deducted from Owner Dividend`,
      value: deductedAmount > 0 ? `- ${formatCurrency(deductedAmount, lang)}` : formatCurrency(0, lang),
      color: '#b45309'
    });
  }

  const rowH = rows.length >= 9 ? 58 : 66;
  const tableH = rows.length * rowH;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 84, y, W - 168, tableH, 20);
  ctx.stroke();

  rows.forEach((r, idx) => {
    const ry = y + idx * rowH;
    if (r.bg) {
      ctx.fillStyle = r.bg;
      ctx.fillRect(86, ry + 1, W - 172, rowH - 2);
    }
    if (idx > 0) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(84, ry);
      ctx.lineTo(W - 84, ry);
      ctx.stroke();
    }
    ctx.fillStyle = '#1e293b';
    ctx.font = `${r.bold ? 700 : 500} 22px ${FONT_STACK}`;
    ctx.fillText(fitText(ctx, r.label, 740), 110, ry + 42);

    ctx.fillStyle = r.color;
    ctx.font = `700 24px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillText(r.value, W - 110, ry + 42);
    ctx.textAlign = 'left';
  });

  // Final Net Payable Highlight Card
  y += tableH + 34;
  ctx.fillStyle = isLoss ? '#fff1f2' : hasProfitToShare ? '#ecfdf5' : '#f8fafc';
  drawRoundedRect(ctx, 84, y, W - 168, 134, 24);
  ctx.fill();
  ctx.strokeStyle = isLoss ? '#fda4af' : hasProfitToShare ? '#6ee7b7' : '#cbd5e1';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = isLoss ? '#9f1239' : hasProfitToShare ? '#065f46' : '#334155';
  ctx.font = `700 25px ${FONT_STACK}`;
  ctx.fillText(
    isLoss
      ? isBn ? 'চূড়ান্ত বণ্টনযোগ্য লভ্যাংশ (লস থাকায় শূন্য)' : 'Final Dividend Payable (Loss Month)'
      : isBn ? 'চূড়ান্ত প্রাপ্য নিট লভ্যাংশ (হাতে প্রদেয়)' : 'Final Net Dividend Payable',
    114,
    y + 52
  );

  ctx.fillStyle = '#64748b';
  ctx.font = `500 20px ${FONT_STACK}`;
  const subSummary = isLoss
    ? isBn
      ? `আয়ের তুলনায় ব্যয় বেশি থাকায় এই মাসে ${formatSignedCurrency(signedShareAmount, lang)} ঘাটতি হিসাব হয়েছে`
      : `Deficit of ${formatSignedCurrency(signedShareAmount, lang)} recorded for this share`
    : unpaidDueAfterDividend > 0
    ? isBn
      ? `পাওনা কর্তনের পর অবশিষ্ট বকেয়া: ${formatCurrency(unpaidDueAfterDividend, lang)}`
      : `Remaining due after deduction: ${formatCurrency(unpaidDueAfterDividend, lang)}`
    : isAlsoStaff && deductedFromSalary > 0
    ? isBn
      ? `বেতন থেকে ${formatCurrency(deductedFromSalary, lang)} সমন্বয় · অবশিষ্ট প্রদেয় বেতন: ${formatCurrency(remainingSalaryPayable, lang)}`
      : `Salary deducted: ${formatCurrency(deductedFromSalary, lang)} · Remaining salary: ${formatCurrency(remainingSalaryPayable, lang)}`
    : isBn
    ? `সর্বমোট ${toBengaliNumber(totalShareUnits)} অংশের অনুপাতে স্বয়ংক্রিয়ভাবে নির্ধারিত`
    : `Auto-calculated across ${totalShareUnits} total shares`;
  ctx.fillText(fitText(ctx, subSummary, 680), 114, y + 94);

  ctx.fillStyle = isLoss ? '#dc2626' : hasProfitToShare ? '#059669' : '#0f172a';
  ctx.font = `800 44px ${FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.fillText(formatCurrency(netPayable, lang), W - 114, y + 82);
  ctx.textAlign = 'left';

  // Signatures
  const sigY = H - 185;
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(110, sigY);
  ctx.lineTo(390, sigY);
  ctx.moveTo(W - 390, sigY);
  ctx.lineTo(W - 110, sigY);
  ctx.stroke();

  ctx.fillStyle = '#334155';
  ctx.font = `700 21px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(isBn ? 'মালিক / অংশীদারের স্বাক্ষর' : 'Owner / Partner Signature', 250, sigY + 34);
  ctx.fillText(isBn ? 'অ্যাডমিন / ক্যাশিয়ারের স্বাক্ষর' : 'Admin / Cashier Signature', W - 250, sigY + 34);

  ctx.fillStyle = '#94a3b8';
  ctx.font = `500 17px ${FONT_STACK}`;
  ctx.fillText(
    isBn
      ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক স্মার্ট অ্যাকাউন্টিং সিস্টেম দ্বারা প্রস্তুতকৃত'
      : 'Generated by Protasha Cable Network Smart Accounting System',
    W / 2,
    H - 76
  );

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const imgData = canvas.toDataURL('image/png', 1.0);
  pdf.addImage(imgData, 'PNG', 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
  const safeName = (owner.name || 'owner').replace(/[^a-zA-Z0-9\u0980-\u09FF_-]+/g, '_');
  pdf.save(`Dividend_Receipt_${safeName}_${selectedMonth}.pdf`);
  return true;
}

/**
 * Generates an official multi-page A4 Bengali PDF Master Distribution Sheet for all 12.5 share owners.
 */
export async function generateAllOwnersMasterReceiptPdf({
  owners,
  ledger,
  summary,
  selectedMonth,
  cashReserveNote,
  receiptNo,
  lang
}: MasterReceiptPdfParams): Promise<boolean> {
  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {}

  const isBn = lang === 'bn';
  const W = 1240;
  const H = 1754;
  const {
    totalShareUnits,
    byOwnerId,
    effectiveCashReserve,
    distributableProfit,
    isLoss,
    totalGrossDividend,
    totalDeductedFromSalary,
    totalDeductedFromDividend,
    totalNetPayableAfterDeduction
  } = ledger;
  const hasProfitToShare = !isLoss && distributableProfit > 0;
  const monthLabel = isBn ? getMonthBengaliName(selectedMonth) : selectedMonth;

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();

  const ROWS_FIRST_PAGE = 14;
  const ROWS_NEXT_PAGE = 20;

  const chunks: QuickHisabOwner[][] = [];
  if (owners.length <= ROWS_FIRST_PAGE) {
    chunks.push(owners);
  } else {
    chunks.push(owners.slice(0, ROWS_FIRST_PAGE));
    for (let i = ROWS_FIRST_PAGE; i < owners.length; i += ROWS_NEXT_PAGE) {
      chunks.push(owners.slice(i, i + ROWS_NEXT_PAGE));
    }
  }

  const drawPageHeader = (ctx: CanvasRenderingContext2D, pageNum: number, totalPages: number) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = isLoss ? '#fecdd3' : hasProfitToShare ? '#a7f3d0' : '#cbd5e1';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, 40, 40, W - 80, H - 80, 26);
    ctx.stroke();

    const grad = ctx.createLinearGradient(40, 40, W - 40, 210);
    if (isLoss) {
      grad.addColorStop(0, '#881337');
      grad.addColorStop(1, '#be123c');
    } else if (hasProfitToShare) {
      grad.addColorStop(0, '#064e3b');
      grad.addColorStop(1, '#047857');
    } else {
      grad.addColorStop(0, '#1e293b');
      grad.addColorStop(1, '#334155');
    }
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, 40, 40, W - 80, 165, 26);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 34px ${FONT_STACK}`;
    ctx.fillText(isBn ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক' : 'Protasha Cable Network', 76, 102);

    ctx.fillStyle = isLoss ? '#ffe4e6' : hasProfitToShare ? '#d1fae5' : '#e2e8f0';
    ctx.font = `600 21px ${FONT_STACK}`;
    ctx.fillText(
      isBn
        ? `মালিকদের মাসিক লভ্যাংশ বণ্টন ও হিসাব শীট (${toBengaliNumber(totalShareUnits)} অংশ)`
        : `Owners Monthly Distribution Sheet (${totalShareUnits} Shares)`,
      76,
      142
    );
    ctx.font = `500 18px ${FONT_STACK}`;
    ctx.fillText(
      isBn
        ? `হিসাবের মাস: ${monthLabel}   ·   মোট মালিক: ${toBengaliNumber(owners.length)} জন`
        : `Month: ${monthLabel} · Total Owners: ${owners.length}`,
      76,
      174
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 20px ${FONT_STACK}`;
    ctx.fillText(`#${receiptNo}`, W - 76, 102);
    ctx.font = `500 18px ${FONT_STACK}`;
    ctx.fillText(
      isBn
        ? `পৃষ্ঠা ${toBengaliNumber(pageNum)} / ${toBengaliNumber(totalPages)}`
        : `Page ${pageNum} / ${totalPages}`,
      W - 76,
      138
    );
    ctx.fillText(new Date().toLocaleDateString(isBn ? 'bn-BD' : 'en-GB'), W - 76, 170);
    ctx.textAlign = 'left';
  };

  let globalIndex = 0;

  chunks.forEach((chunk, pageIdx) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    drawPageHeader(ctx, pageIdx + 1, chunks.length);

    let y = 228;

    // Summary boxes on Page 1
    if (pageIdx === 0) {
      const boxW = (W - 152 - 36) / 4;
      const cards = [
        {
          label: isBn ? 'মোট আয়' : 'Total Income',
          val: formatCurrency(summary.totalIncome, lang),
          color: '#059669',
          bg: '#ecfdf5',
          border: '#a7f3d0'
        },
        {
          label: isBn ? 'মোট ব্যয়' : 'Total Expense',
          val: formatCurrency(summary.totalExpense, lang),
          color: '#dc2626',
          bg: '#fff1f2',
          border: '#fecdd3'
        },
        {
          label: summary.netProfit < 0 ? (isBn ? 'নিট লস / ঘাটতি' : 'Net Loss') : (isBn ? 'মোট নিট লাভ' : 'Net Profit'),
          val: formatSignedCurrency(summary.netProfit, lang),
          color: summary.netProfit < 0 ? '#dc2626' : '#059669',
          bg: summary.netProfit < 0 ? '#fff1f2' : '#ecfdf5',
          border: summary.netProfit < 0 ? '#fda4af' : '#6ee7b7'
        },
        {
          label: isBn ? 'বণ্টনযোগ্য তহবিল' : 'Distributable',
          val: formatCurrency(distributableProfit, lang),
          color: hasProfitToShare ? '#047857' : '#334155',
          bg: '#f8fafc',
          border: '#cbd5e1'
        }
      ];

      cards.forEach((c, idx) => {
        const cx = 76 + idx * (boxW + 12);
        ctx.fillStyle = c.bg;
        drawRoundedRect(ctx, cx, y, boxW, 96, 16);
        ctx.fill();
        ctx.strokeStyle = c.border;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#475569';
        ctx.font = `600 18px ${FONT_STACK}`;
        ctx.fillText(c.label, cx + 16, y + 34);
        ctx.fillStyle = c.color;
        ctx.font = `800 24px ${FONT_STACK}`;
        ctx.fillText(fitText(ctx, c.val, boxW - 28), cx + 16, y + 72);
      });

      y += 112;

      if (effectiveCashReserve > 0) {
        ctx.fillStyle = '#fffbeb';
        drawRoundedRect(ctx, 76, y, W - 152, 46, 12);
        ctx.fill();
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#92400e';
        ctx.font = `700 18px ${FONT_STACK}`;
        ctx.fillText(
          isBn
            ? `এডমিন ক্যাশ রিজার্ভ (হাতে রাখা): -${formatCurrency(effectiveCashReserve, lang)}${cashReserveNote ? ` (${cashReserveNote})` : ''} · অবশিষ্ট ${formatCurrency(distributableProfit, lang)} মোট ${toBengaliNumber(totalShareUnits)} অংশে বণ্টিত`
            : `Admin Cash Reserve: -${formatCurrency(effectiveCashReserve, lang)} · Distributing ${formatCurrency(distributableProfit, lang)} across ${totalShareUnits} shares`,
          94,
          y + 29
        );
        y += 62;
      }
    }

    // Table header
    const colX = [76, 134, 476, 650, 845, 1005, W - 76];
    const headerH = 52;
    ctx.fillStyle = '#0f172a';
    drawRoundedRect(ctx, 76, y, W - 152, headerH, 12);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 18px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText(isBn ? 'নং' : '#', (colX[0] + colX[1]) / 2, y + 32);
    ctx.textAlign = 'left';
    ctx.fillText(isBn ? 'মালিকের নাম ও মোবাইল' : 'Owner Name & Phone', colX[1] + 12, y + 32);
    ctx.textAlign = 'center';
    ctx.fillText(isBn ? 'অংশ (%)' : 'Share (%)', (colX[2] + colX[3]) / 2, y + 32);
    ctx.textAlign = 'right';
    ctx.fillText(isLoss ? (isBn ? 'লস অংশ' : 'Loss Share') : (isBn ? 'মোট লভ্যাংশ' : 'Gross Share'), colX[4] - 12, y + 32);
    ctx.fillText(isBn ? 'পাওনা কর্তন' : 'Due Deducted', colX[5] - 12, y + 32);
    ctx.fillText(isBn ? 'চূড়ান্ত প্রাপ্য' : 'Net Payable', colX[6] - 14, y + 32);
    ctx.textAlign = 'left';

    y += headerH + 6;
    const rowH = 68;

    chunk.forEach((owner, rowIdx) => {
      const idxNum = ++globalIndex;
      const bd = byOwnerId[String(owner.id)];
      const shareUnits = bd ? bd.shareUnits : Number(owner.shareUnits) || 0;
      const sharePct = bd ? bd.sharePercentage : (shareUnits / totalShareUnits) * 100;
      const grossShare = bd ? bd.grossShare : 0;
      const signedShare = bd ? bd.signedShareAmount : 0;
      const deductedSalary = bd ? bd.deductedFromSalary : 0;
      const deductedDividend = bd ? bd.deductedAmount : 0;
      const netPayable = bd ? bd.netPayable : 0;

      const ry = y + rowIdx * rowH;
      ctx.fillStyle = rowIdx % 2 === 0 ? '#ffffff' : '#f8fafc';
      ctx.fillRect(76, ry, W - 152, rowH);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.strokeRect(76, ry, W - 152, rowH);

      ctx.fillStyle = '#475569';
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(isBn ? toBengaliNumber(idxNum) : String(idxNum), (colX[0] + colX[1]) / 2, ry + 40);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 19px ${FONT_STACK}`;
      ctx.fillText(fitText(ctx, owner.name, 315), colX[1] + 12, ry + 30);
      ctx.fillStyle = bd?.isAlsoStaff ? '#4338ca' : '#64748b';
      ctx.font = `${bd?.isAlsoStaff ? 700 : 500} 15px ${FONT_STACK}`;
      const subText = [
        bd?.isAlsoStaff ? (isBn ? 'মালিক ও স্টাফ (একই ব্যক্তি)' : 'Owner & Staff') : '',
        owner.phone || (!bd?.isAlsoStaff ? (shareUnits === 0.5 ? (isBn ? 'অর্ধেক মালিক' : 'Half') : (isBn ? 'পূর্ণ মালিক' : 'Full')) : '')
      ]
        .filter(Boolean)
        .join(' · ');
      ctx.fillText(fitText(ctx, subText, 315), colX[1] + 12, ry + 54);

      ctx.textAlign = 'center';
      ctx.fillStyle = shareUnits === 0.5 ? '#b45309' : '#4338ca';
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.fillText(
        `${isBn ? toBengaliNumber(shareUnits) : shareUnits} (${sharePct.toFixed(1)}%)`,
        (colX[2] + colX[3]) / 2,
        ry + 40
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = isLoss ? '#dc2626' : hasProfitToShare ? '#059669' : '#334155';
      ctx.font = `700 19px ${FONT_STACK}`;
      ctx.fillText(
        isLoss ? formatSignedCurrency(signedShare, lang) : formatCurrency(grossShare, lang),
        colX[4] - 12,
        ry + 40
      );

      if (deductedSalary > 0 && deductedDividend > 0) {
        ctx.fillStyle = '#4338ca';
        ctx.font = `600 14px ${FONT_STACK}`;
        ctx.fillText(`${isBn ? 'বেতন' : 'Sal'}: -${formatCurrency(deductedSalary, lang)}`, colX[5] - 12, ry + 28);
        ctx.fillStyle = '#b45309';
        ctx.fillText(`${isBn ? 'লভ্যাংশ' : 'Div'}: -${formatCurrency(deductedDividend, lang)}`, colX[5] - 12, ry + 50);
      } else if (deductedSalary > 0) {
        ctx.fillStyle = '#4338ca';
        ctx.font = `600 16px ${FONT_STACK}`;
        ctx.fillText(`${isBn ? 'বেতন' : 'Sal'}: -${formatCurrency(deductedSalary, lang)}`, colX[5] - 12, ry + 40);
      } else if (deductedDividend > 0) {
        ctx.fillStyle = '#b45309';
        ctx.font = `600 16px ${FONT_STACK}`;
        ctx.fillText(`${isBn ? 'লভ্যাংশ' : 'Div'}: -${formatCurrency(deductedDividend, lang)}`, colX[5] - 12, ry + 40);
      } else {
        ctx.fillStyle = '#94a3b8';
        ctx.font = `600 18px ${FONT_STACK}`;
        ctx.fillText('—', colX[5] - 12, ry + 40);
      }

      ctx.fillStyle = isLoss ? '#dc2626' : netPayable > 0 ? '#047857' : '#334155';
      ctx.font = `800 20px ${FONT_STACK}`;
      ctx.fillText(formatCurrency(netPayable, lang), colX[6] - 14, ry + 40);
      ctx.textAlign = 'left';
    });

    y += chunk.length * rowH + 16;

    // Totals + Signatures on Last Page
    if (pageIdx === chunks.length - 1) {
      ctx.fillStyle = isLoss ? '#fff1f2' : hasProfitToShare ? '#ecfdf5' : '#f1f5f9';
      drawRoundedRect(ctx, 76, y, W - 152, 64, 14);
      ctx.fill();
      ctx.strokeStyle = isLoss ? '#fda4af' : hasProfitToShare ? '#6ee7b7' : '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = `800 20px ${FONT_STACK}`;
      ctx.fillText(
        isBn
          ? `সর্বমোট (${toBengaliNumber(totalShareUnits)} অংশ)`
          : `Grand Total (${totalShareUnits} Shares)`,
        96,
        y + 40
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = isLoss ? '#dc2626' : '#059669';
      ctx.fillText(
        isLoss ? formatSignedCurrency(summary.netProfit, lang) : formatCurrency(totalGrossDividend, lang),
        colX[4] - 12,
        y + 40
      );
      if (totalDeductedFromSalary > 0 && totalDeductedFromDividend > 0) {
        ctx.font = `700 14px ${FONT_STACK}`;
        ctx.fillStyle = '#4338ca';
        ctx.fillText(`${isBn ? 'বেতন' : 'Sal'}: -${formatCurrency(totalDeductedFromSalary, lang)}`, colX[5] - 12, y + 26);
        ctx.fillStyle = '#b45309';
        ctx.fillText(`${isBn ? 'লভ্যাংশ' : 'Div'}: -${formatCurrency(totalDeductedFromDividend, lang)}`, colX[5] - 12, y + 48);
      } else if (totalDeductedFromSalary > 0) {
        ctx.fillStyle = '#4338ca';
        ctx.font = `700 16px ${FONT_STACK}`;
        ctx.fillText(`${isBn ? 'বেতন' : 'Sal'}: -${formatCurrency(totalDeductedFromSalary, lang)}`, colX[5] - 12, y + 40);
      } else if (totalDeductedFromDividend > 0) {
        ctx.fillStyle = '#b45309';
        ctx.font = `700 16px ${FONT_STACK}`;
        ctx.fillText(`${isBn ? 'লভ্যাংশ' : 'Div'}: -${formatCurrency(totalDeductedFromDividend, lang)}`, colX[5] - 12, y + 40);
      } else {
        ctx.fillStyle = '#b45309';
        ctx.fillText('—', colX[5] - 12, y + 40);
      }
      ctx.font = `800 20px ${FONT_STACK}`;
      ctx.fillStyle = isLoss ? '#dc2626' : '#047857';
      ctx.fillText(formatCurrency(totalNetPayableAfterDeduction, lang), colX[6] - 14, y + 40);
      ctx.textAlign = 'left';

      const sigY = H - 125;
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(110, sigY);
      ctx.lineTo(360, sigY);
      ctx.moveTo(W - 360, sigY);
      ctx.lineTo(W - 110, sigY);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(isBn ? 'হিসাবরক্ষক / ক্যাশিয়ার' : 'Accountant / Cashier', 235, sigY + 28);
      ctx.fillText(isBn ? 'অ্যাডমিন অনুমোদন' : 'Admin Approval', W - 235, sigY + 28);
      ctx.textAlign = 'left';
    }

    if (pageIdx > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/png', 1.0), 'PNG', 0, 0, pageW, pageH);
  });

  pdf.save(`Owners_Dividend_Sheet_${selectedMonth}.pdf`);
  return true;
}
