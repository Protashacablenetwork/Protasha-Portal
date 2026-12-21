import { NotificationItem } from '../types';
import { getHijriDate } from './hijriDate';
import { toBengaliNumber } from './formatters';

export interface NotificationCardStat {
  label: string;
  value: string;
  accent?: 'gold' | 'white';
}

export interface NotificationCardPayload {
  categoryLabel: string;
  locationLabel?: string;
  timeLabel: string;
  badgeText?: string;
  title: string;
  body?: string;
  stats?: [NotificationCardStat, NotificationCardStat, NotificationCardStat];
  footerLeft: string;
  footerRight: string;
  kind?: 'fasting' | 'prayer' | 'weather' | 'alert' | 'ticket' | 'info';
}

function roundRectPath(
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

function drawMoonIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0.35 * Math.PI, 1.75 * Math.PI, false);
  ctx.arc(cx + r * 0.42, cy - r * 0.36, r * 0.68, 1.5 * Math.PI, 0.52 * Math.PI, true);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawPinIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.25, r * 0.62, Math.PI, 0, false);
  ctx.quadraticCurveTo(cx + r * 0.62, cy + r * 0.3, cx, cy + r * 0.95);
  ctx.quadraticCurveTo(cx - r * 0.62, cy + r * 0.3, cx - r * 0.62, cy - r * 0.25);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.25, r * 0.22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawBellIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.1, r * 0.55, Math.PI, 0, false);
  ctx.lineTo(cx + r * 0.72, cy + r * 0.52);
  ctx.lineTo(cx - r * 0.72, cy + r * 0.52);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.78, r * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = String(text || '').replace(/\r/g, '').trim();
  if (!clean) return [];
  const paragraphs = clean.split('\n').map((p) => p.trim()).filter(Boolean);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) {
          lines.push(current);
          if (lines.length >= maxLines) break;
        }
        current = word;
      }
    }
    if (lines.length >= maxLines) break;
    if (current) {
      lines.push(current);
      if (lines.length >= maxLines) break;
    }
  }

  if (lines.length > maxLines) {
    lines.length = maxLines;
  }

  // Add ellipsis if truncated
  if (lines.length === maxLines && paragraphs.join(' ').length > lines.join(' ').length + 3) {
    let last = lines[maxLines - 1];
    while (last.length > 4 && ctx.measureText(`${last}...`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last.trim()}...`;
  }

  return lines;
}

function fitTextSingleLine(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const clean = String(text || '').trim();
  if (!clean) return '';
  if (ctx.measureText(clean).width <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 3 && ctx.measureText(`${cut}...`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trim()}...`;
}

async function ensureBengaliFontLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 260)),
    ]);
  } catch {}
}

export function buildCardPayloadFromNotificationItem(item: NotificationItem): NotificationCardPayload {
  const now = new Date();
  const sData = item.sehriIftarData;
  const isFasting = Boolean(sData || item.isFastingAlert);
  const formattedTime =
    item.timeBn ||
    `${toBengaliNumber(now.getDate())} ${now.toLocaleString('bn-BD', { month: 'short' })}, ${toBengaliNumber(
      now.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true })
    )}`;
  const hijri = getHijriDate(now);

  if (isFasting && sData) {
    const slotLabel =
      sData.slotType === 'sehri_reminder'
        ? 'সেহরি কাউন্টডাউন'
        : sData.slotType === 'sehri_time'
          ? 'সেহরি শেষ'
          : sData.slotType === 'iftar_reminder'
            ? 'ইফতার কাউন্টডাউন'
            : sData.slotType === 'iftar_time'
              ? 'ইফতারের সময়'
              : 'সেহরি ও ইফতার সময়সূচী';

    return {
      categoryLabel: slotLabel,
      locationLabel: sData.districtBn || item.districtBn || 'ঢাকা',
      timeLabel: formattedTime,
      badgeText: 'নতুন',
      title: item.titleBn || `আজকের সেহরি ও ইফতারের সময়সূচী — ${sData.districtBn || 'ঢাকা'}`,
      stats: [
        { label: 'সেহরি শেষ', value: sData.sehriEndBn, accent: 'gold' },
        { label: 'ফজর শুরু', value: sData.fajrBn, accent: 'white' },
        { label: 'আজকের ইফতার', value: sData.iftarBn, accent: 'gold' },
      ],
      footerLeft: sData.hijriDateBn || hijri.formattedBn,
      footerRight: 'লাইভ সময়সূচী দেখুন  >',
      kind: 'fasting',
    };
  }

  const cleanBody = (item.bodyBn || item.messageBn || item.bodyEn || '')
    .replace(/পরামর্শ:\s*(পরামর্শ:|সতর্কবার্তা:|সতর্কতা:|সুসংবাদ:|বার্তা:)/g, '$1')
    .trim();

  let categoryLabel = 'প্রত্যাশা বার্তা';
  let kind: NotificationCardPayload['kind'] = 'info';
  if (item.isWeatherAlert || item.type === 'weather') {
    categoryLabel = 'আবহাওয়া বুলেটিন';
    kind = 'weather';
  } else if (item.isPrayerAlert) {
    categoryLabel = 'সালাতের সময়সূচী';
    kind = 'prayer';
  } else if (item.type === 'alert') {
    categoryLabel = 'জরুরি সতর্কবার্তা';
    kind = 'alert';
  } else if (item.type === 'offer') {
    categoryLabel = 'বিশেষ ঘোষণা';
  }

  return {
    categoryLabel,
    locationLabel: item.districtBn || 'প্রত্যাশা নেটওয়ার্ক',
    timeLabel: formattedTime,
    badgeText: 'নতুন',
    title: item.titleBn || item.titleEn || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক',
    body: cleanBody || 'নতুন বার্তা এসেছে — বিস্তারিত দেখতে ট্যাপ করুন।',
    footerLeft: item.date || hijri.formattedBn,
    footerRight: 'বিস্তারিত দেখুন  >',
    kind,
  };
}

