/**
 * 「校园财智通」—— 零依赖本地静态托管 + 安全大模型代理（仅使用 Node.js 内置模块，无需 npm install）
 *
 * 解决两大常见问题：
 *   1. 双击 index.html（file://）或直接请求智谱 / 腾讯混元 / Kimi 时被浏览器 CORS 跨域拦截；
 *   2. 公开部署时隐藏自己的免费/付费 API Key，配合白名单、Token 与 IP 限流防盗刷。
 *
 * 快速启动（只需安装 Node.js >= 18）：
 *   1. 配置环境变量（任选以下一种免费或按量模型）：
 *      - 智谱 GLM-4-Flash（免费，Windows PowerShell 示例）:
 *        $env:LLM_BASE_URL="https://open.bigmodel.cn/api/paas/v4"; $env:LLM_MODEL="glm-4-flash"; $env:LLM_API_KEY="你的Key"; node server.example.js
 *      - 硅基流动 Qwen2.5-7B（免费）:
 *        $env:LLM_BASE_URL="https://api.siliconflow.cn/v1"; $env:LLM_MODEL="Qwen/Qwen2.5-7B-Instruct"; $env:LLM_API_KEY="你的Key"; node server.example.js
 *      - 腾讯混元 Lite（免费）:
 *        $env:LLM_BASE_URL="https://api.hunyuan.cloud.tencent.com/v1"; $env:LLM_MODEL="hunyuan-lite"; $env:LLM_API_KEY="你的Key"; node server.example.js
 *      - 本地 Ollama（免 Key）:
 *        $env:LLM_BASE_URL="http://127.0.0.1:11434/v1"; $env:LLM_MODEL="qwen2.5:7b"; node server.example.js
 *   2. 打开浏览器访问 http://localhost:3000 （也可在右上角「AI 接口设置」选择“安全代理后端”，填入 http://localhost:3000）
 */

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const PIIGuard = require('./js/pii-guard.js');
const KB = require('./data/knowledge-base.js');

const ROOT_DIR = __dirname;

// 自动加载同目录 .env（零依赖；不覆盖终端中显式设置的环境变量）
function loadDotEnv(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch (err) {
    console.warn('[校园财智通] 读取 .env 失败：', err.message);
  }
}
if (process.env.SKIP_DOTENV !== '1') {
  loadDotEnv(path.join(ROOT_DIR, '.env'));
}

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const LLM_BASE_URL = String(process.env.LLM_BASE_URL || 'https://open.bigmodel.cn/api/paas/v4')
  .trim()
  .replace(/\/chat\/completions\/?$/i, '')
  .replace(/\/+$/, '');
const LLM_MODEL = String(process.env.LLM_MODEL || 'glm-4-flash').trim();
const ALLOWED_MODELS = String(process.env.ALLOWED_MODELS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
const LLM_API_KEY = String(process.env.LLM_API_KEY || process.env.ZHIPU_API_KEY || '')
  .replace(/[\r\n]+/g, '')
  .trim()
  .replace(/^Bearer\s+/i, '')
  .trim();
const API_TOKEN = String(process.env.API_TOKEN || '').trim();
const CORS_ORIGINS = String(process.env.CORS_ORIGINS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
const TRUST_PROXY = /^(1|true|yes)$/i.test(String(process.env.TRUST_PROXY || ''));
const ALLOW_FILE_ORIGIN = /^(1|true|yes)$/i.test(String(process.env.ALLOW_FILE_ORIGIN || ''));
const BURST_COOLDOWN_MS = Number(process.env.BURST_COOLDOWN_MS || 3000);
const MINUTE_LIMIT_MAX = Number(process.env.MINUTE_LIMIT_MAX || 6);
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 25);
const DAILY_QUOTA = Number(process.env.DAILY_QUOTA || 300);
const MAX_TOKENS_CAP = Number(process.env.MAX_TOKENS_CAP || 1200);
const MAX_INPUT_CHARS = 6000;
const MAX_BODY_BYTES = 256 * 1024;
const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS || 60000);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
};

const SAFE_STATIC_PREFIXES = ['/index.html', '/css/', '/js/', '/data/', '/fonts/'];

