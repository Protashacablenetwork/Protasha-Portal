import http from 'http';
import express from 'express';
import cors from 'cors';
import compression from 'compression';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { initializeApp as initializeAdminApp, getApps as getAdminApps, getApp as getAdminApp, cert as adminCert } from 'firebase-admin/app';
import { getMessaging as getAdminMessaging } from 'firebase-admin/messaging';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = http.createServer(app);
const port = process.env.PORT || 3000;
const hasValidBuild = (dir: string) => {
    const htmlPath = path.join(__dirname, dir, 'index.html');
    if (!fs.existsSync(htmlPath)) return false;
    try {
        const html = fs.readFileSync(htmlPath, 'utf-8');
        const assetRefs = [...html.matchAll(/(?:src|href)=["']\.?\/(assets\/[^"']+)["']/g)].map((m) =>
            m[1].split(/[?#]/)[0]
        );
        if (assetRefs.length === 0) return false;
        return assetRefs.every((rel) => fs.existsSync(path.join(__dirname, dir, rel)));
    } catch {
        return false;
    }
};
const resolvedBuildDir = hasValidBuild('dist')
    ? 'dist'
    : (hasValidBuild('HTDOCS_UPLOAD') ? 'HTDOCS_UPLOAD' : (hasValidBuild('docs') ? 'docs' : null));
const isExplicitDev = process.env.NODE_ENV === 'development' || process.env.npm_lifecycle_event === 'dev' || process.env.DISABLE_HMR === 'true';
const isProd = !isExplicitDev && resolvedBuildDir !== null;
const buildDir = resolvedBuildDir || 'dist';

app.disable('x-powered-by');
app.set('trust proxy', true);

const parseCorsAllowedOrigins = (): Set<string> => {
    const allowed = new Set<string>(['https://protashaprotal.page.gd']);
    const rawEnv = [process.env.CORS_ALLOWED_ORIGINS || '', process.env.APP_URL || ''].join(',');
    for (const entry of rawEnv.split(/[\s,]+/)) {
        const clean = entry.trim();
        if (!clean) continue;
        try {
            const u = new URL(clean);
            if (u.protocol === 'https:' || ((u.hostname === 'localhost' || u.hostname === '127.0.0.1') && u.protocol === 'http:')) {
                allowed.add(u.origin.toLowerCase());
            }
        } catch {}
    }
    return allowed;
};

const corsAllowedOrigins = parseCorsAllowedOrigins();

const isOriginPermittedForCors = (origin: string | undefined): boolean => {
    if (!origin) return true;
    try {
        const u = new URL(origin);
        const norm = u.origin.toLowerCase();
        if (corsAllowedOrigins.has(norm)) return true;
        if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
        return false;
    } catch {
        return false;
    }
};

app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    const origin = req.get('origin');
    if (origin) {
        const reqHost = (req.get('x-forwarded-host')?.split(',')[0] || req.get('host') || '').split(':')[0].trim().toLowerCase();
        let sameHost = false;
        try {
            sameHost = Boolean(reqHost) && new URL(origin).hostname.toLowerCase() === reqHost;
        } catch {}
        if (!sameHost && !isOriginPermittedForCors(origin)) {
            if (req.method === 'OPTIONS') {
                return res.status(403).end();
            }
            if (req.path.startsWith('/api/')) {
                return res.status(403).json({ success: false, code: 'cors_origin_denied', message: 'Origin not permitted.' });
            }
        }
    }
    next();
});

app.use(
    cors({
        origin: (origin, callback) => {
            if (!origin || isOriginPermittedForCors(origin)) {
                return callback(null, true);
            }
            return callback(null, false);
        },
        methods: ['GET', 'POST', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Accept', 'X-Requested-With'],
        maxAge: 86400,
    })
);
app.use(compression());
app.use(express.json({ limit: '16mb' }));
app.use(express.urlencoded({ extended: true, limit: '16mb' }));

// Safe browser security headers (iFrame-compatible for AI Studio preview)
app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
});

const normalizeIp = (raw: string): string => {
    let clean = String(raw || '').trim();
    if (!clean) return '';
    if (clean.includes(',')) {
        clean = clean.split(',')[0].trim();
    }
    if (clean.startsWith('::ffff:')) {
        clean = clean.slice(7);
    }
    return clean;
};

const isPrivateOrLoopbackIp = (ip: string): boolean => {
    if (!ip || ip === '::1' || ip === 'localhost') return true;
    if (ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) {
        return true;
    }
    if (ip.startsWith('172.')) {
        const second = Number(ip.split('.')[1]);
        if (!Number.isNaN(second) && second >= 16 && second <= 31) return true;
    }
    const lower = ip.toLowerCase();
    return lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:');
};

// API: Resolve caller's client IP safely from proxy/socket headers
app.get('/api/client-ip', (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const candidates = [
        req.headers['cf-connecting-ip'],
        req.headers['true-client-ip'],
        req.headers['x-forwarded-for'],
        req.headers['x-real-ip'],
        req.ip,
        req.socket?.remoteAddress
    ];

    let resolvedIp = '';
    for (const c of candidates) {
        const val = Array.isArray(c) ? c[0] : c;
        const normalized = normalizeIp(String(val || ''));
        if (normalized) {
            resolvedIp = normalized;
            break;
        }
    }

    return res.json({
        success: true,
        ip: resolvedIp || 'unknown',
        isPrivate: isPrivateOrLoopbackIp(resolvedIp),
        userAgent: String(req.get('user-agent') || '').slice(0, 240)
    });
});

// ============================================================
// CYBER & BOT FIREWALL + RATE LIMITER + SERVER THREAT LOGS
// ============================================================
interface ServerThreatEntry {
    id: string;
    threatType: string;
    severity: 'critical' | 'high' | 'medium';
    titleBn: string;
    titleEn: string;
    details: string;
    ip: string;
    deviceId: string;
    deviceLabel: string;
    userAgent: string;
    target: string;
    blocked: boolean;
    actionTaken: string;
    source: 'client' | 'server';
    createdAt: string;
    timestamp: number;
}

const serverThreatLogs: ServerThreatEntry[] = [];
const blockedIpSet = new Set<string>();
const autoJailedIps = new Map<string, number>(); // ip -> blockedUntilMs
const apiRateWindows = new Map<string, number[]>(); // ip -> request timestamps

const resolveRequestIp = (req: express.Request): string => {
    const candidates = [
        req.headers['cf-connecting-ip'],
        req.headers['true-client-ip'],
        req.headers['x-forwarded-for'],
        req.headers['x-real-ip'],
        req.ip,
        req.socket?.remoteAddress
    ];
    for (const c of candidates) {
        const val = Array.isArray(c) ? c[0] : c;
        const normalized = normalizeIp(String(val || ''));
        if (normalized) return normalized;
    }
    return 'unknown';
};