export async function renderNotificationCardDataUrl(payload: NotificationCardPayload): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  await ensureBengaliFontLoaded();

  const width = 1080;
  const height = 540;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  const fontStack = `'Hind Siliguri', 'Noto Sans Bengali', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif`;

  // Outer canvas subtle deep emerald/dark backdrop so rounded card pops cleanly in any OS theme
  ctx.fillStyle = '#021b15';
  ctx.fillRect(0, 0, width, height);

  const pad = 16;
  const cardX = pad;
  const cardY = pad;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  const cardRadius = 34;

  // Main emerald card gradient (matching screenshot exact deep emerald palette)
  const cardGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
  if (payload.kind === 'alert') {
    cardGrad.addColorStop(0, '#073c31');
    cardGrad.addColorStop(0.55, '#052b23');
    cardGrad.addColorStop(1, '#021b16');
  } else {
    cardGrad.addColorStop(0, '#053b30');
    cardGrad.addColorStop(0.55, '#042a22');
    cardGrad.addColorStop(1, '#021c17');
  }

  roundRectPath(ctx, cardX, cardY, cardW, cardH, cardRadius);
  ctx.fillStyle = cardGrad;
  ctx.fill();

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.42)';
  ctx.stroke();

  const innerX = cardX + 42;
  const innerW = cardW - 84;
  const gold = '#facc15';
  const brightGold = '#fde047';
  const mintMuted = 'rgba(167, 243, 208, 0.72)';

  // --- ROW 1: Header Metadata ---
  const row1Y = cardY + 60;

  // Right side first so left text knows exact maxWidth
  ctx.font = `700 24px ${fontStack}`;
  ctx.textBaseline = 'middle';

  const badgeStr = payload.badgeText || 'নতুন';
  const badgeW = ctx.measureText(badgeStr).width;
  const badgeX = innerX + innerW - badgeW;

  ctx.fillStyle = brightGold;
  ctx.fillText(badgeStr, badgeX, row1Y);

  ctx.font = `600 23px ${fontStack}`;
  const timeStr = payload.timeLabel || '';
  const timeW = ctx.measureText(timeStr).width;
  const timeX = badgeX - 18 - timeW;
  ctx.fillStyle = mintMuted;
  ctx.fillText(timeStr, timeX, row1Y);

  // Left side icon + category + dot + pin + location
  let cursorX = innerX + 14;
  if (payload.kind === 'fasting' || payload.kind === 'prayer') {
    drawMoonIcon(ctx, cursorX, row1Y, 13, brightGold);
  } else {
    drawBellIcon(ctx, cursorX, row1Y, 13, brightGold);
  }
  cursorX += 26;

  const availableLeftW = Math.max(240, timeX - cursorX - 18);
  ctx.font = `700 25px ${fontStack}`;
  ctx.fillStyle = brightGold;

  if (payload.locationLabel) {
    const locMaxW = Math.min(180, availableLeftW * 0.36);
    const catMaxW = Math.max(140, availableLeftW - locMaxW - 44);
    const catText = fitTextSingleLine(ctx, payload.categoryLabel, catMaxW);
    ctx.fillText(catText, cursorX, row1Y);
    cursorX += ctx.measureText(catText).width + 14;

    ctx.fillStyle = 'rgba(253, 224, 71, 0.8)';
    ctx.fillText('•', cursorX, row1Y);
    cursorX += 22;

    drawPinIcon(ctx, cursorX + 6, row1Y, 11, brightGold);
    cursorX += 24;

    const locText = fitTextSingleLine(ctx, payload.locationLabel, Math.max(70, timeX - cursorX - 14));
    ctx.fillStyle = brightGold;
    ctx.fillText(locText, cursorX, row1Y);
  } else {
    const catText = fitTextSingleLine(ctx, payload.categoryLabel, availableLeftW);
    ctx.fillText(catText, cursorX, row1Y);
  }

  // --- ROW 2: Main Title ---
  ctx.font = `700 37px ${fontStack}`;
  ctx.fillStyle = '#ffffff';
  const titleLines = wrapTextLines(ctx, payload.title, innerW, payload.stats ? 1 : 2);
  let titleY = cardY + 130;
  if (titleLines.length === 1) {
    ctx.fillText(fitTextSingleLine(ctx, payload.title, innerW), innerX, titleY);
  } else {
    titleY = cardY + 116;
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, innerX, titleY + idx * 44);
    });
  }

  // --- ROW 3: Inner Rounded Strip / Box ---
  const boxY = titleLines.length > 1 ? cardY + 196 : cardY + 178;
  const boxH = titleLines.length > 1 ? 210 : 224;
  const boxRadius = 24;

  roundRectPath(ctx, innerX, boxY, innerW, boxH, boxRadius);
  ctx.fillStyle = '#011e18';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.28)';
  ctx.stroke();

  if (payload.stats && payload.stats.length === 3) {
    const colW = innerW / 3;
    payload.stats.forEach((stat, idx) => {
      const colX = innerX + colW * idx;
      const centerX = colX + colW / 2;

      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(colX, boxY + 22);
        ctx.lineTo(colX, boxY + boxH - 22);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.25)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.textAlign = 'center';
      ctx.font = `600 24px ${fontStack}`;
      ctx.fillStyle = mintMuted;
      ctx.fillText(fitTextSingleLine(ctx, stat.label, colW - 24), centerX, boxY + boxH * 0.34);

      ctx.font = `700 36px ${fontStack}`;
      ctx.fillStyle = stat.accent === 'white' ? '#ffffff' : gold;
      ctx.fillText(fitTextSingleLine(ctx, stat.value, colW - 24), centerX, boxY + boxH * 0.67);
    });
    ctx.textAlign = 'left';
  } else {
    // Rich dark emerald message box for general broadcasts / popups / tickets / prayer
    ctx.font = `500 25px ${fontStack}`;
    ctx.fillStyle = 'rgba(226, 252, 243, 0.94)';
    const maxBodyLines = titleLines.length > 1 ? 4 : 4;
    const bodyLines = wrapTextLines(ctx, payload.body || '', innerW - 52, maxBodyLines);
    const lineHeight = 38;
    const totalTextH = Math.max(1, bodyLines.length) * lineHeight;
    const startY = boxY + Math.max(36, (boxH - totalTextH) / 2 + lineHeight / 2 - 4);
    bodyLines.forEach((line, idx) => {
      ctx.fillText(line, innerX + 26, startY + idx * lineHeight);
    });
  }

  // --- ROW 4: Footer Row ---
  const footerY = cardY + cardH - 46;
  ctx.font = `700 24px ${fontStack}`;
  ctx.fillStyle = brightGold;
  const rightStr = payload.footerRight || 'বিস্তারিত দেখুন  >';
  const rightW = ctx.measureText(rightStr).width;
  ctx.fillText(rightStr, innerX + innerW - rightW, footerY);

  ctx.font = `600 24px ${fontStack}`;
  ctx.fillStyle = 'rgba(167, 243, 208, 0.85)';
  const leftStr = fitTextSingleLine(ctx, payload.footerLeft, Math.max(180, innerW - rightW - 28));
  ctx.fillText(leftStr, innerX, footerY);

  try {
    const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
    if (jpegUrl && jpegUrl.startsWith('data:image/jpeg')) {
      return jpegUrl;
    }
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}
