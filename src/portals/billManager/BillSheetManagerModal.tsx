import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_MONTHS,
  BILL_SERVICE_TYPES,
  BillSheetOverrides,
  clearBillSheetCaches,
  getActiveSheetLink,
  getDefaultSheetLink,
  getSheetOverrides,
  normalizeGoogleSheetLink,
  saveSheetOverridesToCloud
} from './constants';
import { BillServiceType, ToastState } from './types';
import { copyTextToClipboard, fetchSheetRecordsFast } from './utils';

interface BillSheetManagerModalProps {
  isOpen: boolean;
  initialService: BillServiceType;
  initialMonth: string;
  adminName?: string;
  onClose: () => void;
  onLinksChanged: (service: BillServiceType, month: string) => void;
  showToast: (message: string, type?: ToastState['type']) => void;
}

function formatCompactSheetLabel(url: string): string {
  if (!url) return 'কোনো শিট লিংক যুক্ত নেই';
  const idMatch = url.match(/\/spreadsheets\/d\/(?:e\/)?([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    const id = idMatch[1];
    const shortId = id.length > 18 ? `${id.slice(0, 10)}...${id.slice(-6)}` : id;
    const gidMatch = url.match(/[?&#]gid=(\d+)/);
    return `Sheet ID: ${shortId}${gidMatch ? ` (gid:${gidMatch[1]})` : ''}`;
  }
  return url.length > 46 ? `${url.slice(0, 44)}...` : url;
}

export const BillSheetManagerModal: React.FC<BillSheetManagerModalProps> = ({
  isOpen,
  initialService,
  initialMonth,
  adminName,
  onClose,
  onLinksChanged,
  showToast
}) => {
  const [activeService, setActiveService] = useState<BillServiceType>(initialService);
  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth);
  const [overrides, setOverrides] = useState<BillSheetOverrides>(() => getSheetOverrides());
  const [linkInput, setLinkInput] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmRemoveMonth, setConfirmRemoveMonth] = useState<string | null>(null);
  const [copiedMonth, setCopiedMonth] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const editorCardRef = useRef<HTMLDivElement | null>(null);

  const resolveLinkWithOverrides = (
    currentOverrides: BillSheetOverrides,
    service: BillServiceType,
    month: string
  ): string => {
    const svcMap = currentOverrides[service];
    if (svcMap && Object.prototype.hasOwnProperty.call(svcMap, month)) {
      return svcMap[month] || '';
    }
    return getDefaultSheetLink(service, month);
  };

  useEffect(() => {
    if (!isOpen) return;
    const freshOverrides = getSheetOverrides();
    setOverrides(freshOverrides);
    setActiveService(initialService);
    setSelectedMonth(initialMonth);
    setLinkInput(resolveLinkWithOverrides(freshOverrides, initialService, initialMonth));
    setInputError(null);
    setTestResult(null);
    setConfirmRemoveMonth(null);
  }, [isOpen, initialService, initialMonth]);

  const serviceCounts = useMemo(() => {
    const map: Record<BillServiceType, number> = {
      'নেট বিল': 0,
      'ডিস বিল': 0,
      'নেট সংযোগ': 0,
      'বকেয়া বিল': 0
    };
    for (const svc of BILL_SERVICE_TYPES) {
      let count = 0;
      for (const m of ALL_MONTHS) {
        if (resolveLinkWithOverrides(overrides, svc, m)) count++;
      }
      map[svc] = count;
    }
    return map;
  }, [overrides]);

  if (!isOpen) return null;

  const handleSelectService = (svc: BillServiceType) => {
    setActiveService(svc);
    setLinkInput(resolveLinkWithOverrides(overrides, svc, selectedMonth));
    setInputError(null);
    setTestResult(null);
    setConfirmRemoveMonth(null);
  };

  const handleSelectMonth = (month: string, focusInput = false) => {
    setSelectedMonth(month);
    setLinkInput(resolveLinkWithOverrides(overrides, activeService, month));
    setInputError(null);
    setTestResult(null);
    setConfirmRemoveMonth(null);
    if (focusInput) {
      editorCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      window.setTimeout(() => inputRef.current?.focus(), 140);
    }
  };

  const persistOverrides = async (
    nextOverrides: BillSheetOverrides,
    affectedService: BillServiceType,
    affectedMonth: string,
    successToast: string
  ) => {
    setIsSaving(true);
    try {
      const saved = await saveSheetOverridesToCloud(nextOverrides, adminName);
      setOverrides(saved);
      clearBillSheetCaches(affectedService, affectedMonth);
      onLinksChanged(affectedService, affectedMonth);
      showToast(successToast, 'success');
    } catch (err) {
      console.warn('[BillSheetManager] Failed saving overrides to cloud:', err);
      showToast('⚠️ লোকাল সেভ হয়েছে, তবে ক্লাউড সিঙ্ক ব্যর্থ হয়েছে। ইন্টারনেট চেক করুন।', 'warning');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestLink = async () => {
    setInputError(null);
    setTestResult(null);
    const normalized = normalizeGoogleSheetLink(linkInput);
    if (!normalized.ok) {
      setInputError(normalized.error);
      return;
    }
    setIsTesting(true);
    try {
      const records = await fetchSheetRecordsFast(normalized.url, activeService, { forceFresh: true });
      if (!records) {
        setTestResult({
          ok: false,
          message: '❌ শিট পড়া যায়নি। শিটটি "Anyone with the link can view" হিসেবে শেয়ার করা আছে কিনা দেখুন।'
        });
      } else if (records.length === 0) {
        setTestResult({
          ok: true,
          message: 'ℹ️ শিট সংযুক্ত হয়েছে (তবে এখনো কোনো গ্রাহক সারি পাওয়া যায়নি)।'
        });
      } else {
        setTestResult({
          ok: true,
          message: `✅ শিট সফলভাবে যাচাই হয়েছে — ${records.length} জন গ্রাহকের তথ্য পাওয়া গেছে।`
        });
      }
    } catch {
      setTestResult({
        ok: false,
        message: '❌ শিট লিংক যাচাই করতে ব্যর্থ হয়েছে। লিংক ও শেয়ার পারমিশন চেক করুন।'
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setInputError(null);
    const normalized = normalizeGoogleSheetLink(linkInput);
    if (!normalized.ok) {
      setInputError(normalized.error);
      return;
    }

    const nextOverrides: BillSheetOverrides = { ...overrides };
    const svcMap = { ...(nextOverrides[activeService] || {}) };
    const defaultLink = getDefaultSheetLink(activeService, selectedMonth);

    if (defaultLink && normalized.url === defaultLink) {
      delete svcMap[selectedMonth];
    } else {
      svcMap[selectedMonth] = normalized.url;
    }

    if (Object.keys(svcMap).length > 0) {
      nextOverrides[activeService] = svcMap;
    } else {
      delete nextOverrides[activeService];
    }

    setLinkInput(normalized.url);
    await persistOverrides(
      nextOverrides,
      activeService,
      selectedMonth,
      `✅ ${activeService} (${selectedMonth}) শিট লিংক সেভ ও সিঙ্ক হয়েছে`
    );
  };

  const handleRemoveMonthLink = async (month: string) => {
    const nextOverrides: BillSheetOverrides = { ...overrides };
    const svcMap = { ...(nextOverrides[activeService] || {}) };
    const defaultLink = getDefaultSheetLink(activeService, month);

    if (defaultLink) {
      // Explicitly mark removed so fallback to built-in default is blocked
      svcMap[month] = '';
    } else {
      delete svcMap[month];
    }

    if (Object.keys(svcMap).length > 0) {
      nextOverrides[activeService] = svcMap;
    } else {
      delete nextOverrides[activeService];
    }

    setConfirmRemoveMonth(null);
    if (month === selectedMonth) {
      setLinkInput('');
      setTestResult(null);
      setInputError(null);
    }

    await persistOverrides(
      nextOverrides,
      activeService,
      month,
      `🗑️ ${activeService} (${month}) শিট লিংক বাদ দেওয়া হয়েছে`
    );
  };

  const handleRestoreDefault = async (month: string) => {
    const nextOverrides: BillSheetOverrides = { ...overrides };
    const svcMap = { ...(nextOverrides[activeService] || {}) };
    delete svcMap[month];

    if (Object.keys(svcMap).length > 0) {
      nextOverrides[activeService] = svcMap;
    } else {
      delete nextOverrides[activeService];
    }

    const restoredUrl = getDefaultSheetLink(activeService, month);
    if (month === selectedMonth) {
      setLinkInput(restoredUrl);
      setTestResult(null);
      setInputError(null);
    }

    await persistOverrides(
      nextOverrides,
      activeService,
      month,
      `↩️ ${activeService} (${month}) ডিফল্ট শিট লিংক ফিরিয়ে আনা হয়েছে`
    );
  };

  const handleCopyMonthLink = async (month: string, url: string) => {
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedMonth(month);
      window.setTimeout(() => setCopiedMonth(null), 1600);
      showToast(`📋 ${month} মাসের শিট লিংক কপি হয়েছে`, 'success');
    } else {
      showToast('❌ লিংক কপি করা যায়নি', 'error');
    }
  };

  const currentMonthUrl = resolveLinkWithOverrides(overrides, activeService, selectedMonth);
  const currentMonthHasOverride = Boolean(
    overrides[activeService] &&
      Object.prototype.hasOwnProperty.call(overrides[activeService], selectedMonth)
  );

  return (
    <div
      className="bm-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
    >
      <div
        className="bm-modal-content"
        style={{ maxWidth: 620, width: '100%', padding: '18px' }}
        role="dialog"
        aria-modal="true"
        aria-label="গুগল শিট লিংক ম্যানেজার"
      >
        <div className="bm-modal-header" style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>🔗 গুগল শিট লিংক ম্যানেজার</span>
            <span
              style={{
                fontSize: 10,
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'var(--bm-primary-soft)',
                color: 'var(--bm-primary)',
                border: '1px solid var(--bm-border-color)'
              }}
            >
              ADMIN ONLY
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="বন্ধ করুন"
            style={{
              background: 'var(--bm-bg-input)',
              border: '1px solid var(--bm-border-color)',
              borderRadius: 10,
              minWidth: 40,
              minHeight: 40,
              fontSize: 16,
              fontWeight: 700,
              cursor: 'pointer',
              color: 'var(--bm-text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            ✕
          </button>
        </div>

        <p
          style={{
            fontSize: 12,
            color: 'var(--bm-text-secondary)',
            marginBottom: 12,
            lineHeight: 1.5
          }}
        >
          শুধুমাত্র এডমিন এখান থেকে যেকোনো সেবা ও মাসের গুগল শিট লিংক যোগ, পরিবর্তন বা বাদ দিতে পারবেন। পরিবর্তন করলে সকল ডিভাইসে স্বয়ংক্রিয়ভাবে আপডেট হয়ে যাবে।
        </p>

        {/* Service Selector Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 8,
            marginBottom: 14
          }}
        >
          {BILL_SERVICE_TYPES.map((svc) => {
            const active = svc === activeService;
            return (
              <button
                key={svc}
                type="button"
                onClick={() => handleSelectService(svc)}
                style={{
                  minHeight: 44,
                  padding: '8px 12px',
                  borderRadius: 12,
                  border: active
                    ? '2px solid var(--bm-primary)'
                    : '1px solid var(--bm-border-color)',
                  background: active ? 'var(--bm-primary-soft)' : 'var(--bm-bg-input)',
                  color: active ? 'var(--bm-primary)' : 'var(--bm-text-primary)',
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  fontFamily: 'inherit'
                }}
              >
                <span>{svc}</span>
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 800,
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: active ? 'var(--bm-primary)' : 'var(--bm-bg-card)',
                    color: active ? '#fff' : 'var(--bm-text-secondary)'
                  }}
                >
                  {serviceCounts[svc]}/12
                </span>
              </button>
            );
          })}
        </div>

        {/* Add / Update Form Card */}
        <form
          ref={editorCardRef as any}
          onSubmit={handleSaveLink}
          style={{
            background: 'var(--bm-bg-input)',
            border: '1px solid var(--bm-border-color)',
            borderRadius: 14,
            padding: 12,
            marginBottom: 14
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 8
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label
                htmlFor="bm-sheet-month-select"
                style={{ fontSize: 12, fontWeight: 800, color: 'var(--bm-text-primary)' }}
              >
                মাস নির্বাচন:
              </label>
              <select
                id="bm-sheet-month-select"
                value={selectedMonth}
                onChange={(e) => handleSelectMonth(e.target.value)}
                style={{
                  minHeight: 40,
                  padding: '6px 10px',
                  borderRadius: 10,
                  border: '1px solid var(--bm-border-color)',
                  background: 'var(--bm-bg-card)',
                  color: 'var(--bm-text-primary)',
                  fontWeight: 700,
                  fontSize: 12,
                  fontFamily: 'inherit'
                }}
              >
                {ALL_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <span
              style={{
                fontSize: 10,
                fontWeight: 800,
                padding: '3px 8px',
                borderRadius: 999,
                background: !currentMonthUrl
                  ? 'rgba(239, 68, 68, 0.12)'
                  : currentMonthHasOverride
                  ? 'rgba(245, 158, 11, 0.16)'
                  : 'rgba(16, 185, 129, 0.14)',
                color: !currentMonthUrl
                  ? '#dc2626'
                  : currentMonthHasOverride
                  ? '#b45309'
                  : '#059669'
              }}
            >
              {!currentMonthUrl
                ? currentMonthHasOverride
                  ? 'বাদ দেওয়া হয়েছে'
                  : 'লিংক নেই'
                : currentMonthHasOverride
                ? 'কাস্টম লিংক'
                : 'ডিফল্ট সক্রিয়'}
            </span>
          </div>

          <label
            htmlFor="bm-sheet-url-input"
            style={{
              display: 'block',
              fontSize: 11,
              fontWeight: 700,
              color: 'var(--bm-text-secondary)',
              marginBottom: 6
            }}
          >
            Google Sheet লিংক ({activeService} • {selectedMonth}):
          </label>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              ref={inputRef}
              id="bm-sheet-url-input"
              type="text"
              value={linkInput}
              onChange={(e) => {
                setLinkInput(e.target.value);
                setInputError(null);
                setTestResult(null);
              }}
              placeholder="https://docs.google.com/spreadsheets/d/.../edit"
              style={{
                flex: 1,
                minHeight: 44,
                padding: '8px 12px',
                borderRadius: 10,
                border: '1px solid var(--bm-border-color)',
                background: 'var(--bm-bg-card)',
                color: 'var(--bm-text-primary)',
                fontSize: 12,
                fontFamily: 'inherit',
                outline: 'none'
              }}
            />
            {linkInput && (
              <button
                type="button"
                onClick={() => {
                  setLinkInput('');
                  setInputError(null);
                  setTestResult(null);
                  inputRef.current?.focus();
                }}
                title="ইনপুট খালি করুন"
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  borderRadius: 10,
                  border: '1px solid var(--bm-border-color)',
                  background: 'var(--bm-bg-card)',
                  color: 'var(--bm-text-secondary)',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                ✕
              </button>
            )}
          </div>

          {inputError && (
            <div
              style={{
                marginTop: 8,
                padding: '7px 10px',
                borderRadius: 8,
                background: '#fee2e2',
                color: '#991b1b',
                fontSize: 11,
                fontWeight: 700
              }}
            >
              ⚠️ {inputError}
            </div>
          )}

          {testResult && (
            <div
              style={{
                marginTop: 8,
                padding: '7px 10px',
                borderRadius: 8,
                background: testResult.ok ? 'rgba(16, 185, 129, 0.14)' : '#fee2e2',
                color: testResult.ok ? '#047857' : '#991b1b',
                fontSize: 11,
                fontWeight: 700
              }}
            >
              {testResult.message}
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 8,
              marginTop: 10
            }}
          >
            <button
              type="button"
              onClick={() => void handleTestLink()}
              disabled={isTesting || isSaving || !linkInput.trim()}
              className="bm-modal-btn secondary"
              style={{ minHeight: 44, opacity: isTesting || !linkInput.trim() ? 0.6 : 1 }}
            >
              {isTesting ? '⏳ টেস্ট হচ্ছে...' : '🔍 লিংক টেস্ট করুন'}
            </button>

            <button
              type="submit"
              disabled={isSaving || isTesting}
              className="bm-modal-btn primary"
              style={{ minHeight: 44, opacity: isSaving ? 0.65 : 1 }}
            >
              {isSaving ? '⏳ সেভ হচ্ছে...' : '💾 যোগ / সেভ করুন'}
            </button>
          </div>
        </form>

        {/* 12-Month Sheet Link Directory */}
        <div
          style={{
            fontSize: 12,
            fontWeight: 800,
            color: 'var(--bm-text-primary)',
            marginBottom: 8,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <span>📋 {activeService} — ১২ মাসের শিট তালিকা</span>
          <span style={{ fontSize: 11, color: 'var(--bm-text-muted)' }}>
            সক্রিয়: {serviceCounts[activeService]} / 12
          </span>
        </div>

        <div
          style={{
            maxHeight: 280,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            paddingRight: 2
          }}
        >
          {ALL_MONTHS.map((month) => {
            const activeUrl = resolveLinkWithOverrides(overrides, activeService, month);
            const defaultUrl = getDefaultSheetLink(activeService, month);
            const hasOverride = Boolean(
              overrides[activeService] &&
                Object.prototype.hasOwnProperty.call(overrides[activeService], month)
            );
            const isSelected = month === selectedMonth;
            const isConfirmingRemove = confirmRemoveMonth === month;

            const statusBadge = !activeUrl
              ? {
                  label: hasOverride ? 'বাদ দেওয়া' : 'লিংক নেই',
                  bg: 'rgba(239, 68, 68, 0.12)',
                  color: '#dc2626'
                }
              : hasOverride
              ? {
                  label: 'কাস্টম',
                  bg: 'rgba(245, 158, 11, 0.16)',
                  color: '#b45309'
                }
              : {
                  label: 'ডিফল্ট',
                  bg: 'rgba(16, 185, 129, 0.14)',
                  color: '#059669'
                };

            return (
              <div
                key={month}
                style={{
                  border: isSelected
                    ? '1.5px solid var(--bm-primary)'
                    : '1px solid var(--bm-border-color)',
                  background: isSelected ? 'var(--bm-primary-soft)' : 'var(--bm-bg-input)',
                  borderRadius: 12,
                  padding: '9px 11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13, color: 'var(--bm-text-primary)' }}>
                        {month}
                      </strong>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: 999,
                          background: statusBadge.bg,
                          color: statusBadge.color
                        }}
                      >
                        {statusBadge.label}
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: 'var(--bm-text-secondary)',
                        marginTop: 2,
                        wordBreak: 'break-all'
                      }}
                    >
                      {formatCompactSheetLabel(activeUrl)}
                    </div>
                  </div>
                </div>

                {isConfirmingRemove ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      paddingTop: 4,
                      borderTop: '1px dashed var(--bm-border-color)'
                    }}
                  >
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#dc2626' }}>
                      {month} মাসের লিংক বাদ দেবেন?
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleRemoveMonthLink(month)}
                        style={{
                          minHeight: 36,
                          padding: '0 10px',
                          borderRadius: 8,
                          border: 'none',
                          background: '#dc2626',
                          color: '#fff',
                          fontSize: 11,
                          fontWeight: 800,
                          cursor: 'pointer',
                          fontFamily: 'inherit'
                        }}
                      >
                        হ্যাঁ, বাদ দিন
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => setConfirmRemoveMonth(null)}
                        style={{
                          minHeight: 36,
                          padding: '0 10px',
                          borderRadius: 8,
                          border: '1px solid var(--bm-border-color)',
                          background: 'var(--bm-bg-card)',
                          color: 'var(--bm-text-primary)',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                          fontFamily: 'inherit'
                        }}
                      >
                        বাতিল
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => handleSelectMonth(month, true)}
                      style={{
                        minHeight: 36,
                        padding: '0 10px',
                        borderRadius: 8,
                        border: '1px solid var(--bm-border-color)',
                        background: 'var(--bm-bg-card)',
                        color: 'var(--bm-primary)',
                        fontSize: 11,
                        fontWeight: 800,
                        cursor: 'pointer',
                        fontFamily: 'inherit'
                      }}
                    >
                      ✏️ {activeUrl ? 'পরিবর্তন' : 'যোগ করুন'}
                    </button>

                    {activeUrl && (
                      <button
                        type="button"
                        onClick={() => void handleCopyMonthLink(month, activeUrl)}
                        style={{
                          minHeight: 36,
                          padding: '0 10px',
                          borderRadius: 8,
                          border: '1px solid var(--bm-border-color)',
                          background: 'var(--bm-bg-card)',
                          color: 'var(--bm-text-primary)',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                          fontFamily: 'inherit'
                        }}
                      >
                        {copiedMonth === month ? '✓ কপি হয়েছে' : '📋 কপি'}
                      </button>
                    )}

                    {activeUrl && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => setConfirmRemoveMonth(month)}
                        style={{
                          minHeight: 36,
                          padding: '0 10px',
                          borderRadius: 8,
                          border: '1px solid rgba(239, 68, 68, 0.35)',
                          background: 'rgba(239, 68, 68, 0.1)',
                          color: '#dc2626',
                          fontSize: 11,
                          fontWeight: 800,
                          cursor: 'pointer',
                          fontFamily: 'inherit'
                        }}
                      >
                        🗑️ বাদ দিন
                      </button>
                    )}

                    {hasOverride && defaultUrl && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleRestoreDefault(month)}
                        style={{
                          minHeight: 36,
                          padding: '0 10px',
                          borderRadius: 8,
                          border: '1px solid rgba(16, 185, 129, 0.35)',
                          background: 'rgba(16, 185, 129, 0.1)',
                          color: '#059669',
                          fontSize: 11,
                          fontWeight: 800,
                          cursor: 'pointer',
                          fontFamily: 'inherit'
                        }}
                      >
                        ↩️ ডিফল্ট ফিরান
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="bm-modal-btn-row" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="bm-modal-btn primary"
            onClick={onClose}
            disabled={isSaving}
            style={{ gridColumn: 'span 2', minHeight: 44 }}
          >
            বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
};