const pushServerThreat = (entry: Omit<ServerThreatEntry, 'id' | 'createdAt' | 'timestamp'>) => {
    const now = Date.now();
    // Deduplicate bursts from same IP & threatType within 15 seconds
    const recentDup = serverThreatLogs.find(
        (item) =>
            item.ip === entry.ip &&
            item.threatType === entry.threatType &&
            item.target === entry.target &&
            now - item.timestamp < 15_000
    );
    if (recentDup) return;

    const fullEntry: ServerThreatEntry = {
        ...entry,
        id: `srv_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        createdAt: new Date(now).toISOString(),
        timestamp: now
    };
    serverThreatLogs.unshift(fullEntry);
    if (serverThreatLogs.length > 160) {
        serverThreatLogs.length = 160;
    }
};

const SCANNER_PATH_RE = /(\/\.env|\/\.git|\/wp-admin|\/wp-login\.php|\/phpmyadmin|\/etc\/passwd|\/xmlrpc\.php|\/cgi-bin|\.\.\/|\.\.\\|<\s*script|union(\s|%20|\+)+select|\$where|\$ne)/i;
const MALICIOUS_BOT_UA_RE = /(sqlmap|nikto|nmap|acunetix|masscan|zgrab|gobuster|dirbuster|nuclei|python-requests|python-urllib|curl\/|wget\/|scrapy|headlesschrome|phantomjs|selenium|puppeteer|playwright)/i;

app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    const clientIp = resolveRequestIp(req);
    const ua = String(req.get('user-agent') || '').slice(0, 220);
    const fullTarget = String(req.originalUrl || req.url || req.path || '').slice(0, 200);
    const isSecurityEndpoint = req.path.startsWith('/api/security/');
    const now = Date.now();

    // 1. Admin Blocked IP Enforcement (never lock out local loopback dev/health)
    if (!isPrivateOrLoopbackIp(clientIp) && blockedIpSet.has(clientIp) && !isSecurityEndpoint) {
        pushServerThreat({
            threatType: 'blocked_ip_access',
            severity: 'high',
            titleBn: 'ব্লক করা আইপি থেকে প্রবেশের চেষ্টা ব্যর্থ হয়েছে',
            titleEn: 'Access Blocked for Blacklisted IP',
            details: `অ্যাডমিন কর্তৃক ব্লক করা আইপি (${clientIp}) থেকে পুনরায় প্রবেশের চেষ্টা প্রতিরোধ করা হয়েছে।`,
            ip: clientIp,
            deviceId: 'server-firewall',
            deviceLabel: 'Server HTTP Firewall',
            userAgent: ua,
            target: fullTarget,
            blocked: true,
            actionTaken: 'HTTP 403 ব্লক',
            source: 'server'
        });
        return res.status(403).json({
            success: false,
            blocked: true,
            message: 'Access denied by network security firewall.'
        });
    }

    // 2. Temporary Auto-Jail Enforcement (rate flooders & scanner hits)
    const jailedUntil = autoJailedIps.get(clientIp) || 0;
    if (jailedUntil > now && !isSecurityEndpoint && req.path.startsWith('/api/')) {
        return res.status(429).json({
            success: false,
            blocked: true,
            retryAfterSec: Math.ceil((jailedUntil - now) / 1000),
            message: 'Too many suspicious requests. Temporarily blocked.'
        });
    } else if (jailedUntil > 0 && jailedUntil <= now) {
        autoJailedIps.delete(clientIp);
    }

    // 3. Vulnerability Scanner / Traversal / Injection URL Probe Protection
    let decodedTarget = fullTarget;
    try {
        decodedTarget = decodeURIComponent(fullTarget);
    } catch {}
    if (SCANNER_PATH_RE.test(fullTarget) || SCANNER_PATH_RE.test(decodedTarget)) {
        autoJailedIps.set(clientIp, now + 3 * 60 * 1000);
        pushServerThreat({
            threatType: 'automated_scanner',
            severity: 'critical',
            titleBn: 'সাইবার স্ক্যানার / অনুপ্রবেশ প্রোব ব্লক করা হয়েছে',
            titleEn: 'Vulnerability Scanner / Exploit Probe Blocked',
            details: `সন্দেহজনক রুট বা পেলোড প্রোব শনাক্ত: ${decodedTarget.slice(0, 120)}`,
            ip: clientIp,
            deviceId: 'server-firewall',
            deviceLabel: 'Server HTTP Firewall',
            userAgent: ua,
            target: fullTarget,
            blocked: true,
            actionTaken: 'HTTP 403 + ৩ মি. অটো-ব্লক',
            source: 'server'
        });
        return res.status(403).json({ success: false, message: 'Forbidden security probe blocked.' });
    }

    // 4. Malicious Bot / Scripted Scanner UA Filter on sensitive API endpoints
    if (req.path.startsWith('/api/') && !isSecurityEndpoint && req.path !== '/api/app-version' && MALICIOUS_BOT_UA_RE.test(ua)) {
        pushServerThreat({
            threatType: 'bot_detected',
            severity: 'high',
            titleBn: 'বট / স্ক্রিপ্ট API হামলা প্রতিরোধ করা হয়েছে',
            titleEn: 'Automated Bot API Request Blocked',
            details: `অস্বীকৃত বট User-Agent দিয়ে API এক্সেসের চেষ্টা: ${ua.slice(0, 120)}`,
            ip: clientIp,
            deviceId: 'server-firewall',
            deviceLabel: 'Server HTTP Firewall',
            userAgent: ua,
            target: fullTarget,
            blocked: true,
            actionTaken: 'বট রিকোয়েস্ট ব্লক (HTTP 403)',
            source: 'server'
        });
        return res.status(403).json({ success: false, message: 'Automated bot access is not permitted.' });
    }

    // 5. Per-IP API Sliding-Window Rate Limiter (prevents DDoS / burst flooding)
    if (req.path.startsWith('/api/') && !isSecurityEndpoint) {
        const bucket = (apiRateWindows.get(clientIp) || []).filter((ts) => now - ts < 60_000);
        bucket.push(now);
        apiRateWindows.set(clientIp, bucket);

        const maxPerMinute = req.path === '/api/upload' || req.path === '/api/fetch-sheet' ? 25 : 90;
        if (bucket.length > maxPerMinute) {
            autoJailedIps.set(clientIp, now + 3 * 60 * 1000);
            pushServerThreat({
                threatType: 'rate_limit_flood',
                severity: 'high',
                titleBn: 'অতিরিক্ত API রিকোয়েস্ট (DDoS/ফ্লাড) ব্লক করা হয়েছে',
                titleEn: 'API Rate-Limit Flood Blocked',
                details: `১ মিনিটে ${bucket.length}টি রিকোয়েস্ট পাঠানোয় অটো-রেট-লিমিটার সক্রিয় হয়েছে (${req.path})।`,
                ip: clientIp,
                deviceId: 'server-firewall',
                deviceLabel: 'Server Rate Limiter',
                userAgent: ua,
                target: fullTarget,
                blocked: true,
                actionTaken: 'HTTP 429 রেট-লিমিট ব্লক',
                source: 'server'
            });
            return res.status(429).json({ success: false, message: 'Rate limit exceeded. Please try again shortly.' });
        }
    }

    next();
});

// API: Fetch server-captured security threats & blocked IPs
app.get('/api/security/threats', (_req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
        success: true,
        threats: serverThreatLogs,
        blockedIps: Array.from(blockedIpSet)
    });
});

// API: Mirror client-detected cyber/bot attack to server memory log
app.post('/api/security/report', (req: express.Request, res: express.Response) => {
    try {
        const body = req.body || {};
        const clientIp = resolveRequestIp(req);
        const safeIp = String(body.ip && body.ip !== 'unknown' ? body.ip : clientIp).slice(0, 64);
        pushServerThreat({
            threatType: String(body.threatType || 'bot_detected').slice(0, 64),
            severity: body.severity === 'critical' || body.severity === 'medium' ? body.severity : 'high',
            titleBn: String(body.titleBn || 'সিকিউরিটি সতর্কতা').slice(0, 160),
            titleEn: String(body.titleEn || 'Security Alert').slice(0, 160),
            details: String(body.details || '').slice(0, 500),
            ip: safeIp,
            deviceId: String(body.deviceId || 'unknown-device').slice(0, 128),
            deviceLabel: String(body.deviceLabel || 'Unknown Browser').slice(0, 150),
            userAgent: String(body.userAgent || req.get('user-agent') || '').slice(0, 200),
            target: String(body.target || '').slice(0, 160),
            blocked: body.blocked !== false,
            actionTaken: String(body.actionTaken || 'প্রতিরোধকৃত (Blocked)').slice(0, 160),
            source: 'client'
        });
        res.json({ success: true });
    } catch {
        res.status(400).json({ success: false });
    }
});

// API: Block or Unblock attacker IP on server firewall
app.post('/api/security/block', (req: express.Request, res: express.Response) => {
    const action = String(req.body?.action || '').toLowerCase();
    const targetIp = normalizeIp(String(req.body?.ip || ''));
    if (!targetIp || targetIp === 'unknown' || isPrivateOrLoopbackIp(targetIp)) {
        return res.status(400).json({ success: false, message: 'Valid public IP required' });
    }
    if (action === 'block') {
        blockedIpSet.add(targetIp);
    } else if (action === 'unblock') {
        blockedIpSet.delete(targetIp);
        autoJailedIps.delete(targetIp);
    }
    res.json({ success: true, blockedIps: Array.from(blockedIpSet) });
});

app.post('/api/security/clear', (_req: express.Request, res: express.Response) => {
    serverThreatLogs.length = 0;
    res.json({ success: true });
});

// Ensure uploads directory exists (safe on read-only serverless containers)
const uploadDir = path.join(__dirname, 'public', 'uploads');
try {
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
    }
} catch {}

app.use('/uploads', express.static(uploadDir));

// API: Handle Image Uploads (hardened against path traversal & invalid file types)
app.post('/api/upload', (req: express.Request, res: express.Response) => {
    try {
        const { image, filename } = req.body || {};
        if (typeof image !== 'string' || typeof filename !== 'string' || !image || !filename) {
            return res.status(400).json({ success: false, message: 'Image and filename required' });
        }

        const safeBase = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
        if (!/\.(png|jpe?g|webp)$/i.test(safeBase)) {
            return res.status(400).json({ success: false, message: 'Only PNG, JPG, JPEG, and WEBP images allowed' });
        }

        const base64Data = image.replace(/^data:image\/(png|jpeg|jpg|webp);base64,/, '');
        const buffer = Buffer.from(base64Data, 'base64');
        if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
            return res.status(400).json({ success: false, message: 'Invalid image size' });
        }

        const filePath = path.resolve(uploadDir, safeBase);
        if (!filePath.startsWith(path.resolve(uploadDir) + path.sep)) {
            return res.status(403).json({ success: false, message: 'Invalid file path' });
        }

        fs.writeFileSync(filePath, buffer);
        res.json({ success: true, url: `/uploads/${safeBase}` });
    } catch (err) {
        console.error('Upload error:', err);
        res.status(500).json({ success: false, message: 'Server upload failed' });
    }
});

// API: Proxy for External Billing Summary (only when configured)
app.get('/api/ay-byay/external/summary', async (req: express.Request, res: express.Response) => {
    try {
        const targetUrl = process.env.EXTERNAL_BILLING_API_URL;
        if (!targetUrl) {
            return res.json({ success: false, message: 'External billing URL not configured' });
        }
        const response = await fetch(targetUrl, {
            headers: { 'Accept': 'application/json' },
        });

        if (!response.ok) {
            return res.status(response.status).json({ success: false, message: 'External service unavailable' });
        }

        const data = await response.json();
        res.json({ success: true, data });
    } catch (err) {
        console.error('Proxy error:', err);
        res.status(500).json({ success: false, message: 'External service unreachable' });
    }
});

// API: CORS-free Google Sheet CSV/XLSX Proxy for Bill Manager Pro (with fast in-memory micro-cache)
const sheetProxyCache = new Map<string, { buffer: Buffer; contentType: string; expiresAt: number }>();
const SHEET_CACHE_TTL_MS = 45 * 1000;

app.get('/api/fetch-sheet', async (req: express.Request, res: express.Response) => {
    const targetUrl = String(req.query.url || '').trim();
    const forceFresh = req.query.fresh === '1' || req.query.fresh === 'true';
    if (!targetUrl) {
        return res.status(400).json({ error: 'URL parameter is required' });
    }

    try {
        const parsed = new URL(targetUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return res.status(400).json({ error: 'Invalid URL protocol' });
        }
        const host = parsed.hostname.toLowerCase();
        const isAllowedHost =
            host === 'docs.google.com' ||
            host.endsWith('.googleusercontent.com') ||
            host === 'sheets.googleapis.com';
        if (!isAllowedHost) {
            return res.status(403).json({ error: 'Host not permitted' });
        }

        const cacheKey = parsed.toString();
        const now = Date.now();
        if (!forceFresh) {
            const cached = sheetProxyCache.get(cacheKey);
            if (cached && cached.expiresAt > now) {
                res.setHeader('Content-Type', cached.contentType);
                res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
                res.setHeader('X-Sheet-Cache', 'HIT');
                return res.send(cached.buffer);
            }
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        let response: Response;
        try {
            response = await fetch(cacheKey, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept-Encoding': 'gzip, deflate, br'
                },
                redirect: 'follow',
                signal: controller.signal
            });
        } finally {
            clearTimeout(timeoutId);
        }

        if (!response.ok) {
            return res.status(response.status).json({ error: `Failed to fetch from source: ${response.statusText}` });
        }

        const arrayBuffer = await response.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const upstreamCt = (response.headers.get('content-type') || '').toLowerCase();
        const isCsv =
            upstreamCt.includes('text/csv') ||
            upstreamCt.includes('text/plain') ||
            parsed.searchParams.get('format') === 'csv' ||
            parsed.searchParams.get('tqx')?.includes('out:csv');
        const contentType = isCsv
            ? 'text/csv; charset=utf-8'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

        if (buffer.length > 0 && !upstreamCt.includes('text/html')) {
            if (sheetProxyCache.size >= 60) {
                const oldestKey = sheetProxyCache.keys().next().value;
                if (oldestKey) sheetProxyCache.delete(oldestKey);
            }
            sheetProxyCache.set(cacheKey, { buffer, contentType, expiresAt: now + SHEET_CACHE_TTL_MS });
        }

        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.setHeader('X-Sheet-Cache', 'MISS');
        return res.send(buffer);
    } catch (err: any) {
        console.error('Error proxying sheet:', err);
        return res.status(500).json({ error: err?.message || 'Internal server error' });
    }
});

// API: App Version & Release Notes (No-cache live version check)
app.get('/api/app-version', (_req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const candidatePaths = [
        path.join(__dirname, 'public', 'version.json'),
        path.join(__dirname, buildDir, 'version.json')
    ];

    for (const filePath of candidatePaths) {
        try {
            if (fs.existsSync(filePath)) {
                const raw = fs.readFileSync(filePath, 'utf-8');
                const parsed = JSON.parse(raw);
                return res.json(parsed);
            }
        } catch {}
    }

    return res.json({
        version: '2.9.7',
        buildNumber: 297,
        releaseDate: '2026-12-19',
        titleBn: 'গুগল শিট ব্যাকআপ, লাইভ সেহরি-ইফতার বার ও নোটিফিকেশন উন্নতি',
        titleEn: 'Google Sheets Backup, Live Sehri-Iftar Bar & Notification Fixes',
        featuresBn: [],
        featuresEn: []
    });
});

// ============================================================
// FIREBASE CLOUD MESSAGING (FCM) BACKEND API & PUSH NOTIFICATIONS
// ============================================================
interface StoredFcmDevice {
    token: string;
    userId?: string;
    role?: string;
    platform?: 'web' | 'android' | 'ios';
    districtBn?: string;
    districtEn?: string;
    lat?: number;
    lon?: number;
    fastingReminderEnabled?: boolean;
    updatedAt: string;
}

interface StoredFcmBroadcast {
    id: string;
    title: string;
    body: string;
    imageUrl?: string;
    link: string;
    districtEn?: string;
    timestamp: number;
    createdAt: string;
}

const fcmTokenFilePath = path.join(__dirname, 'data', 'fcm_tokens.json');
const fcmBroadcastFilePath = path.join(__dirname, 'data', 'fcm_broadcasts.json');
const fcmFastingSentFilePath = path.join(__dirname, 'data', 'fcm_fasting_sent.json');
const registeredFcmDevices = new Map<string, StoredFcmDevice>();
const recentFcmBroadcasts: StoredFcmBroadcast[] = [];
const sentFastingEventKeys = new Map<string, number>();

const loadFcmTokensFromDisk = () => {
    try {
        if (fs.existsSync(fcmTokenFilePath)) {
            const raw = fs.readFileSync(fcmTokenFilePath, 'utf-8');
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                parsed.forEach((item) => {
                    if (item && typeof item.token === 'string' && item.token.trim().length > 10) {
                        registeredFcmDevices.set(item.token.trim(), {
                            token: item.token.trim(),
                            userId: typeof item.userId === 'string' ? item.userId : undefined,
                            role: typeof item.role === 'string' ? item.role : undefined,
                            platform: item.platform === 'android' || item.platform === 'ios' ? item.platform : 'web',
                            districtBn: typeof item.districtBn === 'string' ? item.districtBn : undefined,
                            districtEn: typeof item.districtEn === 'string' ? item.districtEn : undefined,
                            lat: typeof item.lat === 'number' && Number.isFinite(item.lat) ? item.lat : undefined,
                            lon: typeof item.lon === 'number' && Number.isFinite(item.lon) ? item.lon : undefined,
                            fastingReminderEnabled: typeof item.fastingReminderEnabled === 'boolean' ? item.fastingReminderEnabled : undefined,
                            updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
                        });
                    }
                });
            }
        }
        if (fs.existsSync(fcmBroadcastFilePath)) {
            const rawB = fs.readFileSync(fcmBroadcastFilePath, 'utf-8');
            const parsedB = JSON.parse(rawB);
            if (Array.isArray(parsedB)) {
                parsedB.slice(0, 30).forEach((b) => {
                    if (b && typeof b.id === 'string' && typeof b.title === 'string') {
                        recentFcmBroadcasts.push(b);
                    }
                });
            }
        }
        if (fs.existsSync(fcmFastingSentFilePath)) {
            const rawF = fs.readFileSync(fcmFastingSentFilePath, 'utf-8');
            const parsedF = JSON.parse(rawF);
            if (parsedF && typeof parsedF === 'object') {
                const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
                Object.entries(parsedF).forEach(([k, ts]) => {
                    const num = Number(ts);
                    if (Number.isFinite(num) && num > cutoff) {
                        sentFastingEventKeys.set(k, num);
                    }
                });
            }
        }
    } catch {}
};

const saveFcmTokensToDisk = () => {
    try {
        const dir = path.dirname(fcmTokenFilePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        const list = Array.from(registeredFcmDevices.values()).slice(-1000);
        fs.writeFileSync(fcmTokenFilePath, JSON.stringify(list, null, 2), 'utf-8');
    } catch {}
};

const saveFcmBroadcastsToDisk = () => {
    try {
        const dir = path.dirname(fcmBroadcastFilePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(fcmBroadcastFilePath, JSON.stringify(recentFcmBroadcasts.slice(0, 30), null, 2), 'utf-8');
    } catch {}
};

loadFcmTokensFromDisk();

let adminInitialized = false;
try {
    if (!getAdminApps().length) {
        const configPath = path.join(__dirname, 'firebase-applet-config.json');
        const fbConfig = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf-8')) : null;
        const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        if (serviceAccountRaw && serviceAccountRaw.trim().startsWith('{')) {
            const sa = JSON.parse(serviceAccountRaw);
            initializeAdminApp({
                credential: adminCert(sa),
                projectId: sa.project_id || fbConfig?.projectId,
                storageBucket: fbConfig?.storageBucket,
            });
            adminInitialized = true;
        } else if (fbConfig?.projectId && fbConfig.projectId !== 'remixed-project-id') {
            initializeAdminApp({
                projectId: fbConfig.projectId,
                storageBucket: fbConfig.storageBucket,
            });
            adminInitialized = true;
        }
    } else {
        adminInitialized = true;
    }
} catch (e) {
    console.warn('Firebase Admin SDK initialization notice:', e);
}

app.get('/api/fcm/status', (_req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
        success: true,
        adminInitialized,
        registeredDevices: registeredFcmDevices.size,
        webPushReady: true,
    });
});

app.post('/api/fcm/register-token', (req: express.Request, res: express.Response) => {
    try {
        const { token, userId, role, platform, districtBn, districtEn, lat, lon, fastingReminderEnabled } = req.body || {};
        if (typeof token === 'string' && token.trim().length > 10) {
            const cleanToken = token.trim();
            const existing = registeredFcmDevices.get(cleanToken);
            const parsedLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : existing?.lat;
            const parsedLon = typeof lon === 'number' && Number.isFinite(lon) ? lon : existing?.lon;
            registeredFcmDevices.set(cleanToken, {
                token: cleanToken,
                userId: typeof userId === 'string' && userId.trim() ? userId.trim().slice(0, 128) : existing?.userId,
                role: typeof role === 'string' && role.trim() ? role.trim().slice(0, 40) : existing?.role,
                platform: platform === 'android' || platform === 'ios' ? platform : 'web',
                districtBn: typeof districtBn === 'string' && districtBn.trim() ? districtBn.trim().slice(0, 80) : existing?.districtBn,
                districtEn: typeof districtEn === 'string' && districtEn.trim() ? districtEn.trim().slice(0, 80) : existing?.districtEn,
                lat: parsedLat,
                lon: parsedLon,
                fastingReminderEnabled: typeof fastingReminderEnabled === 'boolean' ? fastingReminderEnabled : existing?.fastingReminderEnabled,
                updatedAt: new Date().toISOString(),
            });
            if (registeredFcmDevices.size > 1000) {
                const firstKey = registeredFcmDevices.keys().next().value;
                if (firstKey) registeredFcmDevices.delete(firstKey);
            }
            saveFcmTokensToDisk();
            return res.json({ success: true, totalTokens: registeredFcmDevices.size });
        }
        return res.status(400).json({ success: false, message: 'Valid device FCM token required' });
    } catch (err: any) {
        return res.status(500).json({ success: false, message: err?.message || 'Failed to register token' });
    }
});

app.get('/api/fcm/recent', (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const nowMs = Date.now();
    const since = Number(req.query.since || 0);
    const reqDistrict = typeof req.query.districtEn === 'string' ? req.query.districtEn.trim().toLowerCase() : '';
    const filtered = (Number.isFinite(since) && since > 0
        ? recentFcmBroadcasts.filter((b) => b.timestamp > since)
        : recentFcmBroadcasts.slice(0, 10)
    ).filter((b) => {
        if (b.districtEn && reqDistrict && b.districtEn.toLowerCase() !== reqDistrict) return false;
        const ageMs = nowMs - Number(b.timestamp || 0);
        const id = String(b.id || '');
        if (id.startsWith('fasting_') || id.startsWith('prayer_')) return ageMs <= 45 * 60 * 1000;
        if (id.startsWith('weather-')) return ageMs <= 2 * 60 * 60 * 1000;
        return ageMs <= 6 * 60 * 60 * 1000;
    });
    return res.json({ success: true, items: filtered });
});

app.post('/api/fcm/unregister-token', (req: express.Request, res: express.Response) => {
    try {
        const { token } = req.body || {};
        if (typeof token === 'string' && registeredFcmDevices.delete(token.trim())) {
            saveFcmTokensToDisk();
        }
        return res.json({ success: true, totalTokens: registeredFcmDevices.size });
    } catch {
        return res.status(500).json({ success: false });
    }
});

const fcmMediaDir = path.join(__dirname, 'data', 'fcm_media');
const fcmMediaCache = new Map<string, { buffer: Buffer; mime: string }>();

const getRequestOrigin = (req: express.Request): string => {
    const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const proto = protoHeader === 'http' || protoHeader === 'https' ? protoHeader : 'https';
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    const envAppUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
        return `${proto}://${host}`;
    }
    if (envAppUrl) return envAppUrl;
    return host ? `${proto}://${host}` : '';
};

