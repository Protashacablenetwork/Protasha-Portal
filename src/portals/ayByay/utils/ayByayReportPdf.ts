import { jsPDF } from 'jspdf';
import { Transaction, SalaryPayment } from '../types';
import { formatCurrency, isIncomeTransaction, parseNumber } from '../data/categories';
import { toBengaliNumber } from '../../../utils/formatters';

export type AyByayReportKind =
  | 'income'
  | 'expense'
  | 'bandwidth_ops'
  | 'net_profit'
  | 'staff_salary'
  | 'ledger';

export interface AyByayReportCategoryItem {
  category: string;
  amount: number;
  percentage: number;
}

export interface AyByayReportPdfOptions {
  kind: AyByayReportKind;
  title: string;
  subtitle?: string;
  companyName?: string;
  periodLabel: string;
  currencySymbol?: string;
  transactions?: Transaction[];
  salaries?: SalaryPayment[];
  categoryBreakdown?: AyByayReportCategoryItem[];
  totals: {
    income: number;
    expense: number;
    net: number;
    paidSalary?: number;
    pendingSalary?: number;
  };
  categoryFilter?: string;
  searchQuery?: string;
  fileNamePrefix?: string;
}

interface ThemePalette {
  gradStart: string;
  gradMid: string;
  gradEnd: string;
  accent: string;
  accentLight: string;
  accentBorder: string;
  badgeBg: string;
  badgeText: string;
  label: string;
}

function getThemePalette(kind: AyByayReportKind): ThemePalette {
  switch (kind) {
    case 'income':
      return {
        gradStart: '#064e3b',
        gradMid: '#047857',
        gradEnd: '#0d9488',
        accent: '#059669',
        accentLight: '#ecfdf5',
        accentBorder: '#a7f3d0',
        badgeBg: '#d1fae5',
        badgeText: '#065f46',
        label: 'মোট আয় প্রতিবেদন'
      };
    case 'expense':
      return {
        gradStart: '#881337',
        gradMid: '#be123c',
        gradEnd: '#e11d48',
        accent: '#e11d48',
        accentLight: '#fff1f2',
        accentBorder: '#fecdd3',
        badgeBg: '#ffe4e6',
        badgeText: '#9f1239',
        label: 'মোট ব্যয় প্রতিবেদন'
      };
    case 'bandwidth_ops':
      return {
        gradStart: '#0c4a6e',
        gradMid: '#0369a1',
        gradEnd: '#0284c7',
        accent: '#0284c7',
        accentLight: '#f0f9ff',
        accentBorder: '#bae6fd',
        badgeBg: '#e0f2fe',
        badgeText: '#075985',
        label: 'অপারেশন ও ব্যান্ডউইথ ব্যয়'
      };
    case 'staff_salary':
      return {
        gradStart: '#1e3a8a',
        gradMid: '#1d4ed8',
        gradEnd: '#4338ca',
        accent: '#2563eb',
        accentLight: '#eff6ff',
        accentBorder: '#bfdbfe',
        badgeBg: '#dbeafe',
        badgeText: '#1e40af',
        label: 'স্টাফ বেতন ও পে-রোল'
      };
    case 'net_profit':
    case 'ledger':
    default:
      return {
        gradStart: '#1e1b4b',
        gradMid: '#312e81',
        gradEnd: '#3730a3',
        accent: '#4338ca',
        accentLight: '#eef2ff',
        accentBorder: '#c7d2fe',
        badgeBg: '#e0e7ff',
        badgeText: '#312e81',
        label: 'আর্থিক স্টেটমেন্ট ও খতিয়ান'
      };
  }
}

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

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 2): string[] {
  const raw = String(text || '').trim();
  if (!raw) return ['-'];
  const words = raw.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    } else {
      current = test;
    }
  }

  if (lines.length < maxLines && current) {
    lines.push(current);
  }

  // Ellipsize last line if still overflowing
  if (lines.length > 0) {
    const lastIdx = lines.length - 1;
    let last = lines[lastIdx];
    const consumedWords = lines.join(' ').split(/\s+/).length;
    if (consumedWords < words.length && !last.endsWith('...')) {
      last = `${last}...`;
    }
    while (ctx.measureText(last).width > maxWidth && last.length > 4) {
      last = `${last.slice(0, -4)}...`;
    }
    lines[lastIdx] = last;
  }

  return lines.slice(0, maxLines);
}

function trimToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  let str = String(text || '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  while (str.length > 3 && ctx.measureText(`${str}...`).width > maxWidth) {
    str = str.slice(0, -1);
  }
  return `${str}...`;
}

