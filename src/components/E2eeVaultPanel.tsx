import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  Unlock
} from 'lucide-react';
import { Language } from '../types';
import { sounds } from '../utils/audio';
import {
  E2eeSelfTestResult,
  E2eeStatus,
  clearMasterVaultPassphrase,
  decryptTextWithPassphrase,
  encryptTextWithPassphrase,
  exportRecoveryKeyCode,
  getE2eeStatusSnapshot,
  importRecoveryKeyCode,
  isE2eeEnvelope,
  lockMasterVault,
  runE2eeSelfTest,
  setMasterVaultPassphrase,
  unlockMasterVault
} from '../utils/e2eeCrypto';

interface E2eeVaultPanelProps {
  lang: Language;
  isAdmin: boolean;
}

export const E2eeVaultPanel: React.FC<E2eeVaultPanelProps> = ({ lang, isAdmin }) => {
  const isBn = lang === 'bn';
  const [status, setStatus] = useState<E2eeStatus | null>(null);
  const [showManage, setShowManage] = useState(false);
  const [passInput, setPassInput] = useState('');
  const [passConfirm, setPassConfirm] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [exportedKey, setExportedKey] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selfTest, setSelfTest] = useState<E2eeSelfTestResult | null>(null);

  // End-to-End Message Encrypt / Decrypt Tool
  const [showTool, setShowTool] = useState(false);
  const [toolMode, setToolMode] = useState<'encrypt' | 'decrypt'>('encrypt');
  const [toolText, setToolText] = useState('');
  const [toolPass, setToolPass] = useState('');
  const [toolOutput, setToolOutput] = useState('');
  const [toolCopied, setToolCopied] = useState(false);

  const refreshStatus = async () => {
    const snap = await getE2eeStatusSnapshot();
    setStatus(snap);
  };

  useEffect(() => {
    void refreshStatus();
    const handler = () => { void refreshStatus(); };
    window.addEventListener('pcn-e2ee-status-changed', handler);
    return () => window.removeEventListener('pcn-e2ee-status-changed', handler);
  }, []);

  const flash = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    if (type === 'ok') sounds.playSuccess();
  };

  const handleRunSelfTest = async () => {
    sounds.playTap();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await runE2eeSelfTest();
      setSelfTest(res);
      flash(
        res.ok ? 'ok' : 'err',
        res.ok
          ? isBn
            ? `AES-256-GCM এনক্রিপশন ও SHA-256 অখণ্ডতা যাচাই সফল (${res.durationMs}ms)`
            : `AES-256-GCM round-trip & SHA-256 verified (${res.durationMs}ms)`
          : isBn
            ? 'এনক্রিপশন যাচাই ব্যর্থ হয়েছে'
            : 'Encryption verification failed'
      );
    } catch (e: any) {
      flash('err', e?.message || 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSetPassphrase = async () => {
    if (passInput.trim().length < 6) {
      flash('err', isBn ? 'পাসফ্রেজ কমপক্ষে ৬ অক্ষরের হতে হবে' : 'Passphrase must be at least 6 characters');
      return;
    }
    if (passInput.trim() !== passConfirm.trim()) {
      flash('err', isBn ? 'দুটি পাসফ্রেজ একই নয়' : 'Passphrases do not match');
      return;
    }
    setBusy(true);
    try {
      const res = await setMasterVaultPassphrase(passInput.trim());
      setPassInput('');
      setPassConfirm('');
      await refreshStatus();
      flash(
        'ok',
        isBn
          ? `জিরো-নলেজ মাস্টার ভল্ট চালু হয়েছে (Key ID: ${res.keyId})। এখন থেকে সব ক্লাউড ব্যাকআপ আপনার পাসফ্রেজে এনক্রিপ্টেড থাকবে।`
          : `Zero-knowledge master vault enabled (Key ID: ${res.keyId}).`
      );
    } catch (e: any) {
      flash('err', e?.message || 'Failed to set passphrase');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async () => {
    if (!passInput.trim()) {
      flash('err', isBn ? 'মাস্টার পাসফ্রেজ লিখুন' : 'Enter your master passphrase');
      return;
    }
    setBusy(true);
    try {
      const ok = await unlockMasterVault(passInput.trim());
      if (ok) {
        setPassInput('');
        await refreshStatus();
        flash('ok', isBn ? 'মাস্টার ভল্ট সফলভাবে আনলক হয়েছে' : 'Master vault unlocked');
      } else {
        flash('err', isBn ? 'ভুল মাস্টার পাসফ্রেজ' : 'Incorrect master passphrase');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLock = () => {
    sounds.playTap();
    lockMasterVault();
    flash('ok', isBn ? 'মাস্টার ভল্ট লক করা হয়েছে — মেমোরি থেকে কি মুছে ফেলা হয়েছে' : 'Vault locked — key wiped from memory');
  };

  const handleDisableMaster = () => {
    sounds.playTap();
    clearMasterVaultPassphrase();
    flash(
      'ok',
      isBn
        ? 'মাস্টার পাসফ্রেজ সরানো হয়েছে; এখন অটো ডিভাইস AES-256-GCM কি সক্রিয় আছে।'
        : 'Master passphrase cleared; auto device AES-256-GCM key active.'
    );
  };

  const handleExportRecoveryKey = async () => {
    sounds.playTap();
    setBusy(true);
    try {
      const code = await exportRecoveryKeyCode();
      setExportedKey(code);
      flash('ok', isBn ? 'রিকভারি কি প্রস্তুত — নিরাপদ জায়গায় সংরক্ষণ করুন' : 'Recovery key ready — store safely');
    } catch (e: any) {
      flash('err', e?.message || 'Failed to export recovery key');
    } finally {
      setBusy(false);
    }
  };

  const handleImportRecoveryKey = async () => {
    if (!recoveryInput.trim()) {
      flash('err', isBn ? 'রিকভারি কি পেস্ট করুন' : 'Paste your recovery key');
      return;
    }
    setBusy(true);
    try {
      const res = await importRecoveryKeyCode(recoveryInput.trim());
      setRecoveryInput('');
      await refreshStatus();
      flash('ok', isBn ? `রিকভারি কি ইমপোর্ট সফল (Key ID: ${res.keyId})` : `Recovery key imported (${res.keyId})`);
    } catch (e: any) {
      flash('err', e?.message || 'Invalid recovery key');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyText = async (txt: string, type: 'key' | 'tool') => {
    try {
      await navigator.clipboard.writeText(txt);
      if (type === 'key') {
        setCopiedKey(true);
        setTimeout(() => setCopiedKey(false), 2000);
      } else {
        setToolCopied(true);
        setTimeout(() => setToolCopied(false), 2000);
      }
      sounds.playSuccess();
    } catch {}
  };

  const handleRunMessageTool = async () => {
    if (!toolText.trim() || !toolPass.trim()) {
      flash('err', isBn ? 'বার্তা এবং গোপন পাসফ্রেজ উভয়ই লিখুন' : 'Enter both text and secret passphrase');
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      if (toolMode === 'encrypt') {
        const env = await encryptTextWithPassphrase(toolText.trim(), toolPass.trim());
        setToolOutput(JSON.stringify(env));
        flash('ok', isBn ? 'বার্তা AES-256-GCM দিয়ে এনক্রিপ্ট হয়েছে' : 'Message encrypted with AES-256-GCM');
      } else {
        const parsed = JSON.parse(toolText.trim());
        if (!isE2eeEnvelope(parsed)) {
          throw new Error(isBn ? 'অবৈধ এনক্রিপ্টেড বার্তা' : 'Invalid encrypted message');
        }
        const plain = await decryptTextWithPassphrase(parsed, toolPass.trim());
        setToolOutput(plain);
        flash('ok', isBn ? 'বার্তা সফলভাবে ডিক্রিপ্ট ও অখণ্ডতা যাচাই হয়েছে' : 'Message decrypted & verified');
      }
    } catch (e: any) {
      flash('err', e?.message || 'Operation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-3.5 rounded-2xl bg-slate-900 text-white border border-emerald-500/40 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4 text-emerald-300" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs font-extrabold text-white flex items-center gap-1.5 flex-wrap">
              <span>{isBn ? 'এন্ড-টু-এন্ড এনক্রিপশন (E2EE) ভল্ট' : 'End-to-End Encryption (E2EE) Vault'}</span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 text-[9px] font-black font-mono">
                AES-256-GCM
              </span>
            </h4>
            <p className="text-[10.5px] text-emerald-100/80 leading-snug mt-0.5">
              {status?.hasMasterPassphrase
                ? status.isMasterUnlocked
                  ? isBn
                    ? `মাস্টার পাসফ্রেজ সক্রিয় ও আনলকড · Key ID: ${status.masterKeyId}`
                    : `Master passphrase active & unlocked · Key ID: ${status.masterKeyId}`
                  : isBn
                    ? `মাস্টার ভল্ট লক করা আছে · Key ID: ${status.masterKeyId}`
                    : `Master vault locked · Key ID: ${status.masterKeyId}`
                : isBn
                  ? `ক্লাউড ব্যাকআপ স্বয়ংক্রিয়ভাবে এনক্রিপ্টেড · Key ID: ${status?.deviceKeyId || '...'}`
                  : `Cloud backups automatically encrypted · Key ID: ${status?.deviceKeyId || '...'}`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleRunSelfTest}
          disabled={busy}
          className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black shrink-0 cursor-pointer disabled:opacity-50"
        >
          {isBn ? 'যাচাই করুন' : 'Verify'}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
        <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-center">
          <p className="text-emerald-300 font-black">AES-256</p>
          <p className="text-slate-300 mt-0.5">{isBn ? 'GCM সাইফার' : 'GCM Cipher'}</p>
        </div>
        <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-center">
          <p className="text-emerald-300 font-black">120,000x</p>
          <p className="text-slate-300 mt-0.5">PBKDF2-SHA256</p>
        </div>
        <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-center">
          <p className="text-emerald-300 font-black">SHA-256</p>
          <p className="text-slate-300 mt-0.5">{isBn ? 'অখণ্ডতা চেক' : 'Integrity Check'}</p>
        </div>
      </div>

      {selfTest && (
        <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-[10px] font-mono space-y-1">
          <div className="flex items-center justify-between text-emerald-300 font-bold">
            <span className="flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{selfTest.ok ? 'ROUND-TRIP VERIFIED' : 'CHECK FAILED'}</span>
            </span>
            <span>{selfTest.durationMs}ms</span>
          </div>
          <p className="text-slate-300 truncate">IV: {selfTest.ivSample} · Hash: {selfTest.sha256}</p>
          <p className="text-emerald-200/80 truncate">CT: {selfTest.ciphertextSample}</p>
        </div>
      )}

      {feedback && (
        <div
          className={`p-2.5 rounded-xl text-[11px] font-bold border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
              : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {isAdmin && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setShowManage((v) => !v);
            }}
            className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-extrabold text-white flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-300" />
            <span>{isBn ? 'কি ও পাসফ্রেজ ব্যবস্থাপনা' : 'Keys & Passphrase'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setShowTool((v) => !v);
            }}
            className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-extrabold text-white flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
            <span>{isBn ? 'সিক্রেট মেসেজ টুল' : 'Secret Message Tool'}</span>
          </button>
        </div>
      )}

      {isAdmin && showManage && (
        <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-700 space-y-3">
          {status?.hasMasterPassphrase ? (
            <div className="space-y-2">
              {status.isMasterUnlocked ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleLock}
                    className="flex-1 py-2 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>{isBn ? 'ভল্ট লক করুন' : 'Lock Vault'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDisableMaster}
                    className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    {isBn ? 'পাসফ্রেজ সরান' : 'Remove Passphrase'}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <input
                    type="password"
                    value={passInput}
                    onChange={(e) => setPassInput(e.target.value)}
                    placeholder={isBn ? 'মাস্টার পাসফ্রেজ দিয়ে আনলক করুন...' : 'Enter master passphrase...'}
                    className="w-full h-9 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleUnlock}
                    className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>{isBn ? 'মাস্টার ভল্ট আনলক করুন' : 'Unlock Master Vault'}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[10.5px] text-slate-300 leading-snug">
                {isBn
                  ? 'নিজের গোপন মাস্টার পাসফ্রেজ সেট করুন — এটি কখনো সার্ভারে পাঠানো হয় না; শুধু আপনার ডিভাইসেই এনক্রিপ্ট/ডিক্রিপ্ট হয়।'
                  : 'Set your secret master passphrase — never sent to any server; encryption happens strictly on your device.'}
              </p>
              <input
                type="password"
                value={passInput}
                onChange={(e) => setPassInput(e.target.value)}
                placeholder={isBn ? 'নতুন মাস্টার পাসফ্রেজ (কমপক্ষে ৬ অক্ষর)' : 'New master passphrase (min 6 chars)'}
                className="w-full h-9 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
              />
              <input
                type="password"
                value={passConfirm}
                onChange={(e) => setPassConfirm(e.target.value)}
                placeholder={isBn ? 'পাসফ্রেজ পুনরায় লিখুন' : 'Confirm passphrase'}
                className="w-full h-9 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleSetPassphrase}
                className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
              >
                {isBn ? 'মাস্টার পাসফ্রেজ চালু করুন' : 'Enable Master Passphrase'}
              </button>
            </div>
          )}

          {/* Portable Backup Recovery Key */}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-bold text-amber-300">
                {isBn ? 'অন্য ডিভাইসের জন্য রিকভারি কি' : 'Cross-Device Recovery Key'}
              </span>
              <button
                type="button"
                onClick={handleExportRecoveryKey}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[10px] font-bold cursor-pointer"
              >
                {isBn ? 'কি দেখুন' : 'Show Key'}
              </button>
            </div>
            {exportedKey && (
              <div className="p-2 rounded-lg bg-slate-900 border border-amber-500/40 flex items-center gap-2">
                <span className="text-[10px] font-mono text-amber-100 break-all flex-1">{exportedKey}</span>
                <button
                  type="button"
                  onClick={() => handleCopyText(exportedKey, 'key')}
                  className="px-2 py-1 rounded bg-amber-500 text-slate-950 text-[10px] font-black shrink-0 cursor-pointer flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedKey ? (isBn ? 'কপি' : 'Copied') : isBn ? 'কপি' : 'Copy'}</span>
                </button>
              </div>
            )}
            <div className="flex gap-1.5">
              <input
                type="text"
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
                placeholder="PCNKEY-XXXX-..."
                className="flex-1 h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-[10.5px] font-mono text-white"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleImportRecoveryKey}
                className="px-3 h-8 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[10px] font-bold shrink-0 cursor-pointer"
              >
                {isBn ? 'ইমপোর্ট' : 'Import'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isAdmin && showTool && (
        <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-700 space-y-2.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => { setToolMode('encrypt'); setToolOutput(''); }}
              className={`flex-1 py-1.5 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                toolMode === 'encrypt' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {isBn ? 'এনক্রিপ্ট করুন' : 'Encrypt'}
            </button>
            <button
              type="button"
              onClick={() => { setToolMode('decrypt'); setToolOutput(''); }}
              className={`flex-1 py-1.5 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                toolMode === 'decrypt' ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {isBn ? 'ডিক্রিপ্ট করুন' : 'Decrypt'}
            </button>
          </div>
          <textarea
            rows={2}
            value={toolText}
            onChange={(e) => setToolText(e.target.value)}
            placeholder={
              toolMode === 'encrypt'
                ? isBn ? 'গোপন বার্তা বা নোট লিখুন...' : 'Enter secret text...'
                : isBn ? 'এনক্রিপ্টেড কোড (PCN_E2EE_V1) পেস্ট করুন...' : 'Paste encrypted JSON...'
            }
            className="w-full p-2 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-white"
          />
          <input
            type="password"
            value={toolPass}
            onChange={(e) => setToolPass(e.target.value)}
            placeholder={isBn ? 'গোপন পাসফ্রেজ (কমপক্ষে ৪ অক্ষর)' : 'Secret passphrase (min 4 chars)'}
            className="w-full h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-white"
          />
          <button
            type="button"
            disabled={busy}
            onClick={handleRunMessageTool}
            className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{toolMode === 'encrypt' ? (isBn ? 'লক / এনক্রিপ্ট করুন' : 'Encrypt Now') : isBn ? 'খুলুন / ডিক্রিপ্ট করুন' : 'Decrypt Now'}</span>
          </button>
          {toolOutput && (
            <div className="p-2 rounded-lg bg-slate-900 border border-emerald-500/40 space-y-1.5">
              <p className="text-[10px] font-mono text-emerald-200 break-all max-h-24 overflow-y-auto">{toolOutput}</p>
              <button
                type="button"
                onClick={() => handleCopyText(toolOutput, 'tool')}
                className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>{toolCopied ? (isBn ? 'কপি হয়েছে' : 'Copied') : isBn ? 'কপি করুন' : 'Copy Output'}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