const storeFcmMediaDataUrl = (dataUrl: string, req: express.Request): string | undefined => {
    const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
    if (!match) return undefined;

    const rawType = match[1].toLowerCase();
    const ext = rawType === 'jpeg' ? 'jpg' : rawType;
    const mime = rawType === 'jpg' ? 'image/jpeg' : `image/${rawType}`;
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (!buffer.length || buffer.length > 2_500_000) return undefined;

    const fileName = `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    fcmMediaCache.set(fileName, { buffer, mime });
    if (fcmMediaCache.size > 80) {
        const oldestKey = fcmMediaCache.keys().next().value;
        if (oldestKey) fcmMediaCache.delete(oldestKey);
    }

    try {
        if (!fs.existsSync(fcmMediaDir)) {
            fs.mkdirSync(fcmMediaDir, { recursive: true });
        }
        fs.writeFileSync(path.join(fcmMediaDir, fileName), buffer);
        const existingFiles = fs
            .readdirSync(fcmMediaDir)
            .filter((f) => /^notif_[a-z0-9_]+\.(jpg|png|webp|gif)$/i.test(f))
            .map((f) => ({ name: f, mtime: fs.statSync(path.join(fcmMediaDir, f)).mtimeMs }))
            .sort((a, b) => a.mtime - b.mtime);
        while (existingFiles.length > 80) {
            const oldest = existingFiles.shift();
            if (oldest) {
                try {
                    fs.unlinkSync(path.join(fcmMediaDir, oldest.name));
                } catch {}
            }
        }
    } catch {}

    const origin = getRequestOrigin(req);
    return origin ? `${origin}/api/fcm/media/${fileName}` : `/api/fcm/media/${fileName}`;
};

const resolvePushImageUrl = (rawImage: unknown, req: express.Request): string | undefined => {
    if (typeof rawImage !== 'string') return undefined;
    const trimmed = rawImage.trim();
    if (!trimmed) return undefined;
    if (/^https?:\/\//i.test(trimmed)) {
        return trimmed.slice(0, 1500);
    }
    if (trimmed.startsWith('/')) {
        const origin = getRequestOrigin(req);
        return origin ? `${origin}${trimmed.slice(0, 500)}` : trimmed.slice(0, 500);
    }
    if (/^data:image\//i.test(trimmed)) {
        return storeFcmMediaDataUrl(trimmed, req);
    }
    return undefined;
};

app.get('/api/fcm/media/:fileName', (req: express.Request, res: express.Response) => {
    const fileName = path.basename(String(req.params.fileName || ''));
    if (!/^notif_[a-z0-9_]+\.(jpg|png|webp|gif)$/i.test(fileName)) {
        return res.status(400).send('Invalid media filename');
    }

    const ext = path.extname(fileName).slice(1).toLowerCase();
    const mimeMap: Record<string, string> = {
        jpg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
        gif: 'image/gif',
    };
    const mime = mimeMap[ext] || 'image/jpeg';

    const cached = fcmMediaCache.get(fileName);
    if (cached) {
        res.setHeader('Content-Type', cached.mime);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.send(cached.buffer);
    }

    const filePath = path.join(fcmMediaDir, fileName);
    if (fs.existsSync(filePath)) {
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.sendFile(filePath);
    }

    return res.status(404).send('Media not found');
});

app.post('/api/fcm/upload-media', (req: express.Request, res: express.Response) => {
    try {
        const { image } = req.body || {};
        const url = resolvePushImageUrl(image, req);
        if (!url) {
            return res.status(400).json({ success: false, message: 'Valid image required' });
        }
        return res.json({ success: true, url });
    } catch (err: any) {
        return res.status(500).json({ success: false, message: err?.message || 'Media upload failed' });
    }
});

app.post('/api/fcm/send', async (req: express.Request, res: express.Response) => {
    try {
        const { title, body, image, imageUrl, token, targetUserIds, data, broadcast } = req.body || {};
        if (!title || !body) {
            return res.status(400).json({ success: false, message: 'Title and body are required' });
        }

        const cleanTitle = String(title).trim().slice(0, 140);
        const cleanBody = String(body).trim().slice(0, 500);
        const candidateImage = image || imageUrl || (data && (data.image || data.imageUrl));
        const resolvedImageUrl = resolvePushImageUrl(candidateImage, req);
        const fcmHttpImageUrl =
            resolvedImageUrl && /^https?:\/\//i.test(resolvedImageUrl) ? resolvedImageUrl : undefined;

        const safeData: Record<string, string> =
            data && typeof data === 'object'
                ? Object.fromEntries(
                      Object.entries(data)
                          .filter(([, v]) => typeof v !== 'string' || !v.startsWith('data:image/'))
                          .map(([k, v]) => {
                              const key = String(k).slice(0, 64);
                              const maxLen = key === 'link' || key === 'image' || key === 'imageUrl' ? 1500 : 300;
                              return [key, String(v ?? '').slice(0, maxLen)];
                          })
                  )
                : {};
        if (!safeData.link) {
            safeData.link = '/#notifications';
        }
        safeData.title = cleanTitle;
        safeData.body = cleanBody;
        if (fcmHttpImageUrl) {
            safeData.image = fcmHttpImageUrl;
        } else if (resolvedImageUrl && resolvedImageUrl.startsWith('/')) {
            safeData.image = resolvedImageUrl;
        }

        const broadcastId = safeData.notificationId || safeData.popupId || safeData.ticketId || `fcm_${Date.now().toString(36)}`;
        if (broadcast !== false) {
            const nowMs = Date.now();
            recentFcmBroadcasts.unshift({
                id: broadcastId,
                title: cleanTitle,
                body: cleanBody,
                imageUrl: fcmHttpImageUrl || resolvedImageUrl || undefined,
                link: safeData.link,
                timestamp: nowMs,
                createdAt: new Date(nowMs).toISOString(),
            });
            if (recentFcmBroadcasts.length > 30) {
                recentFcmBroadcasts.length = 30;
            }
            saveFcmBroadcastsToDisk();
        }

        let targetTokens: string[] = [];
        if (typeof token === 'string' && token.trim()) {
            targetTokens = [token.trim()];
        } else if (Array.isArray(targetUserIds) && targetUserIds.length > 0 && broadcast !== true) {
            const idSet = new Set(targetUserIds.map((id) => String(id).trim()));
            targetTokens = Array.from(registeredFcmDevices.values())
                .filter((d) => d.userId && idSet.has(d.userId))
                .map((d) => d.token);
        } else {
            targetTokens = Array.from(registeredFcmDevices.keys());
        }

        let sentCount = 0;
        let failureCount = 0;
        let permissionError = false;

        if (adminInitialized && targetTokens.length > 0) {
            const messaging = getAdminMessaging(getAdminApp());
            // Send in chunks of 500 (FCM multicast limit)
            for (let i = 0; i < targetTokens.length; i += 500) {
                const chunkTokens = targetTokens.slice(i, i + 500);
                try {
                    const response = await messaging.sendEachForMulticast({
                        notification: {
                            title: cleanTitle,
                            body: cleanBody,
                            ...(fcmHttpImageUrl ? { imageUrl: fcmHttpImageUrl } : {}),
                        },
                        data: safeData,
                        android: {
                            priority: 'high',
                            notification: {
                                channelId: 'protyasha_messages',
                                sound: 'default',
                                defaultSound: true,
                                priority: 'high',
                                visibility: 'public',
                                ...(fcmHttpImageUrl ? { imageUrl: fcmHttpImageUrl } : {}),
                            },
                        },
                        webpush: {
                            headers: {
                                Urgency: 'high',
                            },
                            notification: {
                                title: cleanTitle,
                                body: cleanBody,
                                icon: '/bill-manager-logo.jpg',
                                badge: '/bill-manager-logo.jpg',
                                ...(fcmHttpImageUrl ? { image: fcmHttpImageUrl } : {}),
                            },
                            fcmOptions: {
                                link: safeData.link,
                            },
                        },
                        apns: {
                            payload: {
                                aps: {
                                    sound: 'default',
                                    ...(fcmHttpImageUrl ? { 'mutable-content': 1 } : {}),
                                },
                            },
                            ...(fcmHttpImageUrl
                                ? {
                                      fcmOptions: {
                                          imageUrl: fcmHttpImageUrl,
                                      },
                                  }
                                : {}),
                        },
                        tokens: chunkTokens,
                    });
                    sentCount += response.successCount;
                    failureCount += response.failureCount;

                    // Clean up expired or unregistered tokens
                    let pruned = false;
                    response.responses.forEach((r, idx) => {
                        if (!r.success && r.error) {
                            const code = r.error.code || '';
                            if (
                                code === 'messaging/registration-token-not-registered' ||
                                code === 'messaging/invalid-registration-token'
                            ) {
                                registeredFcmDevices.delete(chunkTokens[idx]);
                                pruned = true;
                            } else if (
                                code === 'messaging/authentication-error' ||
                                String(r.error.message || '').includes('PERMISSION_DENIED') ||
                                String(r.error.message || '').includes('default credentials')
                            ) {
                                permissionError = true;
                            }
                        }
                    });
                    if (pruned) saveFcmTokensToDisk();
                } catch (adminErr: any) {
                    const msg = String(adminErr?.message || '');
                    if (
                        msg.includes('PERMISSION_DENIED') ||
                        msg.includes('default credentials') ||
                        adminErr?.code === 'messaging/authentication-error'
                    ) {
                        permissionError = true;
                    }
                    failureCount += chunkTokens.length;
                    console.warn('FCM multicast dispatch notice:', msg);
                }
            }
        }

        return res.json({
            success: !permissionError,
            sentCount,
            failureCount,
            totalRegistered: registeredFcmDevices.size,
            adminInitialized,
            permissionError,
            imageUrl: fcmHttpImageUrl || resolvedImageUrl || null,
            message: permissionError
                ? 'Server lacks Firebase Cloud Messaging IAM/service-account permission.'
                : 'Notification dispatched to registered FCM devices.',
        });
    } catch (err: any) {
        console.error('FCM send error:', err);
        return res.status(500).json({ success: false, message: err?.message || 'Failed to send push notification' });
    }
});

// ============================================================
// MRAM BANGLADESH SMS OTP GATEWAY (SERVER-SIDE ONLY)
// ============================================================
type OtpPurpose = 'signup' | 'reset' | 'device';

interface ServerOtpSession {
    purpose: OtpPurpose;
    phone880: string;
    deviceId: string;
    salt: string;
    otpHash: string;
    expiresAt: number;
    cooldownUntil: number;
    wrongAttempts: number;
    verified: boolean;
    verifiedTokenHash: string | null;
    tokenConsumed: boolean;
}

const serverOtpSessions = new Map<string, ServerOtpSession>();
const smsPhoneRateMap = new Map<string, number[]>();
const smsIpRateMap = new Map<string, number[]>();
const SMS_COOLDOWN_MS = 30 * 1000;
const SMS_HOUR_MS = 60 * 60 * 1000;
const SMS_MAX_PER_PHONE_HOUR = 5;
const SMS_MAX_PER_IP_HOUR = 15;
const SMS_MAX_WRONG_VERIFY = 5;

interface SmsDiagState {
    lastOkAt: string | null;
    lastErrorCode: string | null;
    lastErrorDetail: string | null;
    lastErrorAt: string | null;
}

const smsDiagState: SmsDiagState = {
    lastOkAt: null,
    lastErrorCode: null,
    lastErrorDetail: null,
    lastErrorAt: null,
};

const stripEnvQuotes = (raw: string): string => raw.trim().replace(/^["']|["']$/g, '').trim();

const getMramConfig = () => ({
    apiKey: stripEnvQuotes(String(process.env.MRAM_SMS_API_KEY || '')),
    senderId: stripEnvQuotes(String(process.env.MRAM_SMS_SENDER_ID || '')).replace(/^\*/, '').trim(),
});

const isMramSmsConfigured = () => {
    const cfg = getMramConfig();
    return Boolean(cfg.apiKey && cfg.senderId);
};

const normalizeBdPhone880 = (raw: unknown): string | null => {
    const bnMap: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
    const ascii = String(raw ?? '').replace(/[০-৯]/g, (d) => bnMap[d] ?? d);
    const digits = ascii.replace(/\D/g, '');
    let candidate = digits;
    if (/^01[3-9]\d{8}$/.test(digits)) {
        candidate = `88${digits}`;
    } else if (/^1[3-9]\d{8}$/.test(digits)) {
        candidate = `880${digits}`;
    }
    return /^8801[3-9]\d{8}$/.test(candidate) ? candidate : null;
};

const maskBdPhone = (phone880: string): string => {
    const local = phone880.startsWith('88') ? phone880.slice(2) : phone880;
    if (local.length !== 11) return local;
    return `${local.slice(0, 3)}****${local.slice(-4)}`;
};

const hashOtpValue = (value: string, salt: string): string =>
    crypto.createHash('sha256').update(`${salt}:${value}`).digest('hex');

const safeHexEqual = (aHex: string, bHex: string): boolean => {
    if (!aHex || !bHex || aHex.length !== bHex.length) return false;
    try {
        return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
    } catch {
        return false;
    }
};

const pruneRateWindow = (map: Map<string, number[]>, key: string, now: number, windowMs: number): number[] => {
    const active = (map.get(key) || []).filter((ts) => now - ts < windowMs);
    if (active.length > 0) map.set(key, active);
    else map.delete(key);
    return active;
};

const sanitizeDeviceKey = (raw: unknown): string => {
    const cleaned = String(raw ?? '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
    return cleaned || 'unknown_device';
};

const cleanupExpiredOtpSessions = (now: number) => {
    if (serverOtpSessions.size < 200) return;
    serverOtpSessions.forEach((s, k) => {
        if (s.expiresAt < now || s.tokenConsumed) {
            serverOtpSessions.delete(k);
        }
    });
};

const MRAM_ERROR_MAP: Record<string, string> = {
    '1002': 'Sender ID / Masking not found or not approved.',
    '1003': 'API not found or invalid API key.',
    '1004': 'Message blocked as SPAM by gateway filter.',
    '1005': 'SMS gateway internal error.',
    '1006': 'SMS gateway internal error.',
    '1007': 'Insufficient SMS balance.',
    '1008': 'Empty SMS message.',
    '1009': 'Message type not set.',
    '1010': 'Invalid SMS API credentials.',
    '1011': 'Invalid SMS user ID.',
    '1012': 'Invalid recipient mobile number.',
    '1013': 'SMS API limit reached.',
    '1014': 'No matching approved SMS template.',
    '1015': 'SMS content validation failed.',
    '1016': 'Server IP address is not whitelisted in MRAM panel.',
};

const callMramEndpoint = async (
    method: 'POST' | 'GET',
    params: URLSearchParams
): Promise<{ ok: boolean; errorCode?: string; errorMessage?: string; rawHint?: string }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
        const url = method === 'GET'
            ? `https://sms.mram.com.bd/smsapi?${params.toString()}`
            : 'https://sms.mram.com.bd/smsapi';
        const resp = await fetch(url, {
            method,
            headers:
                method === 'POST'
                    ? {
                          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                          Accept: 'text/plain, application/json, */*',
                      }
                    : { Accept: 'text/plain, application/json, */*' },
            body: method === 'POST' ? params.toString() : undefined,
            signal: controller.signal,
        });
        const text = (await resp.text()).trim();
        if (!resp.ok) {
            return {
                ok: false,
                errorCode: 'sms_provider_http_error',
                errorMessage: `SMS provider returned HTTP ${resp.status}.`,
                rawHint: `HTTP_${resp.status}`,
            };
        }
        const upper = text.toUpperCase();
        if (upper.includes('SMS SUBMITTED') || upper.includes('SUCCESS')) {
            return { ok: true };
        }
        const codeMatch = text.match(/^\s*(10\d{2})\b/) || text.match(/\b(10\d{2})\b/);
        if (codeMatch && MRAM_ERROR_MAP[codeMatch[1]] && text.length <= 80 && !upper.includes('SUBMITTED')) {
            const code = codeMatch[1];
            return {
                ok: false,
                errorCode: `mram_${code}`,
                errorMessage: MRAM_ERROR_MAP[code],
                rawHint: code,
            };
        }
        if (upper.includes('ERROR') || upper.includes('INVALID') || upper.includes('FAIL') || upper.includes('BALANCE') || upper.includes('NOT ALLOWED')) {
            return {
                ok: false,
                errorCode: 'sms_provider_rejected',
                errorMessage: 'SMS gateway rejected the request.',
                rawHint: text.replace(/[^\w\s:.-]/g, '').slice(0, 60),
            };
        }
        if (text.length > 0 && text.length <= 160 && !text.toLowerCase().includes('<html')) {
            return { ok: true };
        }
        return {
            ok: false,
            errorCode: 'sms_unexpected_response',
            errorMessage: 'Unexpected response from SMS gateway.',
            rawHint: `len_${text.length}`,
        };
    } catch (err: any) {
        const isAbort = err?.name === 'AbortError';
        return {
            ok: false,
            errorCode: isAbort ? 'sms_timeout' : 'sms_network_error',
            errorMessage: isAbort ? 'SMS gateway timed out.' : 'Unable to reach SMS gateway.',
            rawHint: isAbort ? 'timeout' : 'network',
        };
    } finally {
        clearTimeout(timer);
    }
};