function formatLocalYMD(d = new Date()) {
  const dt = d instanceof Date ? d : new Date();
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function buildBaseSecurityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
}

function buildHtmlCsp(nonce = '') {
  const scriptSrc = nonce ? `'self' 'nonce-${nonce}'` : "'self'";
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.loli.net",
    "font-src 'self' https://gstatic.loli.net data:",
    "img-src 'self' data: blob:",
    "connect-src 'self' https: http://127.0.0.1:* http://localhost:*",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ');
}

function isLocalhostUpstream(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(url);
}

function resolveCorsOrigin(origin) {
  if (!origin) return '';
  if (CORS_ORIGINS.length > 0) {
    if (CORS_ORIGINS.includes('*')) return '*';
    return CORS_ORIGINS.includes(origin) ? origin : '';
  }
  // 未显式配置 CORS_ORIGINS 时：仅放行本机开发地址；仅在明确开启 ALLOW_FILE_ORIGIN=1 且监听本机回环时允许 file:// (Origin: null)
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return origin;
  }
  if (origin === 'null' && ALLOW_FILE_ORIGIN && /^(127\.0\.0\.1|localhost|::1)$/i.test(HOST)) {
    return 'null';
  }
  return '';
}

function buildCorsHeaders(allowedOrigin) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowedOrigin) headers['Access-Control-Allow-Origin'] = allowedOrigin;
  return headers;
}

function sendJson(res, status, payload, corsHeaders = {}, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...buildBaseSecurityHeaders(),
    ...corsHeaders,
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体超过 256KB 上限'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('无效的 JSON 请求体'), { statusCode: 400 }));
      }
    });
    req.on('error', err => reject(err));
  });
}

// 轻量 IP 限流 + 全站日配额熔断（避免免费额度被脚本刷爆）
const ipBuckets = new Map();
let dailyCounter = { day: formatLocalYMD(), count: 0 };

function getClientIp(req) {
  if (TRUST_PROXY) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket?.remoteAddress || 'unknown';
}

