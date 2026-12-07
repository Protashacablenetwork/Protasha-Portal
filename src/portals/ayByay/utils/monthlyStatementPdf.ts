import { jsPDF } from 'jspdf';
import { Transaction } from '../types';
import { isIncomeTransaction, isExpenseTransaction } from '../data/categories';
import { toBengaliNumber } from '../../../utils/formatters';

export interface MonthlyStatementPdfOptions {
  companyName: string;
  monthLabel: string;
  dateRangeLabel: string;
  transactions: Transaction[];
  totalIncome: number;
  totalExpense: number;
  fileNamePrefix?: string;
}

function formatShortDate(dateStr?: string): string {
  const parts = String(dateStr || '').split('-');
  if (parts.length >= 3) {
    return `${parts[2]}/${parts[1]}/${parts[0].slice(-2)}`;
  }
  return String(dateStr || '-');
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 5): string[] {
  const raw = String(text || '').trim();
  if (!raw) return ['-'];

  const words = raw.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  const pushWrappedToken = (token: string) => {
    let chunk = '';
    for (const ch of token) {
      const candidate = chunk + ch;
      if (ctx.measureText(candidate).width > maxWidth && chunk) {
        lines.push(chunk);
        chunk = ch;
        if (lines.length >= maxLines) return '';
      } else {
        chunk = candidate;
      }
    }
    return chunk;
  };

  for (const word of words) {
    if (lines.length >= maxLines) break;
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (current) {
      lines.push(current);
      if (lines.length >= maxLines) {
        current = '';
        break;
      }
      if (ctx.measureText(word).width > maxWidth) {
        current = pushWrappedToken(word);
      } else {
        current = word;
      }
    } else {
      current = pushWrappedToken(word);
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === 0) return ['-'];
  return lines.slice(0, maxLines);
}

interface PreparedRow {
  serial: string;
  date: string;
  descLines: string[];
  refLines: string[];
  incomeText: string;
  expenseText: string;
  statusText: string;
  height: number;
}

/**
 * Generates an A4 multi-page PDF matching the exact on-screen Monthly Report statement
 * layout (Header, 3-part period bar, 7-column table, Totals block, and Signature footer).
 */
export async function generateMonthlyStatementPdf({
  companyName,
  monthLabel,
  dateRangeLabel,
  transactions,
  totalIncome,
  totalExpense,
  fileNamePrefix = 'monthly-statement'
}: MonthlyStatementPdfOptions): Promise<boolean> {
  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {}

  const W = 1240;
  const H = 1754;
  const MARGIN_X = 56;
  const CONTENT_W = W - MARGIN_X * 2; // 1128
  const PAGE_BOTTOM_LIMIT = 1668;
  const fontStack = "'Hind Siliguri', 'Noto Sans Bengali', 'Plus Jakarta Sans', system-ui, sans-serif";

  // 7 exact columns matching MonthlyReportModal.tsx (sum = 1128)
  const COL_W = {
    serial: 68,
    date: 120,
    desc: 340,
    ref: 218,
    income: 136,
    expense: 136,
    status: 110
  };

  const COL_X = {
    serial: MARGIN_X,
    date: MARGIN_X + COL_W.serial,
    desc: MARGIN_X + COL_W.serial + COL_W.date,
    ref: MARGIN_X + COL_W.serial + COL_W.date + COL_W.desc,
    income: MARGIN_X + COL_W.serial + COL_W.date + COL_W.desc + COL_W.ref,
    expense: MARGIN_X + COL_W.serial + COL_W.date + COL_W.desc + COL_W.ref + COL_W.income,
    status: MARGIN_X + COL_W.serial + COL_W.date + COL_W.desc + COL_W.ref + COL_W.income + COL_W.expense
  };

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = W;
  measureCanvas.height = 120;
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) throw new Error('Canvas 2D unavailable');

  mCtx.font = `500 16px ${fontStack}`;
  const LINE_H = 22;

  const preparedRows: PreparedRow[] = (transactions || []).map((t, index) => {
    const income = isIncomeTransaction(t);
    const expense = isExpenseTransaction(t);
    const descLines = wrapTextLines(mCtx, t.description || '-', COL_W.desc - 20, 5);
    const refLines = wrapTextLines(mCtx, t.note || '-', COL_W.ref - 20, 4);
    const maxLines = Math.max(descLines.length, refLines.length, 1);
    const height = Math.max(44, maxLines * LINE_H + 20);
    return {
      serial: String(index + 1),
      date: formatShortDate(t.date),
      descLines,
      refLines,
      incomeText: income ? String(t.amount) : '',
      expenseText: expense ? String(t.amount) : '',
      statusText: income ? 'আয়' : 'পরিশোধ',
      height
    };
  });

  const PAGE1_TABLE_START_Y = 250;
  const CONT_TABLE_START_Y = 92;
  const TABLE_HEADER_H = 44;
  const TOTAL_ROW_H = 44;
  const FOOTER_BLOCK_H = 295; // Totals summary box + signature block

  type PageChunk = {
    isFirst: boolean;
    rows: PreparedRow[];
    showTotalRow: boolean;
    showSummaryFooter: boolean;
  };

  const pages: PageChunk[] = [];

  if (preparedRows.length === 0) {
    pages.push({
      isFirst: true,
      rows: [],
      showTotalRow: false,
      showSummaryFooter: true
    });
  } else {
    let cursor = 0;
    let isFirst = true;

    while (cursor < preparedRows.length) {
      let y = (isFirst ? PAGE1_TABLE_START_Y : CONT_TABLE_START_Y) + TABLE_HEADER_H;
      const pageRows: PreparedRow[] = [];

      while (cursor < preparedRows.length) {
        const row = preparedRows[cursor];
        const remainingCountAfterThis = preparedRows.length - (cursor + 1);
        const reserveForTotal = remainingCountAfterThis === 0 ? TOTAL_ROW_H : 0;
        if (y + row.height + reserveForTotal > PAGE_BOTTOM_LIMIT && pageRows.length > 0) {
          break;
        }
        pageRows.push(row);
        y += row.height;
        cursor += 1;
      }

      const isLastDataPage = cursor >= preparedRows.length;
      const yAfterTotal = y + (isLastDataPage ? TOTAL_ROW_H : 0);
      const canFitFooter = isLastDataPage && yAfterTotal + FOOTER_BLOCK_H <= PAGE_BOTTOM_LIMIT;

      pages.push({
        isFirst,
        rows: pageRows,
        showTotalRow: isLastDataPage,
        showSummaryFooter: canFitFooter
      });

      if (isLastDataPage && !canFitFooter) {
        pages.push({
          isFirst: false,
          rows: [],
          showTotalRow: false,
          showSummaryFooter: true
        });
      }

      isFirst = false;
    }
  }

  const totalPages = pages.length;
  const netTotal = totalIncome - totalExpense;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4'
  });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();

  const drawVerticalTableBorders = (ctx: CanvasRenderingContext2D, yTop: number, rowH: number, skipInternalLeftCols = false) => {
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(MARGIN_X, yTop, CONTENT_W, rowH);

    const dividers = skipInternalLeftCols
      ? [COL_X.income, COL_X.expense, COL_X.status]
      : [COL_X.date, COL_X.desc, COL_X.ref, COL_X.income, COL_X.expense, COL_X.status];

    dividers.forEach((xPos) => {
      ctx.beginPath();
      ctx.moveTo(xPos, yTop);
      ctx.lineTo(xPos, yTop + rowH);
      ctx.stroke();
    });
  };

  const drawTableHeader = (ctx: CanvasRenderingContext2D, y: number) => {
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(MARGIN_X, y, CONTENT_W, TABLE_HEADER_H);
    drawVerticalTableBorders(ctx, y, TABLE_HEADER_H);

    ctx.fillStyle = '#1e293b';
    ctx.font = `700 16px ${fontStack}`;
    ctx.textAlign = 'center';

    const textY = y + 28;
    ctx.fillText('ক্রমিক', COL_X.serial + COL_W.serial / 2, textY);
    ctx.fillText('তারিখ', COL_X.date + COL_W.date / 2, textY);
    ctx.fillText('বিবরণ', COL_X.desc + COL_W.desc / 2, textY);
    ctx.fillText('রেফারেন্স', COL_X.ref + COL_W.ref / 2, textY);
    ctx.fillText('আয়', COL_X.income + COL_W.income / 2, textY);
    ctx.fillText('ব্যয়', COL_X.expense + COL_W.expense / 2, textY);
    ctx.fillText('স্ট্যাটাস', COL_X.status + COL_W.status / 2, textY);
  };

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx];
    const pageNum = pIdx + 1;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    let y = 48;

    if (page.isFirst) {
      // Official On-Screen Header
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.font = `900 30px ${fontStack}`;
      ctx.fillText(companyName, W / 2, y + 26);

      ctx.fillStyle = '#334155';
      ctx.font = `500 18px ${fontStack}`;
      ctx.fillText('ব্রডব্যান্ড ইন্টারনেট সার্ভিস প্রোভাইডার', W / 2, y + 60);

      // Sub-bar top border
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, y + 84);
      ctx.lineTo(W - MARGIN_X, y + 84);
      ctx.stroke();

      // 3-column period bar
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.font = `700 17px ${fontStack}`;
      ctx.fillText(`মাস : ${monthLabel}`, MARGIN_X, y + 114);

      ctx.textAlign = 'center';
      ctx.font = `700 22px ${fontStack}`;
      ctx.fillText('দৈনিক আয় - ব্যয় হিসাব', W / 2, y + 116);

      ctx.textAlign = 'right';
      ctx.font = `700 17px ${fontStack}`;
      ctx.fillText(`তারিখ : ${dateRangeLabel}`, W - MARGIN_X, y + 114);

      // Sub-bar bottom border
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, y + 132);
      ctx.lineTo(W - MARGIN_X, y + 132);
      ctx.stroke();

      // Subtle section divider matching pb-4 border-b border-slate-200
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, y + 152);
      ctx.lineTo(W - MARGIN_X, y + 152);
      ctx.stroke();

      // Section Heading
      ctx.textAlign = 'left';
      ctx.fillStyle = '#334155';
      ctx.font = `700 16px ${fontStack}`;
      ctx.fillText('📑 বিস্তারিত লেনদেন তালিকা', MARGIN_X, y + 186);

      y = PAGE1_TABLE_START_Y;
    } else {
      // Clean minimal continuation header on page 2+
      ctx.textAlign = 'left';
      ctx.fillStyle = '#334155';
      ctx.font = `700 15px ${fontStack}`;
      ctx.fillText(`${companyName} — দৈনিক আয় - ব্যয় হিসাব (${monthLabel})`, MARGIN_X, y + 16);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748b';
      ctx.font = `500 14px ${fontStack}`;
      ctx.fillText(`পৃষ্ঠা ${toBengaliNumber(pageNum)} / ${toBengaliNumber(totalPages)}`, W - MARGIN_X, y + 16);

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, y + 28);
      ctx.lineTo(W - MARGIN_X, y + 28);
      ctx.stroke();

      y = CONT_TABLE_START_Y;
    }

    // Draw Empty State or Table Rows
    if (preparedRows.length === 0 && page.isFirst) {
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(MARGIN_X, y, CONTENT_W, 74);
      ctx.restore();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#94a3b8';
      ctx.font = `500 16px ${fontStack}`;
      ctx.fillText('এই মাসে কোনো লেনদেন পাওয়া যায়নি', W / 2, y + 43);
      y += 74;
    } else if (page.rows.length > 0 || page.showTotalRow) {
      if (page.rows.length > 0) {
        drawTableHeader(ctx, y);
        y += TABLE_HEADER_H;

        page.rows.forEach((row) => {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(MARGIN_X, y, CONTENT_W, row.height);
          drawVerticalTableBorders(ctx, y, row.height);

          ctx.fillStyle = '#0f172a';
          ctx.font = `500 16px ${fontStack}`;
          const midY = y + row.height / 2 + 6;

          ctx.textAlign = 'center';
          ctx.fillText(row.serial, COL_X.serial + COL_W.serial / 2, midY);
          ctx.fillText(row.date, COL_X.date + COL_W.date / 2, midY);

          ctx.textAlign = 'left';
          const descStartY = y + (row.height - row.descLines.length * LINE_H) / 2 + 16;
          row.descLines.forEach((line, idx) => {
            ctx.fillText(line, COL_X.desc + 10, descStartY + idx * LINE_H);
          });

          const refStartY = y + (row.height - row.refLines.length * LINE_H) / 2 + 16;
          row.refLines.forEach((line, idx) => {
            ctx.fillText(line, COL_X.ref + 10, refStartY + idx * LINE_H);
          });

          ctx.textAlign = 'center';
          if (row.incomeText) {
            ctx.fillText(row.incomeText, COL_X.income + COL_W.income / 2, midY);
          }
          if (row.expenseText) {
            ctx.fillText(row.expenseText, COL_X.expense + COL_W.expense / 2, midY);
          }
          ctx.fillText(row.statusText, COL_X.status + COL_W.status / 2, midY);

          y += row.height;
        });
      }

      if (page.showTotalRow) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(MARGIN_X, y, CONTENT_W, TOTAL_ROW_H);
        drawVerticalTableBorders(ctx, y, TOTAL_ROW_H, true);

        ctx.fillStyle = '#0f172a';
        ctx.font = `700 16px ${fontStack}`;
        const midY = y + 28;

        ctx.textAlign = 'right';
        ctx.fillText('মোট :', COL_X.income - 10, midY);

        ctx.textAlign = 'center';
        ctx.fillText(String(totalIncome), COL_X.income + COL_W.income / 2, midY);
        ctx.fillText(String(totalExpense), COL_X.expense + COL_W.expense / 2, midY);
        ctx.fillText('টাকা', COL_X.status + COL_W.status / 2, midY);

        y += TOTAL_ROW_H;
      }
    }

    // Bottom Totals Summary & Signature Footer
    if (page.showSummaryFooter) {
      const summaryStartY = y + 32;
      const boxW = 356;
      const boxX = W - MARGIN_X - boxW;

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(boxX, summaryStartY);
      ctx.lineTo(W - MARGIN_X, summaryStartY);
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 18px ${fontStack}`;
      ctx.fillText('টোটাল মাসিক আয় - ব্যয়', boxX, summaryStartY + 28);

      const amtBoxX = boxX + 168;
      const amtBoxW = 124;

      // Income row
      const incY = summaryStartY + 58;
      ctx.font = `500 17px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.fillText('টোটাল আয় -', boxX, incY);

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(amtBoxX, incY - 22, amtBoxW, 30);

      ctx.textAlign = 'right';
      ctx.fillText(String(totalIncome), amtBoxX + amtBoxW - 10, incY);
      ctx.fillText('টাকা', W - MARGIN_X, incY);

      // Expense row
      const expY = summaryStartY + 96;
      ctx.textAlign = 'left';
      ctx.fillText('টোটাল ব্যয় -', boxX, expY);

      ctx.strokeRect(amtBoxX, expY - 22, amtBoxW, 30);

      ctx.textAlign = 'right';
      ctx.fillText(String(totalExpense), amtBoxX + amtBoxW - 10, expY);
      ctx.fillText('টাকা', W - MARGIN_X, expY);

      // Divider
      const divY = summaryStartY + 114;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(boxX, divY);
      ctx.lineTo(W - MARGIN_X, divY);
      ctx.stroke();

      // Net row
      const netY = summaryStartY + 142;
      ctx.font = `700 18px ${fontStack}`;
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText('মোট =', boxX, netY);

      ctx.textAlign = 'right';
      ctx.fillText(String(netTotal), amtBoxX + amtBoxW - 10, netY);
      ctx.fillText('টাকা', W - MARGIN_X, netY);

      // Signature Footer
      const footerTopY = netY + 34;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, footerTopY);
      ctx.lineTo(W - MARGIN_X, footerTopY);
      ctx.stroke();

      const sigBaseY = footerTopY + 72;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.font = `500 16px ${fontStack}`;
      ctx.fillText('কম্পিউটার জেনারেটেড রিপোর্ট', MARGIN_X, sigBaseY);

      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(W - MARGIN_X - 200, sigBaseY - 26);
      ctx.lineTo(W - MARGIN_X, sigBaseY - 26);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#334155';
      ctx.font = `600 16px ${fontStack}`;
      ctx.fillText('কর্তৃপক্ষের স্বাক্ষর', W - MARGIN_X - 100, sigBaseY);
    }

    if (totalPages > 1) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.font = `500 13px ${fontStack}`;
      ctx.fillText(`পৃষ্ঠা ${toBengaliNumber(pageNum)} / ${toBengaliNumber(totalPages)}`, W - MARGIN_X, H - 36);
    }

    const imgData = canvas.toDataURL('image/png', 1.0);
    if (pIdx > 0) pdf.addPage();
    pdf.addImage(imgData, 'PNG', 0, 0, pdfW, pdfH, undefined, 'FAST');
  }

  const slug = fileNamePrefix.replace(/[^a-zA-Z0-9-_]/g, '-');
  const dateTag = new Date().toISOString().split('T')[0];
  pdf.save(`${slug}-${dateTag}.pdf`);
  return true;
}