const sendMramSms = async (
    phone880: string,
    message: string,
    plainFallbackMessage?: string
): Promise<{ ok: boolean; errorCode?: string; errorMessage?: string; usedPlainFallback?: boolean }> => {
    const { apiKey, senderId } = getMramConfig();
    if (!apiKey || !senderId) {
        return { ok: false, errorCode: 'sms_not_configured', errorMessage: 'SMS gateway is not configured on the server.' };
    }

    const buildParams = (msg: string) =>
        new URLSearchParams({
            api_key: apiKey,
            type: 'text',
            contacts: phone880,
            senderid: senderId,
            msg,
        });

    let result = await callMramEndpoint('POST', buildParams(message));

    // If WebOTP bound text (@domain #code / newline) is rejected by content/spam/template validator, retry once with clean plain text
    if (
        !result.ok &&
        plainFallbackMessage &&
        plainFallbackMessage !== message &&
        (result.errorCode === 'mram_1004' || result.errorCode === 'mram_1014' || result.errorCode === 'mram_1015')
    ) {
        const retryPlain = await callMramEndpoint('POST', buildParams(plainFallbackMessage));
        if (retryPlain.ok) {
            smsDiagState.lastOkAt = new Date().toISOString();
            return { ok: true, usedPlainFallback: true };
        }
        result = retryPlain;
    }

    // Retry once via GET if POST returned HTTP error or unexpected response
    if (
        !result.ok &&
        (result.errorCode === 'sms_provider_http_error' || result.errorCode === 'sms_unexpected_response')
    ) {
        const getTarget = plainFallbackMessage || message;
        const retryGet = await callMramEndpoint('GET', buildParams(getTarget));
        if (retryGet.ok) {
            smsDiagState.lastOkAt = new Date().toISOString();
            return { ok: true, usedPlainFallback: getTarget !== message };
        }
        result = retryGet;
    }

    if (result.ok) {
        smsDiagState.lastOkAt = new Date().toISOString();
        return { ok: true };
    }

    smsDiagState.lastErrorCode = result.errorCode || 'sms_failed';
    smsDiagState.lastErrorDetail = result.errorMessage || result.rawHint || 'Failed to send SMS.';
    smsDiagState.lastErrorAt = new Date().toISOString();
    console.warn(`[SMS] Send failed: code=${smsDiagState.lastErrorCode} hint=${result.rawHint || 'none'}`);
    return {
        ok: false,
        errorCode: result.errorCode,
        errorMessage: result.errorMessage,
    };
};