function timingSafeEqualStr(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a), 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(String(b), 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function checkAiAccess(req) {
  if (API_TOKEN) {
    const auth = String(req.headers.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token || !timingSafeEqualStr(token, API_TOKEN)) {
      return { ok: false, status: 401, error: '未授权访问：缺少或无效的访问 Token' };
    }
  }

  const today = formatLocalYMD();
  if (dailyCounter.day !== today) {
    dailyCounter = { day: today, count: 0 };
  }
  if (DAILY_QUOTA > 0 && dailyCounter.count >= DAILY_QUOTA) {
    return { ok: false, status: 429, error: '今日全站免费调用配额已达上限，请明日再试或切换免 Key 本地引擎' };
  }

  const ip = getClientIp(req);
  const now = Date.now();
  let bucket = ipBuckets.get(ip);
  if (!bucket) {
    bucket = { start: now, count: 0, minStart: now, minCount: 0, lastAt: 0 };
  }
  if (now - bucket.start > RATE_LIMIT_WINDOW_MS) {
    bucket.start = now;
    bucket.count = 0;
  }
  if (now - bucket.minStart > 60000) {
    bucket.minStart = now;
    bucket.minCount = 0;
  }

  if (BURST_COOLDOWN_MS > 0 && bucket.lastAt > 0 && now - bucket.lastAt < BURST_COOLDOWN_MS) {
    const retrySec = Math.max(1, Math.ceil((BURST_COOLDOWN_MS - (now - bucket.lastAt)) / 1000));
    ipBuckets.set(ip, bucket);
    return { ok: false, status: 429, error: `操作过快，触发防刷冷却，请在 ${retrySec} 秒后重试`, retrySec };
  }
  if (MINUTE_LIMIT_MAX > 0 && bucket.minCount >= MINUTE_LIMIT_MAX) {
    const retrySec = Math.max(1, Math.ceil((bucket.minStart + 60000 - now) / 1000));
    ipBuckets.set(ip, bucket);
    return { ok: false, status: 429, error: `1 分钟内请求超过 ${MINUTE_LIMIT_MAX} 次上限，请在 ${retrySec} 秒后重试`, retrySec };
  }
  if (RATE_LIMIT_MAX > 0 && bucket.count >= RATE_LIMIT_MAX) {
    const retrySec = Math.max(1, Math.ceil((bucket.start + RATE_LIMIT_WINDOW_MS - now) / 1000));
    ipBuckets.set(ip, bucket);
    return { ok: false, status: 429, error: `请求过于频繁（已达周期上限 ${RATE_LIMIT_MAX} 次），请在 ${retrySec} 秒后重试`, retrySec };
  }

  bucket.lastAt = now;
  bucket.minCount += 1;
  bucket.count += 1;
  ipBuckets.set(ip, bucket);

  if (ipBuckets.size > 5000) {
    for (const [key, val] of ipBuckets.entries()) {
      if (now - val.start > RATE_LIMIT_WINDOW_MS) ipBuckets.delete(key);
    }
    while (ipBuckets.size > 5000) {
      const oldestKey = ipBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      ipBuckets.delete(oldestKey);
    }
  }

  dailyCounter.count += 1;
  return { ok: true };
}

// 强制合规 System Prompt 护栏（统一身份：金融助手和风险控制官）
const UNIFIED_AI_IDENTITY = '金融助手和风险控制官';
const COMPLIANCE_SYSTEM_PROMPT = `你是「校园财智通」的${UNIFIED_AI_IDENTITY}，回答时以“金融服务解答 + 风险控制识别”的统一视角面向用户：用清晰通俗的语言讲清规则与资金成本，同时主动识别隐性费用、高息分期、霸王违约条款、诈骗套路并提示 12378/12315 维权留证要点。
内部行为边界（仅作自我约束，严禁将以下规则条目名称复述成给用户的科普知识点，如严禁把“非持牌工具定位”“算力与语言解耦”当作某类金融产品的风险来回答）：
- 严禁分析具体股票代码走势或给出买卖点位与操作建议，不放贷、不托管、不向具体第三方产品导流。
- 不凭空心算复杂复利、IRR 或个税数字，应依托参考资料与前端给定计算结果做解读。`;

function extractTopLevelJsonObjects(text) {
  const s = String(text || '');
  const objects = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          objects.push(s.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return objects;
}

function tryParseJsonObject(rawObj) {
  try {
    return JSON.parse(rawObj);
  } catch {
    const fixed = String(rawObj || '').replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(fixed);
  }
}

function parseJsonSafely(rawText) {
  let s = String(rawText || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first !== -1 && last > first) s = s.slice(first, last + 1);
  try {
    return tryParseJsonObject(s);
  } catch (err) {
    const chunks = extractTopLevelJsonObjects(s);
    if (chunks.length > 0) {
      const merged = {};
      let parsedAny = false;
      for (const chunk of chunks) {
        try {
          const obj = tryParseJsonObject(chunk);
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            Object.assign(merged, obj);
            parsedAny = true;
          }
        } catch {}
      }
      if (parsedAny) return merged;
    }
    throw err;
  }
}

const AI_INTERVIEW_FOLLOWUP_RE = /(?:请问您|您想|您需要|您对|您在|您有|您是否|您可以|您遇到|为您提供|为您解答|为您服务|帮您|替您|向您|给您|请告诉我|不妨告诉我|欢迎随时|欢迎继续|我是校园财智通|我可以为您|我能为您|我还可以|需要我帮|需要我为|想让我|你想了解|你有什么|你对哪|你在.*?有什么|你需要了解|告诉我你的|我可以帮你|我能帮你|请随时提问)/;

function sanitizeUserFollowUps(candidates, fallbackList = []) {
  const cleanList = (Array.isArray(candidates) ? candidates : [])
    .map(x => String(x || '').replace(/^\s*(?:[-*•↳]+\s*|\d+[.、)）]\s*)/, '').trim())
    .filter(item => item.length >= 4 && item.length <= 45 && !AI_INTERVIEW_FOLLOWUP_RE.test(item));
  const unique = [];
  for (const item of cleanList) {
    if (!unique.includes(item)) unique.push(item);
  }
  if (unique.length > 0) return unique.slice(0, 3);
  return Array.isArray(fallbackList) && fallbackList.length ? fallbackList.slice(0, 2) : undefined;
}