function formatDateBn(dateStr?: string): string {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('-');
  if (parts.length === 3) {
    return `${toBengaliNumber(parts[2])}/${toBengaliNumber(parts[1])}/${toBengaliNumber(parts[0])}`;
  }
  return toBengaliNumber(dateStr);
}

interface PreparedTxnRow {
  serial: number;
  dateStr: string;
  descLines: string[];
  metaText: string;
  category: string;
  amount: number;
  isIncome: boolean;
  runningBalance: number;
  height: number;
}

interface PreparedSalaryRow {
  serial: number;
  name: string;
  designation: string;
  monthDate: string;
  baseAndBonus: number;
  deduction: number;
  netSalary: number;
  isPaid: boolean;
  height: number;
}

/**
 * Generates an official, multi-page A4 Bengali PDF report for Ay-Byay Income,
 * Expense, Bandwidth/Ops, Net Profit, Ledger, or Staff Payroll statements.
 */
export async function generateAyByayReportPdf({
  kind,
  title,
  subtitle,
  companyName = 'প্রত্যাশা ক্যাবল নেটওয়ার্ক',
  periodLabel,
  currencySymbol = '৳',
  transactions = [],
  salaries = [],
  categoryBreakdown = [],
  totals,
  categoryFilter,
  searchQuery,
  fileNamePrefix
}: AyByayReportPdfOptions): Promise<boolean> {
  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {}

  const W = 1240;
  const H = 1754;
  const MARGIN_X = 50;
  const CONTENT_W = W - MARGIN_X * 2; // 1140
  const PAGE_BOTTOM_LIMIT = 1640;
  const fontStack = "'Hind Siliguri', 'Noto Sans Bengali', 'Plus Jakarta Sans', system-ui, sans-serif";
  const theme = getThemePalette(kind);

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = W;
  measureCanvas.height = 200;
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) throw new Error('Canvas 2D unavailable');

  const topCategories = (categoryBreakdown || []).slice(0, 6);
  const isPayroll = kind === 'staff_salary';

  // Prepare rows cleanly so pagination calculates exact page count upfront
  const preparedTxnRows: PreparedTxnRow[] = [];
  if (!isPayroll) {
    let running = 0;
    mCtx.font = `700 18px ${fontStack}`;
    transactions.forEach((txn, idx) => {
      const amt = parseNumber(txn.amount);
      const inc = isIncomeTransaction(txn);
      running = inc ? running + amt : running - amt;
      const desc = txn.description || txn.category || 'লেনদেন';
      const descLines = wrapLines(mCtx, desc, 345, 2);
      const metaParts = [txn.paymentMethod || 'নগদ'];
      if (txn.note) metaParts.push(txn.note);
      const metaText = trimToWidth(mCtx, metaParts.join(' • '), 345);
      const height = descLines.length > 1 ? 74 : 58;
      preparedTxnRows.push({
        serial: idx + 1,
        dateStr: formatDateBn(txn.date),
        descLines,
        metaText,
        category: trimToWidth(mCtx, txn.category || 'সাধারণ', 170),
        amount: amt,
        isIncome: inc,
        runningBalance: running,
        height
      });
    });
  }

  const preparedSalaryRows: PreparedSalaryRow[] = [];
  if (isPayroll) {
    salaries.forEach((sal, idx) => {
      const bonus = parseNumber(sal.bonusOrAllowance);
      const deduction = parseNumber(sal.deductionOrAdvance);
      const baseAndBonus = parseNumber(sal.baseSalary) + bonus;
      const net = parseNumber(sal.netSalary);
      const monthDate = sal.paymentDate
        ? formatDateBn(sal.paymentDate)
        : toBengaliNumber(sal.month || '-');
      preparedSalaryRows.push({
        serial: idx + 1,
        name: trimToWidth(mCtx, sal.staffName || 'কর্মী', 290),
        designation: trimToWidth(mCtx, sal.staffDesignation || 'স্টাফ', 290),
        monthDate,
        baseAndBonus,
        deduction,
        netSalary: net,
        isPaid: sal.paymentStatus === 'paid',
        height: 62
      });
    });
  }

  // Calculate Page 1 start Y after Header + KPI strip + optional Category summary strip
  const HEADER_Y = 42;
  const HEADER_H = 176;
  const KPI_Y = HEADER_Y + HEADER_H + 20; // 238
  const KPI_H = 104;
  const hasCategories = !isPayroll && topCategories.length > 0;
  const catRowsCount = hasCategories ? Math.ceil(topCategories.length / 3) : 0;
  const CAT_Y = KPI_Y + KPI_H + 18; // 360
  const CAT_BOX_H = hasCategories ? 40 + catRowsCount * 58 + 14 : 0;
  const PAGE1_TABLE_HEADER_Y = hasCategories ? CAT_Y + CAT_BOX_H + 20 : KPI_Y + KPI_H + 22;
  const TABLE_HEADER_H = 44;
  const CONT_HEADER_H = 74;
  const CONT_TABLE_HEADER_Y = 42 + CONT_HEADER_H + 16; // 132

  type PageChunk = {
    isFirst: boolean;
    rows: (PreparedTxnRow | PreparedSalaryRow)[];
    showFooterOnThisPage: boolean;
  };

  const rowsToChunk: (PreparedTxnRow | PreparedSalaryRow)[] = isPayroll
    ? preparedSalaryRows
    : preparedTxnRows;

  const pages: PageChunk[] = [];
  let cursor = 0;

  if (rowsToChunk.length === 0) {
    pages.push({ isFirst: true, rows: [], showFooterOnThisPage: true });
  } else {
    let isFirst = true;
    while (cursor < rowsToChunk.length) {
      let y = (isFirst ? PAGE1_TABLE_HEADER_Y : CONT_TABLE_HEADER_Y) + TABLE_HEADER_H;
      const pageRows: (PreparedTxnRow | PreparedSalaryRow)[] = [];

      while (cursor < rowsToChunk.length) {
        const row = rowsToChunk[cursor];
        if (y + row.height > PAGE_BOTTOM_LIMIT && pageRows.length > 0) {
          break;
        }
        pageRows.push(row);
        y += row.height;
        cursor += 1;
      }

      const isLastRowPage = cursor >= rowsToChunk.length;
      const FOOTER_NEEDED_H = 225;
      const canFitFooter = isLastRowPage && y + FOOTER_NEEDED_H <= H - 44;

      pages.push({
        isFirst,
        rows: pageRows,
        showFooterOnThisPage: canFitFooter
      });

      if (isLastRowPage && !canFitFooter) {
        pages.push({
          isFirst: false,
          rows: [],
          showFooterOnThisPage: true
        });
      }
      isFirst = false;
    }
  }

  const totalPages = pages.length;
  const todayFormatted = formatDateBn(new Date().toISOString().split('T')[0]);
  const filterNoteParts: string[] = [];
  if (categoryFilter && categoryFilter !== 'all') filterNoteParts.push(`খাত: ${categoryFilter}`);
  if (searchQuery && searchQuery.trim()) filterNoteParts.push(`সার্চ: "${searchQuery.trim()}"`);
  const filterNote = filterNoteParts.join(' • ');

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4'
  });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();

  const drawTxnTableHeader = (ctx: CanvasRenderingContext2D, y: number) => {
    ctx.fillStyle = '#0f172a';
    drawRoundedRect(ctx, MARGIN_X, y, CONTENT_W, TABLE_HEADER_H, 10);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 16px ${fontStack}`;

    ctx.textAlign = 'center';
    ctx.fillText('ক্রমিক', MARGIN_X + 32, y + 27);
    ctx.fillText('তারিখ', MARGIN_X + 64 + 64, y + 27);

    ctx.textAlign = 'left';
    ctx.fillText('বিবরণ ও মাধ্যম', MARGIN_X + 64 + 128 + 14, y + 27);
    ctx.fillText('ক্যাটাগরি', MARGIN_X + 64 + 128 + 378 + 12, y + 27);

    ctx.textAlign = 'right';
    ctx.fillText('পরিমাণ', MARGIN_X + 64 + 128 + 378 + 190 + 180, y + 27);
    ctx.fillText('চলতি ব্যালেন্স', MARGIN_X + CONTENT_W - 14, y + 27);
  };

  const drawSalaryTableHeader = (ctx: CanvasRenderingContext2D, y: number) => {
    ctx.fillStyle = '#0f172a';
    drawRoundedRect(ctx, MARGIN_X, y, CONTENT_W, TABLE_HEADER_H, 10);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 16px ${fontStack}`;

    ctx.textAlign = 'center';
    ctx.fillText('ক্রমিক', MARGIN_X + 32, y + 27);

    ctx.textAlign = 'left';
    ctx.fillText('স্টাফের নাম ও পদবি', MARGIN_X + 78, y + 27);
    ctx.fillText('মাস / তারিখ', MARGIN_X + 390, y + 27);

    ctx.textAlign = 'right';
    ctx.fillText('মূল ও বোনাস', MARGIN_X + 750, y + 27);
    ctx.fillText('কর্তন', MARGIN_X + 895, y + 27);
    ctx.fillText('নিট বেতন ও অবস্থা', MARGIN_X + CONTENT_W - 14, y + 27);
  };

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx];
    const pageNum = pIdx + 1;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    // White sheet
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // Subtle outer border
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 26, 26, W - 52, H - 52, 20);
    ctx.stroke();

    let y = 0;

    if (page.isFirst) {
      // Top Gradient Banner
      const grad = ctx.createLinearGradient(MARGIN_X, HEADER_Y, W - MARGIN_X, HEADER_Y + HEADER_H);
      grad.addColorStop(0, theme.gradStart);
      grad.addColorStop(0.55, theme.gradMid);
      grad.addColorStop(1, theme.gradEnd);
      ctx.fillStyle = grad;
      drawRoundedRect(ctx, MARGIN_X, HEADER_Y, CONTENT_W, HEADER_H, 20);
      ctx.fill();

      // Left Brand & Report Title
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.font = `600 18px ${fontStack}`;
      ctx.fillText(companyName, MARGIN_X + 28, HEADER_Y + 42);

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 32px ${fontStack}`;
      ctx.fillText(trimToWidth(ctx, title, 760), MARGIN_X + 28, HEADER_Y + 88);

      ctx.fillStyle = 'rgba(241,245,249,0.92)';
      ctx.font = `500 17px ${fontStack}`;
      const subText = subtitle || `${periodLabel} • আনুষ্ঠানিক হিসাব বিবরণী`;
      ctx.fillText(trimToWidth(ctx, subText, 760), MARGIN_X + 28, HEADER_Y + 122);

      // Period & Filter chips
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      drawRoundedRect(ctx, MARGIN_X + 28, HEADER_Y + 135, 290, 28, 14);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 15px ${fontStack}`;
      ctx.fillText(`সময়কাল: ${periodLabel}`, MARGIN_X + 42, HEADER_Y + 154);

      if (filterNote) {
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        drawRoundedRect(ctx, MARGIN_X + 328, HEADER_Y + 135, 430, 28, 14);
        ctx.fill();
        ctx.fillStyle = '#fef3c7';
        ctx.fillText(trimToWidth(ctx, filterNote, 404), MARGIN_X + 342, HEADER_Y + 154);
      }

      // Right Metadata Box
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      drawRoundedRect(ctx, W - MARGIN_X - 245, HEADER_Y + 24, 218, 36, 18);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = `700 16px ${fontStack}`;
      ctx.fillText(theme.label, W - MARGIN_X - 136, HEADER_Y + 48);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `500 16px ${fontStack}`;
      ctx.fillText(`তৈরির তারিখ: ${todayFormatted}`, W - MARGIN_X - 28, HEADER_Y + 96);
      ctx.font = `700 18px ${fontStack}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(
        `পৃষ্ঠা ${toBengaliNumber(pageNum)} / ${toBengaliNumber(totalPages)}`,
        W - MARGIN_X - 28,
        HEADER_Y + 128
      );

      // KPI Summary Strip (3 cards)
      const cardGap = 16;
      const cardW = (CONTENT_W - cardGap * 2) / 3;
      const kpiCards: { label: string; value: string; sub: string; bg: string; border: string; valColor: string }[] = [];

      if (kind === 'income') {
        const avg = transactions.length > 0 ? Math.round(totals.income / transactions.length) : 0;
        const topCat = topCategories[0]?.category || '-';
        kpiCards.push(
          {
            label: 'সর্বমোট আয়',
            value: formatCurrency(totals.income, currencySymbol),
            sub: `মোট ${toBengaliNumber(transactions.length)} টি জমার এন্ট্রি`,
            bg: '#ecfdf5',
            border: '#a7f3d0',
            valColor: '#065f46'
          },
          {
            label: 'এন্ট্রি প্রতি গড় আয়',
            value: formatCurrency(avg, currencySymbol),
            sub: `হিসাবকাল: ${periodLabel}`,
            bg: '#f8fafc',
            border: '#e2e8f0',
            valColor: '#0f172a'
          },
          {
            label: 'প্রধান আয়ের খাত',
            value: trimToWidth(ctx, topCat, cardW - 40),
            sub: topCategories[0] ? `অবদান: ${toBengaliNumber(topCategories[0].percentage)}%` : 'কোনো খাত নেই',
            bg: '#f0fdfa',
            border: '#99f6e4',
            valColor: '#115e59'
          }
        );
      } else if (kind === 'expense' || kind === 'bandwidth_ops') {
        const avg = transactions.length > 0 ? Math.round(totals.expense / transactions.length) : 0;
        const topCat = topCategories[0]?.category || '-';
        kpiCards.push(
          {
            label: 'সর্বমোট ব্যয়',
            value: formatCurrency(totals.expense, currencySymbol),
            sub: `মোট ${toBengaliNumber(transactions.length)} টি খরচের এন্ট্রি`,
            bg: '#fff1f2',
            border: '#fecdd3',
            valColor: '#9f1239'
          },
          {
            label: 'এন্ট্রি প্রতি গড় ব্যয়',
            value: formatCurrency(avg, currencySymbol),
            sub: `হিসাবকাল: ${periodLabel}`,
            bg: '#f8fafc',
            border: '#e2e8f0',
            valColor: '#0f172a'
          },
          {
            label: 'সর্বোচ্চ ব্যয়ের খাত',
            value: trimToWidth(ctx, topCat, cardW - 40),
            sub: topCategories[0] ? `মোট ব্যয়ের ${toBengaliNumber(topCategories[0].percentage)}%` : 'কোনো খাত নেই',
            bg: '#fff7ed',
            border: '#fed7aa',
            valColor: '#9a3412'
          }
        );
      } else if (kind === 'staff_salary') {
        const paidTotal = totals.paidSalary ?? totals.expense;
        const pendingTotal = totals.pendingSalary ?? 0;
        kpiCards.push(
          {
            label: 'পরিশোধিত বেতন',
            value: formatCurrency(paidTotal, currencySymbol),
            sub: `${toBengaliNumber(salaries.filter(s => s.paymentStatus === 'paid').length)} জন স্টাফ পরিশোধিত`,
            bg: '#ecfdf5',
            border: '#a7f3d0',
            valColor: '#065f46'
          },
          {
            label: 'বকেয়া বেতন',
            value: formatCurrency(pendingTotal, currencySymbol),
            sub: `${toBengaliNumber(salaries.filter(s => s.paymentStatus === 'pending').length)} জন স্টাফ বকেয়া`,
            bg: '#fffbeb',
            border: '#fde68a',
            valColor: '#92400e'
          },
          {
            label: 'মোট পে-রোল এন্ট্রি',
            value: `${toBengaliNumber(salaries.length)} জন`,
            sub: `হিসাবকাল: ${periodLabel}`,
            bg: '#eff6ff',
            border: '#bfdbfe',
            valColor: '#1e40af'
          }
        );
      } else {
        const isSurplus = totals.net >= 0;
        kpiCards.push(
          {
            label: 'সর্বমোট আয় (+)',
            value: formatCurrency(totals.income, currencySymbol),
            sub: `আয় এন্ট্রি: ${toBengaliNumber(transactions.filter(isIncomeTransaction).length)} টি`,
            bg: '#ecfdf5',
            border: '#a7f3d0',
            valColor: '#065f46'
          },
          {
            label: 'সর্বমোট ব্যয় (-)',
            value: formatCurrency(totals.expense, currencySymbol),
            sub: `ব্যয় এন্ট্রি: ${toBengaliNumber(transactions.filter(t => !isIncomeTransaction(t)).length)} টি`,
            bg: '#fff1f2',
            border: '#fecdd3',
            valColor: '#9f1239'
          },
          {
            label: isSurplus ? 'নিট উদ্বৃত্ত / লাভ' : 'নিট ঘাটতি / লস',
            value: formatCurrency(totals.net, currencySymbol),
            sub: `মোট লেনদেন: ${toBengaliNumber(transactions.length)} টি`,
            bg: isSurplus ? '#eef2ff' : '#fef2f2',
            border: isSurplus ? '#c7d2fe' : '#fecaca',
            valColor: isSurplus ? '#312e81' : '#b91c1c'
          }
        );
      }

      kpiCards.forEach((card, idx) => {
        const cx = MARGIN_X + idx * (cardW + cardGap);
        ctx.fillStyle = card.bg;
        ctx.strokeStyle = card.border;
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, cx, KPI_Y, cardW, KPI_H, 14);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#475569';
        ctx.font = `600 15px ${fontStack}`;
        ctx.fillText(card.label, cx + 18, KPI_Y + 28);

        ctx.fillStyle = card.valColor;
        ctx.font = `700 26px ${fontStack}`;
        ctx.fillText(card.value, cx + 18, KPI_Y + 66);

        ctx.fillStyle = '#64748b';
        ctx.font = `500 13px ${fontStack}`;
        ctx.fillText(card.sub, cx + 18, KPI_Y + 90);
      });

      // Category Summary Strip
      if (hasCategories) {
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.5;
        drawRoundedRect(ctx, MARGIN_X, CAT_Y, CONTENT_W, CAT_BOX_H, 14);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#0f172a';
        ctx.font = `700 16px ${fontStack}`;
        ctx.fillText('খাতভিত্তিক সংক্ষিপ্ত হিসাব (Category Breakdown)', MARGIN_X + 18, CAT_Y + 27);

        const colW = (CONTENT_W - 36 - 24) / 3;
        topCategories.forEach((cat, idx) => {
          const col = idx % 3;
          const row = Math.floor(idx / 3);
          const bx = MARGIN_X + 18 + col * (colW + 12);
          const by = CAT_Y + 42 + row * 58;

          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = 1;
          drawRoundedRect(ctx, bx, by, colW, 48, 10);
          ctx.fill();
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.fillStyle = '#334155';
          ctx.font = `600 14px ${fontStack}`;
          ctx.fillText(trimToWidth(ctx, cat.category, colW - 135), bx + 12, by + 21);

          ctx.textAlign = 'right';
          ctx.fillStyle = '#0f172a';
          ctx.font = `700 15px ${fontStack}`;
          ctx.fillText(formatCurrency(cat.amount, currencySymbol), bx + colW - 12, by + 21);

          // Mini progress bar
          ctx.fillStyle = '#e2e8f0';
          drawRoundedRect(ctx, bx + 12, by + 31, colW - 70, 7, 3.5);
          ctx.fill();

          const barW = Math.max(4, ((colW - 70) * Math.min(100, cat.percentage)) / 100);
          ctx.fillStyle = theme.accent;
          drawRoundedRect(ctx, bx + 12, by + 31, barW, 7, 3.5);
          ctx.fill();

          ctx.textAlign = 'right';
          ctx.fillStyle = '#64748b';
          ctx.font = `600 12px ${fontStack}`;
          ctx.fillText(`${toBengaliNumber(cat.percentage)}%`, bx + colW - 12, by + 39);
        });
      }

      y = PAGE1_TABLE_HEADER_Y;
    } else {
      // Continuation Page Compact Banner
      const grad = ctx.createLinearGradient(MARGIN_X, 42, W - MARGIN_X, 42 + CONT_HEADER_H);
      grad.addColorStop(0, theme.gradStart);
      grad.addColorStop(1, theme.gradEnd);
      ctx.fillStyle = grad;
      drawRoundedRect(ctx, MARGIN_X, 42, CONTENT_W, CONT_HEADER_H, 14);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 22px ${fontStack}`;
      ctx.fillText(`${companyName} — ${trimToWidth(ctx, title, 640)}`, MARGIN_X + 24, 76);

      ctx.fillStyle = '#e2e8f0';
      ctx.font = `500 15px ${fontStack}`;
      ctx.fillText(`সময়কাল: ${periodLabel} • চলমান তালিকা`, MARGIN_X + 24, 102);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 18px ${fontStack}`;
      ctx.fillText(
        `পৃষ্ঠা ${toBengaliNumber(pageNum)} / ${toBengaliNumber(totalPages)}`,
        W - MARGIN_X - 24,
        86
      );

      y = CONT_TABLE_HEADER_Y;
    }

    // Draw Table Rows if present on this page
    if (page.rows.length > 0 || page.isFirst) {
      if (isPayroll) {
        drawSalaryTableHeader(ctx, y);
      } else {
        drawTxnTableHeader(ctx, y);
      }
      y += TABLE_HEADER_H;

      if (page.rows.length === 0) {
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#e2e8f0';
        drawRoundedRect(ctx, MARGIN_X, y + 10, CONTENT_W, 90, 12);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#64748b';
        ctx.font = `600 18px ${fontStack}`;
        ctx.fillText('এই সময়কাল বা ফিল্টারে কোনো লেনদেন পাওয়া যায়নি।', W / 2, y + 62);
        y += 105;
      } else if (isPayroll) {
        const sRows = page.rows as PreparedSalaryRow[];
        sRows.forEach((row, rIdx) => {
          ctx.fillStyle = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
          ctx.fillRect(MARGIN_X, y, CONTENT_W, row.height);

          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(MARGIN_X, y + row.height);
          ctx.lineTo(MARGIN_X + CONTENT_W, y + row.height);
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.fillStyle = '#475569';
          ctx.font = `700 16px ${fontStack}`;
          ctx.fillText(toBengaliNumber(row.serial), MARGIN_X + 32, y + 36);

          ctx.textAlign = 'left';
          ctx.fillStyle = '#0f172a';
          ctx.font = `700 17px ${fontStack}`;
          ctx.fillText(row.name, MARGIN_X + 78, y + 26);

          ctx.fillStyle = '#64748b';
          ctx.font = `500 14px ${fontStack}`;
          ctx.fillText(row.designation, MARGIN_X + 78, y + 48);

          ctx.fillStyle = '#334155';
          ctx.font = `600 15px ${fontStack}`;
          ctx.fillText(row.monthDate, MARGIN_X + 390, y + 36);

          ctx.textAlign = 'right';
          ctx.fillStyle = '#0f172a';
          ctx.font = `600 16px ${fontStack}`;
          ctx.fillText(formatCurrency(row.baseAndBonus, currencySymbol), MARGIN_X + 750, y + 36);

          ctx.fillStyle = row.deduction > 0 ? '#be123c' : '#64748b';
          ctx.fillText(
            row.deduction > 0 ? formatCurrency(row.deduction, currencySymbol) : '-',
            MARGIN_X + 895,
            y + 36
          );

          ctx.fillStyle = '#0f172a';
          ctx.font = `700 17px ${fontStack}`;
          ctx.fillText(formatCurrency(row.netSalary, currencySymbol), MARGIN_X + CONTENT_W - 14, y + 26);

          ctx.fillStyle = row.isPaid ? '#047857' : '#b45309';
          ctx.font = `700 13px ${fontStack}`;
          ctx.fillText(row.isPaid ? '✓ পরিশোধিত' : 'বকেয়া', MARGIN_X + CONTENT_W - 14, y + 47);

          y += row.height;
        });
      } else {
        const tRows = page.rows as PreparedTxnRow[];
        tRows.forEach((row, rIdx) => {
          ctx.fillStyle = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
          ctx.fillRect(MARGIN_X, y, CONTENT_W, row.height);

          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(MARGIN_X, y + row.height);
          ctx.lineTo(MARGIN_X + CONTENT_W, y + row.height);
          ctx.stroke();

          // Serial
          ctx.textAlign = 'center';
          ctx.fillStyle = '#475569';
          ctx.font = `700 16px ${fontStack}`;
          ctx.fillText(toBengaliNumber(row.serial), MARGIN_X + 32, y + row.height / 2 + 6);

          // Date
          ctx.fillStyle = '#334155';
          ctx.font = `600 15px ${fontStack}`;
          ctx.fillText(row.dateStr, MARGIN_X + 64 + 64, y + row.height / 2 + 6);

          // Description & Meta
          ctx.textAlign = 'left';
          ctx.fillStyle = '#0f172a';
          ctx.font = `700 17px ${fontStack}`;
          const descX = MARGIN_X + 64 + 128 + 14;
          if (row.descLines.length === 1) {
            ctx.fillText(row.descLines[0], descX, y + 25);
            ctx.fillStyle = '#64748b';
            ctx.font = `500 13px ${fontStack}`;
            ctx.fillText(row.metaText, descX, y + 46);
          } else {
            ctx.fillText(row.descLines[0], descX, y + 22);
            ctx.fillText(row.descLines[1], descX, y + 43);
            ctx.fillStyle = '#64748b';
            ctx.font = `500 12.5px ${fontStack}`;
            ctx.fillText(row.metaText, descX, y + 63);
          }

          // Category
          const catX = MARGIN_X + 64 + 128 + 378 + 12;
          ctx.fillStyle = row.isIncome ? '#ecfdf5' : '#fff1f2';
          drawRoundedRect(ctx, catX, y + row.height / 2 - 15, 174, 30, 8);
          ctx.fill();
          ctx.fillStyle = row.isIncome ? '#065f46' : '#9f1239';
          ctx.font = `600 14px ${fontStack}`;
          ctx.fillText(row.category, catX + 10, y + row.height / 2 + 5);

          // Amount
          ctx.textAlign = 'right';
          ctx.fillStyle = row.isIncome ? '#047857' : '#be123c';
          ctx.font = `700 18px ${fontStack}`;
          const sign = row.isIncome ? '+' : '-';
          ctx.fillText(
            `${sign}${formatCurrency(row.amount, currencySymbol)}`,
            MARGIN_X + 64 + 128 + 378 + 190 + 180,
            y + row.height / 2 + 6
          );

          // Running balance
          ctx.fillStyle = row.runningBalance >= 0 ? '#0f172a' : '#be123c';
          ctx.font = `700 16px ${fontStack}`;
          ctx.fillText(
            formatCurrency(row.runningBalance, currencySymbol),
            MARGIN_X + CONTENT_W - 14,
            y + row.height / 2 + 6
          );

          y += row.height;
        });
      }
    }

    // Grand Total Box + Signatures on final page
    if (page.showFooterOnThisPage) {
      const boxY = Math.max(y + 22, 200);
      ctx.fillStyle = theme.accentLight;
      ctx.strokeStyle = theme.accentBorder;
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, MARGIN_X, boxY, CONTENT_W, 92, 14);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 19px ${fontStack}`;
      ctx.fillText('চূড়ান্ত সারসংক্ষেপ (Grand Summary)', MARGIN_X + 24, boxY + 34);

      ctx.fillStyle = '#475569';
      ctx.font = `500 15px ${fontStack}`;
      const countText = isPayroll
        ? `মোট স্টাফ বেতন রেকর্ড: ${toBengaliNumber(salaries.length)} টি`
        : `মোট লেনদেন: ${toBengaliNumber(transactions.length)} টি • হিসাবকাল: ${periodLabel}`;
      ctx.fillText(countText, MARGIN_X + 24, boxY + 64);

      ctx.textAlign = 'right';
      if (isPayroll) {
        const paidTotal = totals.paidSalary ?? totals.expense;
        const pendingTotal = totals.pendingSalary ?? 0;
        ctx.fillStyle = '#065f46';
        ctx.font = `700 20px ${fontStack}`;
        ctx.fillText(
          `মোট পরিশোধিত: ${formatCurrency(paidTotal, currencySymbol)}`,
          MARGIN_X + CONTENT_W - 24,
          boxY + 38
        );
        ctx.fillStyle = '#92400e';
        ctx.font = `700 16px ${fontStack}`;
        ctx.fillText(
          `মোট বকেয়া: ${formatCurrency(pendingTotal, currencySymbol)}`,
          MARGIN_X + CONTENT_W - 24,
          boxY + 68
        );
      } else if (kind === 'income') {
        ctx.fillStyle = '#065f46';
        ctx.font = `700 26px ${fontStack}`;
        ctx.fillText(
          `সর্বমোট আয়: ${formatCurrency(totals.income, currencySymbol)}`,
          MARGIN_X + CONTENT_W - 24,
          boxY + 56
        );
      } else if (kind === 'expense' || kind === 'bandwidth_ops') {
        ctx.fillStyle = '#9f1239';
        ctx.font = `700 26px ${fontStack}`;
        ctx.fillText(
          `সর্বমোট ব্যয়: ${formatCurrency(totals.expense, currencySymbol)}`,
          MARGIN_X + CONTENT_W - 24,
          boxY + 56
        );
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.font = `700 17px ${fontStack}`;
        ctx.fillText(
          `মোট আয়: ${formatCurrency(totals.income, currencySymbol)}  |  মোট ব্যয়: ${formatCurrency(totals.expense, currencySymbol)}`,
          MARGIN_X + CONTENT_W - 24,
          boxY + 34
        );
        ctx.fillStyle = totals.net >= 0 ? '#065f46' : '#be123c';
        ctx.font = `700 24px ${fontStack}`;
        ctx.fillText(
          `নিট ব্যালেন্স: ${formatCurrency(totals.net, currencySymbol)}`,
          MARGIN_X + CONTENT_W - 24,
          boxY + 68
        );
      }

      // Signature Section
      const sigY = boxY + 154;
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.5;

      ctx.beginPath();
      ctx.moveTo(MARGIN_X + 30, sigY);
      ctx.lineTo(MARGIN_X + 270, sigY);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#334155';
      ctx.font = `600 16px ${fontStack}`;
      ctx.fillText('প্রস্তুতকারী / হিসাবরক্ষক', MARGIN_X + 150, sigY + 26);

      ctx.beginPath();
      ctx.moveTo(W - MARGIN_X - 270, sigY);
      ctx.lineTo(W - MARGIN_X - 30, sigY);
      ctx.stroke();
      ctx.fillText('অ্যাডমিন / কর্তৃপক্ষের স্বাক্ষর', W - MARGIN_X - 150, sigY + 26);
    }

    // Bottom Page Footer Bar
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 13px ${fontStack}`;
    ctx.fillText(`${companyName} • স্বয়ংক্রিয় হিসাব প্রতিবেদন`, MARGIN_X, H - 46);

    ctx.textAlign = 'right';
    ctx.fillText(
      `পৃষ্ঠা ${toBengaliNumber(pageNum)} / ${toBengaliNumber(totalPages)}`,
      W - MARGIN_X,
      H - 46
    );

    const imgData = canvas.toDataURL('image/png', 1.0);
    if (pIdx > 0) pdf.addPage();
    pdf.addImage(imgData, 'PNG', 0, 0, pdfW, pdfH, undefined, 'FAST');
  }

  const slug = (fileNamePrefix || kind || 'aybyay-report').replace(/[^a-zA-Z0-9-_]/g, '-');
  const dateTag = new Date().toISOString().split('T')[0];
  pdf.save(`${slug}-${dateTag}.pdf`);
  return true;
}