const adminPinRateMap = new Map<string, number[]>();
const ADMIN_PIN_MAX_PER_HOUR = 20;

app.post('/api/auth/verify-admin-pin', (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const clientIp = resolveRequestIp(req) || 'unknown';
    const now = Date.now();
    const hits = pruneRateWindow(adminPinRateMap, clientIp, now, SMS_HOUR_MS);
    if (hits.length >= ADMIN_PIN_MAX_PER_HOUR) {
        return res.status(429).json({ success: false, matched: false, message: 'Too many attempts. Try again later.' });
    }

    const candidatePin = String(req.body?.pin ?? '').trim();
    if (!/^\d{4,12}$/.test(candidatePin)) {
        hits.push(now);
        adminPinRateMap.set(clientIp, hits);
        return res.status(400).json({ success: false, matched: false });
    }

    let expectedPin = stripEnvQuotes(String(process.env.ADMIN_PIN || ''));
    if (!expectedPin) {
        try {
            const dataPath = path.join(__dirname, 'server_data.json');
            if (fs.existsSync(dataPath)) {
                const parsed = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));
                const users = Array.isArray(parsed?.users) ? parsed.users : [];
                const adminRec = users.find((u: any) => u?.role === 'admin' && typeof u?.pin === 'string' && u.pin.trim());
                if (adminRec) {
                    expectedPin = String(adminRec.pin).trim();
                }
            }
        } catch {}
    }

    if (!expectedPin) {
        return res.json({ success: true, matched: false });
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const matched = safeHexEqual(hashOtpValue(candidatePin, salt), hashOtpValue(expectedPin, salt));
    if (!matched) {
        hits.push(now);
        adminPinRateMap.set(clientIp, hits);
    }
    return res.json({ success: true, matched });
});