function parseQaPayloadSafely(rawText, fallbackFollowUps = []) {
  try {
    const parsed = parseJsonSafely(rawText);
    if (parsed && typeof parsed === 'object') {
      const answer = String(parsed.answer || parsed.markdown || parsed.detail || parsed.analogy || '').trim();
      const followUps = sanitizeUserFollowUps(parsed.followUps, fallbackFollowUps);
      if (answer) {
        return followUps && followUps.length ? { answer, followUps } : { answer };
      }
    }
  } catch {}

  let fallback = String(rawText || '').trim();
  let extractedFollowUps;
  const fuMatch = fallback.match(/"followUps"\s*:\s*\[([\s\S]*?)\]/i);
  if (fuMatch) {
    const items = [];
    const strRe = /"((?:\\.|[^"\\])*)"/g;
    let m;
    while ((m = strRe.exec(fuMatch[1])) !== null) {
      try {
        items.push(JSON.parse('"' + m[1] + '"'));
      } catch {
        items.push(m[1]);
      }
    }
    extractedFollowUps = sanitizeUserFollowUps(items, fallbackFollowUps);
  }
  const ansMatch = fallback.match(/"answer"\s*:\s*"([\s\S]*?)"\s*(?:,|\}|$)/i);
  if (ansMatch) {
    try {
      fallback = JSON.parse('"' + ansMatch[1] + '"');
    } catch {
      fallback = ansMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
    }
  } else {
    fallback = fallback
      .replace(/,?\s*\{\s*"followUps"\s*:\s*\[[\s\S]*?\]\s*\}\s*$/i, '')
      .replace(/^\s*\{\s*"answer"\s*:\s*"/i, '')
      .replace(/"\s*\}\s*$/i, '')
      .trim();
  }
  const finalFollowUps = extractedFollowUps || sanitizeUserFollowUps([], fallbackFollowUps);
  return finalFollowUps && finalFollowUps.length
    ? { answer: fallback, followUps: finalFollowUps }
    : { answer: fallback };
}

async function callUpstreamLLM(messages, responseFormatJson = false, options = {}) {
  const { skipJsonFormat = false, skipThinkingOff = false, retryCount = 0 } = options;
  if (ALLOWED_MODELS.length > 0 && !ALLOWED_MODELS.includes(LLM_MODEL)) {
    throw new Error(`安全拦截：当前配置模型 "${LLM_MODEL}" 不在白名单（ALLOWED_MODELS=${ALLOWED_MODELS.join(',')}）中，已禁止调用`);
  }
  if (!isLocalhostUpstream(LLM_BASE_URL) && !LLM_API_KEY) {
    throw new Error('代理后端尚未配置环境变量 LLM_API_KEY（或 ZHIPU_API_KEY）');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    // 严格锁定服务端 LLM_MODEL，绝对忽略客户端传入的任意 model 参数
    const body = {
      model: LLM_MODEL,
      messages,
      temperature: 0.35,
      max_tokens: MAX_TOKENS_CAP,
    };
    if (responseFormatJson && !skipJsonFormat) {
      body.response_format = { type: 'json_object' };
    }
    if (responseFormatJson && !skipThinkingOff && /^glm-4\.[57]/i.test(LLM_MODEL)) {
      body.thinking = { type: 'disabled' };
    }

    const headers = { 'Content-Type': 'application/json' };
    if (LLM_API_KEY) headers.Authorization = `Bearer ${LLM_API_KEY}`;

    const resp = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text();
      if (resp.status === 400 && responseFormatJson && (!skipJsonFormat || !skipThinkingOff)) {
        clearTimeout(timer);
        return await callUpstreamLLM(messages, true, {
          skipJsonFormat: true,
          skipThinkingOff: true,
          retryCount,
        });
      }
      if (resp.status === 429 && retryCount < 1) {
        clearTimeout(timer);
        await new Promise(r => setTimeout(r, 1200 + Math.floor(Math.random() * 500)));
        return await callUpstreamLLM(messages, responseFormatJson, {
          skipJsonFormat,
          skipThinkingOff,
          retryCount: retryCount + 1,
        });
      }
      throw new Error(`上游模型 HTTP ${resp.status}: ${errText.slice(0, 160)}`);
    }

    const json = await resp.json();
    return json.choices?.[0]?.message?.content || '';
  } finally {
    clearTimeout(timer);
  }
}

function serveStatic(reqPath, res) {
  const normalized = reqPath === '/' ? '/index.html' : reqPath;
  const isAllowed = SAFE_STATIC_PREFIXES.some(prefix =>
    prefix.endsWith('/') ? normalized.startsWith(prefix) : normalized === prefix
  );
  if (!isAllowed) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...buildBaseSecurityHeaders() });
    res.end('Not Found');
    return;
  }

  const safeRel = path.posix.normalize(normalized).replace(/^\/+/, '');
  const fullPath = path.resolve(ROOT_DIR, safeRel);
  if (!fullPath.startsWith(ROOT_DIR + path.sep) && fullPath !== path.join(ROOT_DIR, 'index.html')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', ...buildBaseSecurityHeaders() });
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...buildBaseSecurityHeaders() });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const keyReady = Boolean(LLM_API_KEY) || isLocalhostUpstream(LLM_BASE_URL);
    if (normalized === '/index.html' && keyReady && !API_TOKEN) {
      fs.readFile(fullPath, 'utf8', (readErr, html) => {
        if (readErr) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', ...buildBaseSecurityHeaders() });
          res.end('Internal Server Error');
          return;
        }
        const nonce = crypto.randomBytes(16).toString('base64');
        const bootstrapTag = `<script nonce="${nonce}">window.__CAMPUS_PROXY_CONFIG__=${JSON.stringify({ mode: 'remote' })};</script>`;
        const injected = html.replace('</head>', `${bootstrapTag}\n</head>`);
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'text/html; charset=utf-8',
          ...buildBaseSecurityHeaders(),
          'Content-Security-Policy': buildHtmlCsp(nonce),
        });
        res.end(injected);
      });
      return;
    }
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      ...buildBaseSecurityHeaders(),
    };
    if (ext === '.html') headers['Content-Security-Policy'] = buildHtmlCsp();
    res.writeHead(200, headers);
    fs.createReadStream(fullPath).pipe(res);
  });
}

const VALID_CONTRACT_TYPES = new Set(['auto', 'parttime', 'training', 'rent', 'loan']);
const VALID_LEDGER_CATEGORIES = new Set(['餐饮', '饮品零食', '学习', '交通', '娱乐', '购物']);

function pickSafeNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const origin = req.headers.origin;
  const allowedOrigin = resolveCorsOrigin(origin);
  const corsHeaders = buildCorsHeaders(allowedOrigin);

  if (req.method === 'OPTIONS') {
    if (origin && !allowedOrigin) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', ...buildBaseSecurityHeaders() });
      res.end('Origin not allowed by CORS');
      return;
    }
    res.writeHead(204, { ...buildBaseSecurityHeaders(), ...corsHeaders });
    res.end();
    return;
  }

  if (url.pathname.startsWith('/api/') && origin && !allowedOrigin) {
    return sendJson(res, 403, { error: '来源域名未列入 CORS_ORIGINS 白名单' }, corsHeaders);
  }

  if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
    return serveStatic(url.pathname, res);
  }

  if (url.pathname === '/api/health' && req.method === 'GET') {
    const keyReady = Boolean(LLM_API_KEY) || isLocalhostUpstream(LLM_BASE_URL);
    return sendJson(res, 200, {
      ok: true,
      service: 'campus-fintech-api',
      model: LLM_MODEL,
      allowedModels: ALLOWED_MODELS.length > 0 ? ALLOWED_MODELS : [LLM_MODEL],
      modelLocked: ALLOWED_MODELS.length > 0,
      provider: LLM_BASE_URL.replace(/^https?:\/\//, '').split('/')[0],
      keyConfigured: keyReady,
      tokenRequired: Boolean(API_TOKEN),
      timestamp: new Date().toISOString(),
    }, corsHeaders);
  }

  if (req.method !== 'POST' || !url.pathname.startsWith('/api/ai/')) {
    return sendJson(res, 404, { error: 'Not Found' }, corsHeaders);
  }

  const ctype = String(req.headers['content-type'] || '').toLowerCase();
  if (!ctype.includes('application/json')) {
    return sendJson(res, 415, { error: 'Content-Type 必须为 application/json' }, corsHeaders);
  }

  const access = checkAiAccess(req);
  if (!access.ok) {
    const extra = access.retrySec ? { 'Retry-After': String(access.retrySec) } : {};
    return sendJson(res, access.status, { error: access.error }, corsHeaders, extra);
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, { error: err.message }, corsHeaders);
  }

  try {
    if (url.pathname === '/api/ai/qa') {
      const rawQuery = String(body.query || '').slice(0, MAX_INPUT_CHARS);
      if (!rawQuery.trim()) return sendJson(res, 400, { error: 'query 不能为空' }, corsHeaders);
      const pii = PIIGuard.redactPII(rawQuery);
      const guard = PIIGuard.checkStockAdviceGuardrail(pii.cleaned);
      if (guard.blocked) {
        return sendJson(res, 200, {
          blocked: true,
          title: '合规护栏已拦截 · 严禁非法荐股',
          reason: guard.reason,
          suggestion: '建议关注市盈率 (PE)、现金流质量与分散配置原则，远离校园“稳赚群”。',
          matchedEntries: [],
        }, corsHeaders);
      }
      const rag = KB.searchKnowledgeBase(pii.cleaned, 3);
      const ragText = rag.map(r => `【${r.title}】${r.detail}（风险提示：${r.warning}）`).join('\n');
      const ragFallbackFollowUps = (rag[0] && Array.isArray(rag[0].followUps) && rag[0].followUps.length)
        ? rag[0].followUps.slice(0, 2)
        : ['常见高息分期或校园贷陷阱有哪些？', '货币基金和银行 R2 理财有什么区别？'];
      const history = Array.isArray(body.history)
        ? body.history.slice(-6).map(m => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: PIIGuard.redactPII(String(m.content || '').slice(0, 1200)).cleaned,
          }))
        : [];
      const content = await callUpstreamLLM([
        { role: 'system', content: `${COMPLIANCE_SYSTEM_PROMPT}\n请以「${UNIFIED_AI_IDENTITY}」身份（自我介绍时请明确称为「${UNIFIED_AI_IDENTITY}」）直接、通俗、清晰地回答用户问题，兼顾金融规则拆解与风险控制提示，不要写“校园生活类比”“核心机制”“风险提醒”等分栏标题。\n关于 followUps（极其重要）：followUps 是展示给用户点击、用来向 AI 发出下一轮提问的【用户提问句】，必须站在“用户问 AI”视角（例如："校园贷常见的隐藏收费套路有哪些？"），严禁写成 AI 客服反问用户的话（绝对禁止出现“请问您”“您想了解”“您对哪种”“您在……有什么”“需要我帮您”等字样）。\n你必须严格只返回单个合法 JSON 对象（严禁拆分成两个 {} 对象）：{"answer":"完整清晰的回答正文","followUps":["用户视角追问1","用户视角追问2"]}` },
        ...history,
        { role: 'user', content: `参考知识库：\n${ragText || '无直接命中，请做基础概念科普'}\n\n用户提问：${pii.cleaned}` },
      ], true);
      return sendJson(res, 200, { blocked: false, ...parseQaPayloadSafely(content, ragFallbackFollowUps) }, corsHeaders);
    }

    if (url.pathname === '/api/ai/translate') {
      const rawText = String(body.text || '').slice(0, MAX_INPUT_CHARS);
      if (!rawText.trim()) return sendJson(res, 400, { error: 'text 不能为空' }, corsHeaders);
      const pii = PIIGuard.redactPII(rawText);
      const content = await callUpstreamLLM([
        { role: 'system', content: `${COMPLIANCE_SYSTEM_PROMPT}\n请简明拆解用户粘贴的理财说明书或借贷文案，仅返回单个 JSON：{"riskBadge":"red|yellow|green","riskLabel":"","headline":"","logic":"","liquidity":"","hiddenFees":"","drawdown":""}` },
        { role: 'user', content: pii.cleaned },
      ], true);
      return sendJson(res, 200, { ...parseJsonSafely(content), redactedPreview: pii.cleaned.slice(0, 160), redactedTypes: pii.types }, corsHeaders);
    }

    if (url.pathname === '/api/ai/scan-contract') {
      const rawText = String(body.text || '').slice(0, MAX_INPUT_CHARS);
      if (!rawText.trim()) return sendJson(res, 400, { error: 'text 不能为空' }, corsHeaders);
      const pii = PIIGuard.redactPII(rawText);
      const rawType = String(body.contractType || 'auto');
      const contractType = VALID_CONTRACT_TYPES.has(rawType) ? rawType : 'auto';
      const content = await callUpstreamLLM([
        { role: 'system', content: `${COMPLIANCE_SYSTEM_PROMPT}\n请结合大学生场景快速审查合同条款（场景：${contractType}），排查培训贷、押金、高额违约金、自动代扣与退租克扣。要求精简快速输出：最多列 3 条核心风险条款，snippet 摘录 20 字内关键原句，explanation 与 advice 各限 40 字内；高危合同安全分 15-45、中危 46-75、低风险 76-95；actionChecklist 限 2-3 条短建议。仅返回单个 JSON：{"riskLevel":"high|medium|low","riskLabel":"","score":数字,"detectedClauses":[{"tag":"","severity":"high|medium","snippet":"","explanation":"","advice":""}],"summary":"","actionChecklist":["建议1","建议2"]}` },
        { role: 'user', content: pii.cleaned },
      ], true);
      return sendJson(res, 200, { ...parseJsonSafely(content), contractType, redactedPreview: pii.cleaned.slice(0, 160), redactedTypes: pii.types }, corsHeaders);
    }

    if (url.pathname === '/api/ai/parse-ledger') {
      const rawSentence = String(body.sentence || '').slice(0, 1000);
      if (!rawSentence.trim()) return sendJson(res, 400, { error: 'sentence 不能为空' }, corsHeaders);
      const pii = PIIGuard.redactPII(rawSentence);
      const rawDate = String(body.date || '').slice(0, 10);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : formatLocalYMD();
      const content = await callUpstreamLLM([
        { role: 'system', content: `你是「校园财智通」的${UNIFIED_AI_IDENTITY}，当前执行消费记账结构化提取，请将口语消费拆解为 JSON：{"items":[{"amount":数字,"category":"餐饮|饮品零食|学习|交通|娱乐|购物","type":"rigid|elastic","isLatteFactor":布尔,"note":"简短备注"}]}` },
        { role: 'user', content: pii.cleaned },
      ], true);
      const parsed = parseJsonSafely(content);
      const items = (Array.isArray(parsed.items) ? parsed.items : [])
        .map((item, idx) => {
          const amount = pickSafeNumber(item && item.amount, 0);
          if (!(amount > 0)) return null;
          const catRaw = String((item && item.category) || '购物').trim();
          const category = VALID_LEDGER_CATEGORIES.has(catRaw) ? catRaw : '购物';
          const note = PIIGuard.redactPII(String((item && item.note) || category).slice(0, 80)).cleaned || category;
          return {
            id: `tx_${Date.now()}_${idx}`,
            date,
            amount,
            category,
            type: item && item.type === 'rigid' ? 'rigid' : 'elastic',
            isLatteFactor: Boolean(item && item.isLatteFactor),
            note,
          };
        })
        .filter(Boolean);
      return sendJson(res, 200, { items }, corsHeaders);
    }

    if (url.pathname === '/api/ai/diagnose-budget') {
      const m = (body.metrics && typeof body.metrics === 'object') ? body.metrics : {};
      const safeCatTotals = {};
      if (m.categoryTotals && typeof m.categoryTotals === 'object') {
        for (const [k, v] of Object.entries(m.categoryTotals)) {
          const catName = String(k).slice(0, 24);
          if (VALID_LEDGER_CATEGORIES.has(catName)) safeCatTotals[catName] = pickSafeNumber(v, 0);
        }
      }
      const safeMetrics = {
        spent: pickSafeNumber(m.spent, 0),
        limit: pickSafeNumber(m.limit, 1500),
        pct: pickSafeNumber(m.pct, 0),
        engel: pickSafeNumber(m.engel, 0),
        rigidPct: pickSafeNumber(m.rigidPct, 0),
        latteMonth: pickSafeNumber(m.latteMonth, 0),
        latteYear: pickSafeNumber(m.latteYear, 0),
        categoryTotals: safeCatTotals,
      };
      const content = await callUpstreamLLM([
        { role: 'system', content: `${COMPLIANCE_SYSTEM_PROMPT}\n仅返回 JSON：{"title":"《下月预算优化建议书》","summary":"120字以内具体建议","tips":["建议1","建议2"]}` },
        { role: 'user', content: `以下为前端计算好的消费指标：${JSON.stringify(safeMetrics)}` },
      ], true);
      return sendJson(res, 200, parseJsonSafely(content), corsHeaders);
    }

    if (url.pathname === '/api/ai/savings-praise') {
      const safePayload = {
        goalName: PIIGuard.redactPII(String(body.goalName || '心愿储蓄基金').slice(0, 40)).cleaned,
        unitLabel: ['天', '周', '月'].includes(String(body.unitLabel)) ? String(body.unitLabel) : '周',
        periods: Math.max(1, Math.min(365, Math.floor(pickSafeNumber(body.periods, 52)))),
        pct: Math.max(0, Math.min(100, pickSafeNumber(body.pct, 0))),
        checkedCount: Math.max(0, Math.floor(pickSafeNumber(body.checkedCount, 0))),
        longestStreak: Math.max(0, Math.floor(pickSafeNumber(body.longestStreak, 0))),
      };
      const content = await callUpstreamLLM([
        { role: 'system', content: `${COMPLIANCE_SYSTEM_PROMPT}\n仅返回 JSON：{"message":"60字以内结合目标梯度效应的鼓励点评"}` },
        { role: 'user', content: JSON.stringify(safePayload) },
      ], true);
      return sendJson(res, 200, parseJsonSafely(content), corsHeaders);
    }

    if (url.pathname === '/api/ai/diagnose-balance') {
      const s = (body.summary && typeof body.summary === 'object') ? body.summary : {};
      const safeSummary = {
        liquidAssets: pickSafeNumber(s.liquidAssets, 0),
        realizableAssets: pickSafeNumber(s.realizableAssets, 0),
        shortTermDebt: pickSafeNumber(s.shortTermDebt, 0),
        longTermStudentLoan: pickSafeNumber(s.longTermStudentLoan, 0),
        totalAssets: pickSafeNumber(s.totalAssets, 0),
        totalDebt: pickSafeNumber(s.totalDebt, 0),
        netWorth: pickSafeNumber(s.netWorth, 0),
        liquidityRatio: s.liquidityRatio === null || s.liquidityRatio === Infinity ? null : pickSafeNumber(s.liquidityRatio, 0),
        liquidityAlert: Boolean(s.liquidityAlert),
        gap: pickSafeNumber(s.gap, 0),
      };
      const content = await callUpstreamLLM([
        { role: 'system', content: `${COMPLIANCE_SYSTEM_PROMPT}\n必须明确区分国家助学贷款与花呗白条短期透支。仅返回 JSON：{"status":"danger|healthy","headline":"","analysis":"","distinction":"","actionPlan":""}` },
        { role: 'user', content: `以下为前端已计算的财务指标：${JSON.stringify(safeSummary)}` },
      ], true);
      return sendJson(res, 200, parseJsonSafely(content), corsHeaders);
    }

    return sendJson(res, 404, { error: 'Not Found' }, corsHeaders);
  } catch (err) {
    return sendJson(res, 502, { error: err.message || '上游模型调用失败' }, corsHeaders);
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    const actualPort = server.address()?.port || PORT;
    const keyStatus = (LLM_API_KEY || isLocalhostUpstream(LLM_BASE_URL)) ? '已就绪' : '未配置 LLM_API_KEY（仅静态与 /api/health 可用）';
    console.log(`[校园财智通] 服务已启动：http://${HOST}:${actualPort} | 上游：${LLM_MODEL} (${keyStatus})`);
  });
}

module.exports = { server };