app.get('/api/sms/status', (_req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.json({
        success: true,
        configured: isMramSmsConfigured(),
    });
});

app.post('/api/sms/send-otp', async (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const rawPurpose = req.body?.purpose;
    const purpose: OtpPurpose | null =
        rawPurpose === 'signup' || rawPurpose === 'reset' || rawPurpose === 'device' ? rawPurpose : null;
    if (!purpose) {
        return res.status(400).json({ success: false, code: 'invalid_purpose', message: 'Invalid OTP purpose.' });
    }
    const phone880 = normalizeBdPhone880(req.body?.phone);
    if (!phone880) {
        return res.status(400).json({ success: false, code: 'invalid_phone', message: 'Valid 11-digit Bangladesh mobile number is required.' });
    }
    if (!isMramSmsConfigured()) {
        return res.status(503).json({ success: false, code: 'sms_not_configured', message: 'SMS gateway is not configured.' });
    }

    const deviceId = sanitizeDeviceKey(req.body?.deviceId);
    const clientIp = resolveRequestIp(req) || 'unknown';
    const now = Date.now();
    cleanupExpiredOtpSessions(now);

    const sessionKey = `${purpose}:${phone880}:${deviceId}`;
    const existing = serverOtpSessions.get(sessionKey);
    if (existing && existing.cooldownUntil > now) {
        const retryAfterSec = Math.max(1, Math.ceil((existing.cooldownUntil - now) / 1000));
        return res.status(429).json({
            success: false,
            code: 'cooldown',
            retryAfterSec,
            message: `Please wait ${retryAfterSec}s before requesting another OTP.`,
        });
    }

    const phoneHits = pruneRateWindow(smsPhoneRateMap, `${purpose}:${phone880}`, now, SMS_HOUR_MS);
    if (phoneHits.length >= SMS_MAX_PER_PHONE_HOUR) {
        return res.status(429).json({
            success: false,
            code: 'phone_rate_limit',
            message: 'Too many OTP requests for this number. Try again later.',
        });
    }

    const ipHits = pruneRateWindow(smsIpRateMap, clientIp, now, SMS_HOUR_MS);
    if (ipHits.length >= SMS_MAX_PER_IP_HOUR) {
        return res.status(429).json({
            success: false,
            code: 'ip_rate_limit',
            message: 'Too many OTP requests from this network. Try again later.',
        });
    }

    const resolveWebOtpDomain = (request: express.Request): string => {
        const isSafeDomain = (h: string): boolean => {
            if (!h || h.length > 253) return false;
            if (!h.includes('.')) return false;
            if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return false;
            return /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/.test(h);
        };
        const extractHost = (raw: string | undefined): string => {
            if (!raw) return '';
            try {
                const candidate = raw.includes('://') ? new URL(raw).hostname : raw.split(':')[0];
                return candidate.trim().toLowerCase();
            } catch {
                return '';
            }
        };
        const reqHost = extractHost(request.get('x-forwarded-host')?.split(',')[0] || request.get('host'));
        const appUrlHost = extractHost(process.env.APP_URL);
        const rawOrigin = request.get('origin');
        const originHost = extractHost(rawOrigin);
        if (
            originHost &&
            isSafeDomain(originHost) &&
            (originHost === reqHost || originHost === appUrlHost || isOriginPermittedForCors(rawOrigin))
        ) {
            return originHost;
        }
        if (isSafeDomain(reqHost)) return reqHost;
        if (isSafeDomain(appUrlHost)) return appUrlHost;
        return '';
    };

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const expiryMinutes = 5;
    const expiryLabel = String(expiryMinutes).padStart(2, '0');
    const otpDomain = resolveWebOtpDomain(req);
    const baseText =
        purpose === 'signup'
            ? `Protasha Digital Portal OTP: ${otpCode}. Valid ${expiryLabel}m. Do not share otp.`
            : purpose === 'device'
            ? `Protasha Digital Portal New Device OTP: ${otpCode}. Valid ${expiryLabel}m. Do not share otp.`
            : `Protasha Digital Portal PIN Reset OTP: ${otpCode}. Valid ${expiryLabel}m. Do not share otp.`;
    const plainText = baseText;
    const webOtpText = otpDomain ? `${baseText} \n@${otpDomain} #${otpCode}` : baseText;

    const sendRes = await sendMramSms(phone880, webOtpText, plainText);
    if (!sendRes.ok) {
        return res.status(502).json({
            success: false,
            code: sendRes.errorCode || 'sms_failed',
            message: sendRes.errorMessage || 'Failed to send OTP SMS.',
        });
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtpValue(otpCode, salt);
    serverOtpSessions.set(sessionKey, {
        purpose,
        phone880,
        deviceId,
        salt,
        otpHash,
        expiresAt: now + expiryMinutes * 60 * 1000,
        cooldownUntil: now + SMS_COOLDOWN_MS,
        wrongAttempts: 0,
        verified: false,
        verifiedTokenHash: null,
        tokenConsumed: false,
    });

    phoneHits.push(now);
    smsPhoneRateMap.set(`${purpose}:${phone880}`, phoneHits);
    ipHits.push(now);
    smsIpRateMap.set(clientIp, ipHits);

    return res.json({
        success: true,
        cooldownSec: Math.round(SMS_COOLDOWN_MS / 1000),
        expiresInSec: expiryMinutes * 60,
        maskedPhone: maskBdPhone(phone880),
    });
});

app.post('/api/sms/verify-otp', (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const rawPurpose = req.body?.purpose;
    const purpose: OtpPurpose | null =
        rawPurpose === 'signup' || rawPurpose === 'reset' || rawPurpose === 'device' ? rawPurpose : null;
    if (!purpose) {
        return res.status(400).json({ success: false, code: 'invalid_purpose', message: 'Invalid OTP purpose.' });
    }
    const phone880 = normalizeBdPhone880(req.body?.phone);
    const cleanOtp = String(req.body?.otp ?? '').replace(/\D/g, '').trim();
    if (!phone880 || !/^\d{6}$/.test(cleanOtp)) {
        return res.status(400).json({ success: false, code: 'invalid_otp', message: 'Valid phone and 6-digit OTP are required.' });
    }

    const deviceId = sanitizeDeviceKey(req.body?.deviceId);
    const sessionKey = `${purpose}:${phone880}:${deviceId}`;
    const session = serverOtpSessions.get(sessionKey);
    const now = Date.now();

    if (!session) {
        return res.status(404).json({ success: false, code: 'session_not_found', message: 'No active OTP session found.' });
    }
    if (session.expiresAt < now) {
        serverOtpSessions.delete(sessionKey);
        return res.status(410).json({ success: false, code: 'expired', message: 'OTP has expired. Please request a new one.' });
    }
    if (session.wrongAttempts >= SMS_MAX_WRONG_VERIFY) {
        serverOtpSessions.delete(sessionKey);
        return res.status(429).json({ success: false, code: 'too_many_attempts', message: 'Too many invalid attempts. Request a new OTP.' });
    }

    const candidateHash = hashOtpValue(cleanOtp, session.salt);
    if (!safeHexEqual(candidateHash, session.otpHash)) {
        session.wrongAttempts += 1;
        const remainingAttempts = Math.max(0, SMS_MAX_WRONG_VERIFY - session.wrongAttempts);
        if (remainingAttempts === 0) {
            serverOtpSessions.delete(sessionKey);
        }
        return res.status(400).json({
            success: false,
            code: 'invalid_otp',
            remainingAttempts,
            message: 'Invalid OTP code.',
        });
    }

    const verifiedToken = crypto.randomBytes(24).toString('hex');
    session.verified = true;
    session.otpHash = '';
    session.verifiedTokenHash = hashOtpValue(verifiedToken, session.salt);
    session.tokenConsumed = false;
    session.expiresAt = now + 15 * 60 * 1000;

    return res.json({
        success: true,
        verified: true,
        verifiedToken,
    });
});

app.post('/api/sms/consume-token', (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const rawPurpose = req.body?.purpose;
    const purpose: OtpPurpose | null =
        rawPurpose === 'signup' || rawPurpose === 'reset' || rawPurpose === 'device' ? rawPurpose : null;
    const phone880 = normalizeBdPhone880(req.body?.phone);
    const token = String(req.body?.token ?? '').trim();
    if (!purpose || !phone880 || token.length < 24 || token.length > 128) {
        return res.status(400).json({ success: false, code: 'invalid_token', message: 'Invalid verification token.' });
    }
    const deviceId = sanitizeDeviceKey(req.body?.deviceId);
    const sessionKey = `${purpose}:${phone880}:${deviceId}`;
    const session = serverOtpSessions.get(sessionKey);
    const now = Date.now();
    if (!session || !session.verified || session.tokenConsumed || !session.verifiedTokenHash || session.expiresAt < now) {
        return res.status(403).json({ success: false, code: 'token_invalid_or_expired', message: 'Verification expired. Please verify OTP again.' });
    }
    const candidateHash = hashOtpValue(token, session.salt);
    if (!safeHexEqual(candidateHash, session.verifiedTokenHash)) {
        return res.status(403).json({ success: false, code: 'token_mismatch', message: 'Verification token mismatch.' });
    }
    session.tokenConsumed = true;
    serverOtpSessions.delete(sessionKey);
    return res.json({ success: true, consumed: true });
});

// Automated server-side Sehri & Iftar countdown push scheduler (UTC+6 Bangladesh Time)
// Delivers last-10-min, 5-min, 1-min & exact Sehri End / Iftar alerts even when the app is completely closed
const BN_DIGITS_SERVER = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const toBnDigits = (v: string | number) => String(v).replace(/[0-9]/g, (d) => BN_DIGITS_SERVER[Number(d)] || d);

const formatMin12hBn = (min: number) => {
    const wrapped = ((Math.round(min) % 1440) + 1440) % 1440;
    const h24 = Math.floor(wrapped / 60);
    const m = wrapped % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 || 12;
    return `${toBnDigits(String(h12).padStart(2, '0'))}:${toBnDigits(String(m).padStart(2, '0'))} ${ampm}`;
};

const computeBdSehriIftarUtcMs = (lat: number, lon: number, nowMs: number) => {
    const BD_OFFSET_MS = 6 * 3600 * 1000;
    const bdNow = new Date(nowMs + BD_OFFSET_MS);
    const year = bdNow.getUTCFullYear();
    const month = bdNow.getUTCMonth();
    const day = bdNow.getUTCDate();
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    const startOfYear = Date.UTC(year, 0, 0);
    const dayOfYear = Math.floor((Date.UTC(year, month, day) - startOfYear) / 86400000);
    const decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
    const b = ((2 * Math.PI) / 365) * (dayOfYear - 81);
    const eqTime = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
    const timeOffsetMin = (90 - lon) * 4 - eqTime;
    const solarNoonMin = 12 * 60 + timeOffsetMin;
    const latRad = (lat * Math.PI) / 180;
    const decRad = (decl * Math.PI) / 180;
    const hourAngle = (angleDeg: number) => {
        const angleRad = (angleDeg * Math.PI) / 180;
        const cosHA = (Math.sin(angleRad) - Math.sin(latRad) * Math.sin(decRad)) / (Math.cos(latRad) * Math.cos(decRad));
        const clamped = Math.max(-1, Math.min(1, cosHA));
        return (Math.acos(clamped) * 180) / Math.PI;
    };
    const fajrMin = solarNoonMin - hourAngle(-18.0) * 4;
    const sehriEndMin = Math.max(0, fajrMin - 6);
    const sunsetMin = solarNoonMin + hourAngle(-0.833) * 4;
    const maghribMin = sunsetMin + 3;

    const bdMidnightUtcMs = Date.UTC(year, month, day, 0, 0, 0) - BD_OFFSET_MS;
    return {
        dateStr,
        sehriEndMs: bdMidnightUtcMs + Math.round(sehriEndMin) * 60000,
        fajrMs: bdMidnightUtcMs + Math.round(fajrMin) * 60000,
        iftarMs: bdMidnightUtcMs + Math.round(maghribMin) * 60000,
        sehriEndBn: formatMin12hBn(sehriEndMin),
        fajrBn: formatMin12hBn(fajrMin),
        iftarBn: formatMin12hBn(maghribMin),
    };
};

const saveFastingSentToDisk = () => {
    try {
        const dir = path.dirname(fcmFastingSentFilePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const obj: Record<string, number> = {};
        const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
        sentFastingEventKeys.forEach((ts, k) => {
            if (ts > cutoff) obj[k] = ts;
        });
        fs.writeFileSync(fcmFastingSentFilePath, JSON.stringify(obj, null, 2), 'utf-8');
    } catch {}
};

const runServerFastingAlertScheduler = async () => {
    if (registeredFcmDevices.size === 0) return;
    const nowMs = Date.now();
    const groups = new Map<string, { districtEn: string; districtBn: string; lat: number; lon: number; tokens: string[] }>();

    registeredFcmDevices.forEach((dev) => {
        if (dev.fastingReminderEnabled === false) return;
        const districtEn = (dev.districtEn || 'Dhaka').trim();
        const districtBn = (dev.districtBn || 'ঢাকা').trim();
        const key = districtEn.toLowerCase();
        const existing = groups.get(key);
        if (existing) {
            existing.tokens.push(dev.token);
            if (!Number.isFinite(existing.lat) && typeof dev.lat === 'number') existing.lat = dev.lat;
            if (!Number.isFinite(existing.lon) && typeof dev.lon === 'number') existing.lon = dev.lon;
        } else {
            groups.set(key, {
                districtEn,
                districtBn,
                lat: typeof dev.lat === 'number' && Number.isFinite(dev.lat) ? dev.lat : 23.8103,
                lon: typeof dev.lon === 'number' && Number.isFinite(dev.lon) ? dev.lon : 90.4125,
                tokens: [dev.token],
            });
        }
    });

    let sentChanged = false;
    for (const grp of groups.values()) {
        const timings = computeBdSehriIftarUtcMs(grp.lat, grp.lon, nowMs);
        const checkpoints: Array<{
            key: string;
            targetMs: number;
            title: string;
            body: string;
            slotType: string;
            urgent: boolean;
        }> = [
            {
                key: 'sehri_10m',
                targetMs: timings.sehriEndMs - 10 * 60000,
                title: `🚨 সেহরির আর মাত্র ১০ মিনিট বাকি — ${grp.districtBn}`,
                body: `সেহরি শেষ: ${timings.sehriEndBn} · ফজর: ${timings.fajrBn} · দ্রুত সেহরি সম্পন্ন করুন`,
                slotType: 'sehri_reminder',
                urgent: true,
            },
            {
                key: 'sehri_5m',
                targetMs: timings.sehriEndMs - 5 * 60000,
                title: `🚨 সেহরির আর মাত্র ৫ মিনিট বাকি — ${grp.districtBn}`,
                body: `সেহরি শেষ: ${timings.sehriEndBn} · ফজর: ${timings.fajrBn}`,
                slotType: 'sehri_reminder',
                urgent: true,
            },
            {
                key: 'sehri_1m',
                targetMs: timings.sehriEndMs - 60000,
                title: `🚨 সেহরির শেষ ১ মিনিট! — ${grp.districtBn}`,
                body: `সেহরি শেষ: ${timings.sehriEndBn} · রোজার নিয়ত সম্পন্ন করুন`,
                slotType: 'sehri_reminder',
                urgent: true,
            },
            {
                key: 'sehri_now',
                targetMs: timings.sehriEndMs,
                title: `⏰ সেহরির সময় শেষ হয়েছে (${timings.sehriEndBn}) — ${grp.districtBn}`,
                body: `ফজর শুরু: ${timings.fajrBn} · আজকের ইফতার: ${timings.iftarBn}`,
                slotType: 'sehri_time',
                urgent: true,
            },
            {
                key: 'iftar_10m',
                targetMs: timings.iftarMs - 10 * 60000,
                title: `🚨 ইফতারের আর মাত্র ১০ মিনিট বাকি — ${grp.districtBn}`,
                body: `আজকের ইফতার: ${timings.iftarBn} · ইফতার সামনে নিয়ে দোয়া করুন`,
                slotType: 'iftar_reminder',
                urgent: true,
            },
            {
                key: 'iftar_5m',
                targetMs: timings.iftarMs - 5 * 60000,
                title: `🚨 ইফতারের আর মাত্র ৫ মিনিট বাকি — ${grp.districtBn}`,
                body: `আজকের ইফতার: ${timings.iftarBn}`,
                slotType: 'iftar_reminder',
                urgent: true,
            },
            {
                key: 'iftar_1m',
                targetMs: timings.iftarMs - 60000,
                title: `🚨 ইফতারের শেষ ১ মিনিট! — ${grp.districtBn}`,
                body: `আজকের ইফতার ও মাগরিব: ${timings.iftarBn}`,
                slotType: 'iftar_reminder',
                urgent: true,
            },
            {
                key: 'iftar_now',
                targetMs: timings.iftarMs,
                title: `🌅 ইফতারের সময় হয়েছে (${timings.iftarBn}) — ${grp.districtBn}`,
                body: `দোয়া: আল্লাহুম্মা লাকা সুমতু ওয়া আলা রিযকিকা আফতারতু`,
                slotType: 'iftar_time',
                urgent: true,
            },
        ];

        for (const cp of checkpoints) {
            const diff = nowMs - cp.targetMs;
            if (diff < 0 || diff > 90 * 1000) continue; // Fire strictly within 90s window
            const eventId = `fasting_${cp.key}_${grp.districtEn.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${timings.dateStr}`;
            if (sentFastingEventKeys.has(eventId)) continue;

            sentFastingEventKeys.set(eventId, nowMs);
            sentChanged = true;

            recentFcmBroadcasts.unshift({
                id: eventId,
                title: cp.title,
                body: cp.body,
                link: '/#sehri-iftar',
                districtEn: grp.districtEn,
                timestamp: nowMs,
                createdAt: new Date(nowMs).toISOString(),
            });
            if (recentFcmBroadcasts.length > 40) recentFcmBroadcasts.length = 40;
            saveFcmBroadcastsToDisk();

            if (adminInitialized && grp.tokens.length > 0) {
                try {
                    const messaging = getAdminMessaging(getAdminApp());
                    for (let i = 0; i < grp.tokens.length; i += 500) {
                        const chunk = grp.tokens.slice(i, i + 500);
                        const resp = await messaging.sendEachForMulticast({
                            notification: { title: cp.title, body: cp.body },
                            data: {
                                title: cp.title,
                                body: cp.body,
                                link: '/#sehri-iftar',
                                eventKey: eventId,
                                slotType: cp.slotType,
                                isFastingAlert: 'true',
                                isUrgent: cp.urgent ? 'true' : 'false',
                                districtEn: grp.districtEn,
                            },
                            android: {
                                priority: 'high',
                                notification: {
                                    channelId: 'protyasha_messages',
                                    sound: 'default',
                                    defaultSound: true,
                                    priority: 'high',
                                    visibility: 'public',
                                    tag: eventId,
                                },
                            },
                            webpush: {
                                headers: { Urgency: 'high' },
                                notification: {
                                    title: cp.title,
                                    body: cp.body,
                                    icon: '/bill-manager-logo.jpg',
                                    badge: '/bill-manager-logo.jpg',
                                    tag: eventId,
                                    requireInteraction: true,
                                },
                                fcmOptions: { link: '/#sehri-iftar' },
                            },
                            tokens: chunk,
                        });
                        let pruned = false;
                        resp.responses.forEach((r, idx) => {
                            const code = r.error?.code || '';
                            if (
                                !r.success &&
                                (code === 'messaging/registration-token-not-registered' ||
                                    code === 'messaging/invalid-registration-token')
                            ) {
                                registeredFcmDevices.delete(chunk[idx]);
                                pruned = true;
                            }
                        });
                        if (pruned) saveFcmTokensToDisk();
                    }
                } catch {}
            }
        }
    }

    if (sentChanged) saveFastingSentToDisk();
};

const fastingSchedulerInterval = setInterval(() => {
    void runServerFastingAlertScheduler();
}, 30 * 1000);
if (typeof (fastingSchedulerInterval as any).unref === 'function') {
    (fastingSchedulerInterval as any).unref();
}

// Vite integration
if (!isProd) {
    app.get('/static-runtime.js', (_req: express.Request, res: express.Response, next: express.NextFunction) => {
        const runtimePath = path.join(__dirname, 'static-runtime.js');
        if (!fs.existsSync(runtimePath)) return next();
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.sendFile(runtimePath);
    });
    const isHmrDisabled = process.env.DISABLE_HMR === 'true';
    if (isHmrDisabled) {
        app.get('/@vite/client', (_req: express.Request, res: express.Response) => {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay {}
`);
        });
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
        server: {
            middlewareMode: true,
            ...(isHmrDisabled ? { hmr: false, ws: false } : { hmr: { server: httpServer } }),
        },
        appType: 'spa'
    });
    app.use(vite.middlewares);
} else {
    const staticRoot = path.join(__dirname, buildDir);
    const applyStaticHeaders = (res: express.Response, filePath: string) => {
        if (filePath.endsWith('firebase-messaging-sw.js')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
        } else if (filePath.endsWith('index.html') || filePath.endsWith('version.json')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        } else if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        } else if (filePath.endsWith('.css')) {
            res.setHeader('Content-Type', 'text/css; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        } else if (/\.(jpg|jpeg|png|webp|svg|ico|woff2?)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=86400');
        }
    };
    app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
        if (/\.php$/i.test(req.path) || /^\/api\/(storage|sms_config)/i.test(req.path)) {
            return res.status(404).send('Not found');
        }
        next();
    });
    app.use(express.static(staticRoot, {
        setHeaders: (res, filePath) => applyStaticHeaders(res, filePath)
    }));
    // Handle relative ./assets/... requests originating from nested SPA routes (e.g. /foo/assets/app.js)
    app.get(/\/assets\/(.+)$/, (req: express.Request, res: express.Response) => {
        const relAsset = req.params[0] || '';
        const safeRel = path.normalize(relAsset).replace(/^(\.\.(\/|\\|$))+/, '');
        const candidate = path.join(staticRoot, 'assets', safeRel);
        if (candidate.startsWith(path.join(staticRoot, 'assets')) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            applyStaticHeaders(res, candidate);
            return res.sendFile(candidate);
        }
        return res.status(404).send('Asset not found');
    });
    app.get('*', (req: express.Request, res: express.Response) => {
        if (req.path.startsWith('/assets/') || /\.(js|mjs|css|map|php|png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(req.path)) {
            return res.status(404).send('Asset not found');
        }
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.sendFile(path.join(staticRoot, 'index.html'));
    });
}

httpServer.listen(Number(port), '0.0.0.0', () => {
    console.log(`Server running on port ${port}`);
});

