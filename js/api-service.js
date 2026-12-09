(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./pii-guard.js'),
      require('../data/knowledge-base.js'),
      require('./engines.js')
    );
  } else {
    root.CampusAPI = factory(root.CampusPIIGuard, root.CAMPUS_KB, root.CampusEngines);
  }
})(typeof self !== 'undefined' ? self : this, function (PIIGuard, KB, Engines) {
  'use strict';

  var CONFIG_KEY = 'campus_fintech_api_config_v1';
  var SESSION_SECRET_KEY = 'campus_fintech_api_secrets_v1';

  var LLM_PRESETS = {
    zhipu: {
      label: '智谱 AI',
      llmBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      llmModel: 'glm-4-flash',
    },
  };

  function resolveSilentRemoteBaseUrl() {
    if (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol)) {
      return location.origin;
    }
    return 'http://127.0.0.1:3000';
  }

  function isLocalBrowserContext() {
    if (typeof location === 'undefined') return true;
    return location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/i.test(location.hostname || '');
  }

  var DEFAULT_CONFIG = {
    mode: 'mock', // 'mock' (本地数据库) | 'remote' (智谱后台代理) | 'direct' (自定义)
    baseUrl: resolveSilentRemoteBaseUrl(),
    apiToken: '',
    llmBaseUrl: '',
    llmModel: '',
    llmApiKey: '',
    sessionOnlyKey: true,
    temperature: 0.4,
    stream: true,
    timeoutMs: 60000,
    fallbackToMock: true,
  };

  var ENDPOINTS = {
    health: '/api/health',
    qa: '/api/ai/qa',
    translate: '/api/ai/translate',
    scanContract: '/api/ai/scan-contract',
    parseLedger: '/api/ai/parse-ledger',
    diagnoseBudget: '/api/ai/diagnose-budget',
    savingsPraise: '/api/ai/savings-praise',
    diagnoseBalance: '/api/ai/diagnose-balance',
  };

  var AI_IDENTITY = '金融助手和风险控制官';

  var UNIFIED_PERSONA_PROMPT =
    '【统一身份：' + AI_IDENTITY + '】兼顾金融助手与风险控制官的双重职责：' +
    '一方面以清晰直白的语言讲清金融概念、规则、收益逻辑与真实资金成本；' +
    '另一方面主动履行风险控制职责，揭示隐性收费、高息分期、霸王违约条款与诈骗套路，并给出 12378/12315 维权留证提示。';

  var COMPLIANCE_SYSTEM =
    '你是「校园财智通」的' + AI_IDENTITY + '。\n' +
    '内部行为约束（仅自我遵守，严禁将“非持牌定位”“算力与语言解耦”等内部术语复述为对用户的问答知识点）：\n' +
    '- 不分析具体股票代码走势或给出买卖点位，不推荐或导流具体金融/借贷产品，不替代财务持牌机构。\n' +
    '- 涉及 IRR、税费、汇兑等精确数字测算时，优先依托前端已给计算结果解读，不凭空编造数字。';

  function readSessionSecrets() {
    try {
      if (typeof sessionStorage !== 'undefined') {
        var rawSec = sessionStorage.getItem(SESSION_SECRET_KEY);
        if (rawSec) return JSON.parse(rawSec) || {};
      }
    } catch (e) {
      // ignore storage errors
    }
    return {};
  }

  function normalizeBaseUrl(url, fallback) {
    var raw = String(url || fallback || '').trim();
    if (!raw) raw = String(fallback || '');
    raw = raw.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '');
    return raw;
  }

  function normalizeBearerSecret(val) {
    return String(val || '').replace(/[\r\n]+/g, '').trim().replace(/^Bearer\s+/i, '').trim();
  }

  function explainHttpStatus(status, bodyText) {
    var snippet = bodyText ? ('（' + bodyText.slice(0, 100) + '）') : '';
    if (status === 401) return 'API Key 或访问 Token 无效/未授权（HTTP 401）' + snippet;
    if (status === 402) return '接口账户余额或免费额度不足（HTTP 402）' + snippet;
    if (status === 403) return '无访问权限或来源域名不在代理 CORS 白名单（HTTP 403）' + snippet;
    if (status === 404) return 'API Base URL 路径有误或模型 ID 不存在（HTTP 404）' + snippet;
    if (status === 429) return '触发接口限流或并发超限，请稍后再试（HTTP 429）' + snippet;
    return 'LLM HTTP ' + status + (bodyText ? ': ' + bodyText.slice(0, 120) : '');
  }

  function explainFetchError(err, targetUrl, isDirect) {
    if (err && err.name === 'AbortError') {
      return '请求超时（网络较慢或海外接口无响应），请检查网络或切换国内直连预设/安全代理';
    }
    var msg = (err && err.message) ? String(err.message) : '';
    var isNetworkErr = !msg || /failed to fetch|networkerror|fetch failed|load failed/i.test(msg);
    if (!isNetworkErr) return msg;

    var urlStr = String(targetUrl || '');
    if (!isDirect) {
      return '智谱云端服务暂未就绪，请先启动本地代理或暂用本地数据库';
    }
    return '自定义接口网络请求失败（请检查地址、CORS 跨域设置或网络状态）';
  }

  function getBootstrapRemoteConfig() {
    var hasSaved = false;
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(CONFIG_KEY)) hasSaved = true;
    } catch (e) {}
    if (hasSaved) return null;

    if (typeof window !== 'undefined' && window.__CAMPUS_PROXY_CONFIG__ && typeof window.__CAMPUS_PROXY_CONFIG__ === 'object') {
      var pc = window.__CAMPUS_PROXY_CONFIG__;
      var sameOrigin = (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol)) ? location.origin : DEFAULT_CONFIG.baseUrl;
      return {
        mode: 'remote',
        baseUrl: normalizeBaseUrl(pc.baseUrl || sameOrigin, DEFAULT_CONFIG.baseUrl),
        model: String(pc.model || ''),
      };
    }
    return null;
  }

  function loadConfig() {
    var cfg = Object.assign({}, DEFAULT_CONFIG);
    var bootstrap = getBootstrapRemoteConfig();
    if (bootstrap) {
      cfg.mode = bootstrap.mode;
      cfg.baseUrl = bootstrap.baseUrl;
    }
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(CONFIG_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            cfg.mode = parsed.mode === 'remote' ? 'remote' : (parsed.mode === 'direct' ? 'direct' : 'mock');
            if (typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()) {
              cfg.baseUrl = normalizeBaseUrl(parsed.baseUrl, DEFAULT_CONFIG.baseUrl);
            }
            if (typeof parsed.apiToken === 'string') cfg.apiToken = normalizeBearerSecret(parsed.apiToken);
            if (typeof parsed.llmBaseUrl === 'string' && parsed.llmBaseUrl.trim()) {
              cfg.llmBaseUrl = normalizeBaseUrl(parsed.llmBaseUrl, DEFAULT_CONFIG.llmBaseUrl);
            }
            if (typeof parsed.llmModel === 'string' && parsed.llmModel.trim()) cfg.llmModel = parsed.llmModel.trim();
            if (typeof parsed.llmApiKey === 'string') cfg.llmApiKey = normalizeBearerSecret(parsed.llmApiKey);
            if (typeof parsed.sessionOnlyKey === 'boolean') cfg.sessionOnlyKey = parsed.sessionOnlyKey;
            else if (parsed.llmApiKey || parsed.apiToken) cfg.sessionOnlyKey = false;
            if (isFinite(Number(parsed.temperature))) cfg.temperature = Math.min(1, Math.max(0, Number(parsed.temperature)));
            if (typeof parsed.stream === 'boolean') cfg.stream = parsed.stream;
            if (Number(parsed.timeoutMs) >= 1000) {
              cfg.timeoutMs = Math.max(Number(parsed.timeoutMs), DEFAULT_CONFIG.timeoutMs);
            }
            if (typeof parsed.fallbackToMock === 'boolean') cfg.fallbackToMock = parsed.fallbackToMock;
          }
        }
      }
    } catch (e) {
      // ignore storage errors
    }
    if (cfg.sessionOnlyKey) {
      var sec = readSessionSecrets();
      cfg.llmApiKey = typeof sec.llmApiKey === 'string' ? normalizeBearerSecret(sec.llmApiKey) : (cfg.llmApiKey || '');
      cfg.apiToken = typeof sec.apiToken === 'string' ? normalizeBearerSecret(sec.apiToken) : (cfg.apiToken || '');
    }
    return cfg;
  }

  function saveConfig(nextCfg) {
    var merged = Object.assign({}, loadConfig(), nextCfg || {});
    merged.mode = merged.mode === 'remote' ? 'remote' : (merged.mode === 'direct' ? 'direct' : 'mock');
    merged.baseUrl = normalizeBaseUrl(merged.baseUrl, DEFAULT_CONFIG.baseUrl);
    merged.llmBaseUrl = normalizeBaseUrl(merged.llmBaseUrl, DEFAULT_CONFIG.llmBaseUrl);
    merged.llmModel = String(merged.llmModel || DEFAULT_CONFIG.llmModel).trim() || DEFAULT_CONFIG.llmModel;
    merged.llmApiKey = normalizeBearerSecret(merged.llmApiKey);
    merged.apiToken = normalizeBearerSecret(merged.apiToken);
    merged.sessionOnlyKey = merged.sessionOnlyKey !== false;
    merged.temperature = isFinite(Number(merged.temperature)) ? Math.min(1, Math.max(0, Number(merged.temperature))) : DEFAULT_CONFIG.temperature;
    if (merged.sessionOnlyKey) {
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(SESSION_SECRET_KEY, JSON.stringify({ llmApiKey: merged.llmApiKey, apiToken: merged.apiToken }));
        }
      } catch (e) {}
      var cleanCopy = Object.assign({}, merged, { llmApiKey: '', apiToken: '' });
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(CONFIG_KEY, JSON.stringify(cleanCopy));
      } catch (e) {}
    } else {
      try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SESSION_SECRET_KEY); } catch (e) {}
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(CONFIG_KEY, JSON.stringify(merged));
      } catch (e) {}
    }
    return merged;
  }

  function clearSecrets() {
    try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SESSION_SECRET_KEY); } catch (e) {}
    var cur = loadConfig();
    cur.llmApiKey = '';
    cur.apiToken = '';
    return saveConfig(cur);
  }

  var RATE_LIMIT_KEY = 'campus_fintech_api_ratelimit_v1';
  var CLIENT_RATE_RULES = {
    minIntervalMs: 3000, // 相邻两次外部模型请求至少间隔 3 秒
    perMinuteMax: 6,     // 每分钟最多 6 次外部模型请求
    perHourMax: 40,      // 每小时最多 40 次外部模型请求
  };
  var memoryRateStamps = [];

  function readRateStamps(now) {
    var list = memoryRateStamps;
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(RATE_LIMIT_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) list = parsed;
        }
      }
    } catch (e) {}
    return list.filter(function (ts) {
      return typeof ts === 'number' && isFinite(ts) && now - ts <= 3600000;
    });
  }

  function writeRateStamps(stamps) {
    memoryRateStamps = stamps;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(RATE_LIMIT_KEY, JSON.stringify(stamps));
      }
    } catch (e) {}
  }

  function checkClientRateLimit() {
    var now = Date.now();
    var stamps = readRateStamps(now);
    if (stamps.length > 0) {
      var lastTs = stamps[stamps.length - 1];
      var sinceLast = now - lastTs;
      if (sinceLast < CLIENT_RATE_RULES.minIntervalMs) {
        var waitSec = Math.max(1, Math.ceil((CLIENT_RATE_RULES.minIntervalMs - sinceLast) / 1000));
        return {
          ok: false,
          retryAfterSec: waitSec,
          reason: '触发防刷保护：请求过于频繁，请 ' + waitSec + ' 秒后再试',
        };
      }
    }
    var minHits = stamps.filter(function (ts) { return now - ts <= 60000; });
    if (minHits.length >= CLIENT_RATE_RULES.perMinuteMax) {
      var minRetry = Math.max(1, Math.ceil((60000 - (now - minHits[0])) / 1000));
      return {
        ok: false,
        retryAfterSec: minRetry,
        reason: '触发防刷保护：1 分钟内外部 AI 请求已达 ' + CLIENT_RATE_RULES.perMinuteMax + ' 次上限，请 ' + minRetry + ' 秒后再试',
      };
    }
    if (stamps.length >= CLIENT_RATE_RULES.perHourMax) {
      var hrRetry = Math.max(1, Math.ceil((3600000 - (now - stamps[0])) / 1000));
      return {
        ok: false,
        retryAfterSec: hrRetry,
        reason: '触发防刷保护：本小时外部 AI 请求已达 ' + CLIENT_RATE_RULES.perHourMax + ' 次上限，请稍后再试或使用免 Key 本地智能',
      };
    }
    return { ok: true, stamps: stamps, now: now };
  }

  function recordClientRateLimit() {
    var now = Date.now();
    var stamps = readRateStamps(now);
    stamps.push(now);
    writeRateStamps(stamps);
  }

  function getRateLimitStatus() {
    var now = Date.now();
    var stamps = readRateStamps(now);
    var minUsed = stamps.filter(function (ts) { return now - ts <= 60000; }).length;
    return {
      rules: Object.assign({}, CLIENT_RATE_RULES),
      minuteUsed: minUsed,
      minuteRemaining: Math.max(0, CLIENT_RATE_RULES.perMinuteMax - minUsed),
      hourUsed: stamps.length,
      hourRemaining: Math.max(0, CLIENT_RATE_RULES.perHourMax - stamps.length),
    };
  }

  function resetRateLimit() {
    writeRateStamps([]);
  }

  function postRemote(endpoint, payload, cfg, _retriedLocal) {
    if (typeof fetch !== 'function') {
      return Promise.reject(new Error('当前运行环境不支持 fetch'));
    }
    if (!_retriedLocal) {
      var rl = checkClientRateLimit();
      if (!rl.ok) {
        return Promise.reject(new Error(rl.reason));
      }
      recordClientRateLimit();
    }

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () { controller.abort(); }, Math.max(Number(cfg.timeoutMs) || 60000, 60000))
      : null;

    var headers = { 'Content-Type': 'application/json' };
    var token = normalizeBearerSecret(cfg.apiToken);
    if (token) headers['Authorization'] = 'Bearer ' + token;
    var base = normalizeBaseUrl(cfg.baseUrl, DEFAULT_CONFIG.baseUrl);
    var localFallbackBase = 'http://127.0.0.1:3000';
    var canTryLocal3000 = !_retriedLocal && isLocalBrowserContext() && base !== localFallbackBase && base !== 'http://localhost:3000';

    return fetch(base + endpoint, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined,
    })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) {
          if (res.status === 404 && canTryLocal3000) {
            return postRemote(endpoint, payload, Object.assign({}, cfg, { baseUrl: localFallbackBase }), true)
              .then(function (data) {
                saveConfig({ mode: 'remote', baseUrl: localFallbackBase });
                return data;
              });
          }
          return res.text().then(function (txt) {
            if (res.status === 404) {
              throw new Error('智谱本地代理未启动：请先在项目目录运行 node server.example.js');
            }
            var msg = explainHttpStatus(res.status, '');
            try {
              var parsed = JSON.parse(txt);
              if (parsed && parsed.error) msg = 'HTTP ' + res.status + ': ' + parsed.error;
              else if (txt) msg = explainHttpStatus(res.status, txt);
            } catch (e) {
              if (txt) msg = explainHttpStatus(res.status, txt);
            }
            throw new Error(msg);
          });
        }
        return res.json();
      })
      .catch(function (err) {
        if (timer) clearTimeout(timer);
        if (canTryLocal3000 && err && /failed to fetch|networkerror|fetch failed|load failed/i.test(String(err.message || ''))) {
          return postRemote(endpoint, payload, Object.assign({}, cfg, { baseUrl: localFallbackBase }), true)
            .then(function (data) {
              saveConfig({ mode: 'remote', baseUrl: localFallbackBase });
              return data;
            });
        }
        throw new Error(explainFetchError(err, base, false));
      });
  }

  function extractTopLevelJsonObjects(text) {
    var s = String(text || '');
    var objects = [];
    var depth = 0;
    var start = -1;
    var inStr = false;
    var escaped = false;
    for (var i = 0; i < s.length; i += 1) {
      var ch = s[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') {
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
    } catch (e) {
      return JSON.parse(String(rawObj || '').replace(/,\s*([}\]])/g, '$1'));
    }
  }

  function parseJsonSafely(rawText) {
    var s = String(rawText || '').trim();
    var fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) s = fence[1].trim();
    var first = s.indexOf('{');
    var last = s.lastIndexOf('}');
    if (first !== -1 && last > first) s = s.slice(first, last + 1);
    try {
      return tryParseJsonObject(s);
    } catch (err) {
      var chunks = extractTopLevelJsonObjects(s);
      if (chunks.length > 0) {
        var merged = {};
        var parsedAny = false;
        for (var i = 0; i < chunks.length; i += 1) {
          try {
            var obj = tryParseJsonObject(chunks[i]);
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
              Object.assign(merged, obj);
              parsedAny = true;
            }
          } catch (e2) {}
        }
        if (parsedAny) return merged;
      }
      throw err;
    }
  }

  var AI_INTERVIEW_FOLLOWUP_RE = /(?:请问您|您想|您需要|您对|您在|您有|您是否|您可以|您遇到|为您提供|为您解答|为您服务|帮您|替您|向您|给您|请告诉我|不妨告诉我|欢迎随时|欢迎继续|我是校园财智通|我可以为您|我能为您|我还可以|需要我帮|需要我为|想让我|你想了解|你有什么|你对哪|你在.*?有什么|你需要了解|告诉我你的|我可以帮你|我能帮你|请随时提问)/;

  function sanitizeUserFollowUps(candidates) {
    var list = (Array.isArray(candidates) ? candidates : [])
      .map(function (x) { return String(x || '').replace(/^\s*(?:[-*•↳]+\s*|\d+[.、)）]\s*)/, '').trim(); })
      .filter(function (item) {
        return item.length >= 4 && item.length <= 45 && !AI_INTERVIEW_FOLLOWUP_RE.test(item);
      });
    var unique = [];
    for (var i = 0; i < list.length; i += 1) {
      if (unique.indexOf(list[i]) === -1) unique.push(list[i]);
    }
    return unique.slice(0, 3);
  }

  function unwrapQaPayloadText(rawText) {
    var s = String(rawText || '').trim();
    if (!s) return null;
    if (s.charAt(0) === '{' || /"\s*answer\s*"\s*:|"\s*followUps\s*"\s*:/i.test(s)) {
      try {
        var parsed = parseJsonSafely(s);
        if (parsed && typeof parsed === 'object') {
          var ans = String(parsed.answer || parsed.markdown || parsed.detail || parsed.analogy || '').trim();
          var fus = sanitizeUserFollowUps(parsed.followUps);
          if (ans) return { answer: ans, followUps: fus };
        }
      } catch (e) {}
      var fuItems = [];
      var fuMatch = s.match(/"followUps"\s*:\s*\[([\s\S]*?)\]/i);
      if (fuMatch) {
        var strRe = /"((?:\\.|[^"\\])*)"/g;
        var m;
        while ((m = strRe.exec(fuMatch[1])) !== null) {
          try { fuItems.push(JSON.parse('"' + m[1] + '"')); }
          catch (e3) { fuItems.push(m[1]); }
        }
      }
      var ansMatch = s.match(/"answer"\s*:\s*"([\s\S]*?)"\s*(?:,|\}|$)/i);
      if (ansMatch) {
        var cleanAns = ansMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
        try { cleanAns = JSON.parse('"' + ansMatch[1] + '"'); } catch (e4) {}
        return { answer: cleanAns.trim(), followUps: sanitizeUserFollowUps(fuItems) };
      }
    }
    return null;
  }

  function callDirectLLM(messages, cfg, options) {
    options = options || {};
    var baseUrl = normalizeBaseUrl(cfg.llmBaseUrl, '');
    if (!baseUrl) return Promise.reject(new Error('未填写自定义 API Base URL'));
    if (typeof fetch !== 'function') {
      return Promise.reject(new Error('当前运行环境不支持 fetch'));
    }
    var apiKey = normalizeBearerSecret(cfg.llmApiKey);
    var needKey = baseUrl.indexOf('localhost') === -1 && baseUrl.indexOf('127.0.0.1') === -1;
    if (needKey && !apiKey) return Promise.reject(new Error('未填写自定义 API Key'));

    if (!options.skipRateLimit && !options._skipJsonFormat) {
      var rl = checkClientRateLimit();
      if (!rl.ok) return Promise.reject(new Error(rl.reason));
      recordClientRateLimit();
    }

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, Math.max(Number(cfg.timeoutMs) || 60000, 60000)) : null;
    var useStream = Boolean(cfg.stream && options.onToken && typeof ReadableStream !== 'undefined');
    var headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;

    var reqBody = {
      model: cfg.llmModel || 'gpt-4o-mini',
      messages: messages,
      temperature: typeof cfg.temperature === 'number' ? cfg.temperature : 0.4,
      stream: useStream,
    };
    if (options.jsonMode && !useStream && !options._skipJsonFormat) {
      reqBody.response_format = { type: 'json_object' };
    }
    if (options.maxTokens) reqBody.max_tokens = options.maxTokens;

    return fetch(baseUrl + '/chat/completions', {
      method: 'POST', headers: headers, body: JSON.stringify(reqBody),
      signal: controller ? controller.signal : undefined,
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) {
          if (res.status === 400 && options.jsonMode && !useStream && !options._skipJsonFormat) {
            if (timer) clearTimeout(timer);
            return callDirectLLM(messages, cfg, Object.assign({}, options, { _skipJsonFormat: true }));
          }
          throw new Error(explainHttpStatus(res.status, t));
        });
      }
      var ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (!useStream || !res.body || ctype.indexOf('application/json') !== -1) {
        return res.json().then(function (json) {
          if (timer) clearTimeout(timer);
          var msgObj = json && json.choices && json.choices[0] && json.choices[0].message;
          var txt = (msgObj && (msgObj.content || (options.acceptReasoning && msgObj.reasoning_content))) || '';
          if (!txt) throw new Error('模型返回内容为空，请核查模型 ID 或可用额度');
          if (options.onToken && txt) options.onToken(txt, txt);
          return txt;
        });
      }
      var reader = res.body.getReader();
      var decoder = new TextDecoder('utf-8');
      var buffer = '';
      var full = '';
      function processLines(lines) {
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i].trim();
          if (!line || line.indexOf('data:') !== 0) continue;
          var dataStr = line.slice(5).trim();
          if (dataStr === '[DONE]') continue;
          try {
            var evt = JSON.parse(dataStr);
            var delta = evt && evt.choices && evt.choices[0] && evt.choices[0].delta && evt.choices[0].delta.content;
            if (delta) {
              full += delta;
              if (options.onToken) options.onToken(full, delta);
            }
          } catch (e) {}
        }
      }
      function pump() {
        return reader.read().then(function (step) {
          if (step.done) {
            if (timer) clearTimeout(timer);
            if (buffer.trim()) processLines([buffer]);
            if (!full) throw new Error('流式返回内容为空，请核查模型 ID 或稍后重试');
            return full;
          }
          buffer += decoder.decode(step.value, { stream: true });
          var lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';
          processLines(lines);
          return pump();
        });
      }
      return pump();
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      throw new Error(explainFetchError(err, baseUrl, true));
    });
  }

  function inferToolLink(queryText, ragContext) {
    if (ragContext && ragContext.length && ragContext[0] && ragContext[0].toolJump) {
      return ragContext[0].toolJump;
    }
    var text = String(queryText || '') + ' ' + (ragContext || []).map(function (r) { return r.title; }).join(' ');
    if (/免息分期|全款立减|机会成本/i.test(text)) {
      return { jump: 'calculator:installment', label: '前往免息分期 vs 全款对比' };
    }
    if (/等额本息|等额本金|月供|助学贷款.*还/i.test(text)) {
      return { jump: 'calculator:mortgage', label: '前往等额本息 vs 本金月供对比' };
    }
    if (/退税|劳务报酬|800|60000|汇算/i.test(text)) {
      return { jump: 'calculator:tax', label: '前往实习退税精确测算器' };
    }
    if (/自动续费|隐形订阅|连续包月/i.test(text)) {
      return { jump: 'budget:subscriptions', label: '前往隐形订阅清单排查' };
    }
    if (/irr|分期|日息|砍头息|校园贷|年化|利息|月费率/i.test(text)) {
      return { jump: 'calculator:irr', label: '前往真实利率 IRR 透视器' };
    }
    if (/汇率|换汇|留学|美元|欧元|信用卡|电汇|货币转换|dcc/i.test(text)) {
      return { jump: 'calculator:fx', label: '前往留学汇率与损耗计算器' };
    }
    if (/合同|押金|培训贷|租房|协议|违约金|试岗/i.test(text)) {
      return { jump: 'knowledge:contract', label: '前往合同红线扫描排查条款' };
    }
    if (/征信|花呗|白条|负债|助学贷款|最低还款/i.test(text)) {
      return { jump: 'balance:input', label: '前往资产负债表排查流动性' };
    }
    if (/复利|通胀|跑赢|存钱|定投|72法则/i.test(text)) {
      return { jump: 'calculator:compound', label: '前往复利与真实购买力模拟器' };
    }
    return { jump: 'knowledge:translator', label: '前往金融说明书拆解核查文案' };
  }

  function buildFollowUps(queryText, ragContext) {
    var q = String(queryText || '');
    if (ragContext && ragContext.length && Array.isArray(ragContext[0].followUps) && ragContext[0].followUps.length) {
      return ragContext[0].followUps.slice(0, 2);
    }
    if (/陷阱|骗|风险|维权|报警|借|贷|分期|合同/.test(q)) {
      return ['有哪些签约前必须核查的霸王条款词？', '消费分期表面月费率和真实年化差多少？'];
    }
    if (/税|实习|兼职/.test(q)) {
      return ['大学生实习被预扣 20% 劳务税次年怎么退？', '签劳动合同和劳务协议税费差多少？'];
    }
    if (/换汇|留学|美元|外币/.test(q)) {
      return ['交留学学费选银行电汇还是信用卡更省？', '什么是线下刷卡的 DCC 货币转换陷阱？'];
    }
    return ['消费分期月费率 0.6% 和真实年化 IRR 怎么算？', '国家助学贷款和商业校园贷有什么区别？'];
  }

  function resolveContextualRag(cleanedQuery, history) {
    var directHits = KB.searchKnowledgeBase(cleanedQuery, 3);
    if (directHits.length > 0) {
      return { hits: directHits, usedContext: false };
    }
    var isContextualAsk = cleanedQuery.length <= 28 ||
      /^(?:能|请|再|那|它|这|为啥|为什么|怎么|具体|举个|还有|如果|风险|区别|例子|对比)/.test(cleanedQuery);
    if (isContextualAsk && Array.isArray(history) && history.length > 0) {
      for (var i = history.length - 1; i >= 0; i--) {
        if (history[i] && history[i].role === 'user' && history[i].content) {
          var mergedHits = KB.searchKnowledgeBase(String(history[i].content) + ' ' + cleanedQuery, 3);
          if (mergedHits.length > 0) {
            return { hits: mergedHits, usedContext: true };
          }
          break;
        }
      }
    }
    return { hits: [], usedContext: false };
  }

  function tryComputeInlineDemo(cleanedQuery) {
    if (!Engines) return '';
    var q = String(cleanedQuery || '');

    // 1. 识别“月费率 X%，分 N 期借 P”或“借 P 分 N 期，每期还 Y”
    var feeRateLoan = q.match(/月费率\s*(\d+(?:\.\d+)?)\s*%.*?(\d+)\s*期.*?(?:借|本金|贷)\s*(\d+(?:\.\d+)?)/) ||
      q.match(/(?:借|本金|贷)\s*(\d+(?:\.\d+)?).*?(\d+)\s*期.*?月费率\s*(\d+(?:\.\d+)?)\s*%/);
    if (feeRateLoan && Engines.analyzeLoanIRR) {
      var isFirstPattern = q.indexOf('月费率') < q.search(/(?:借|本金|贷)/);
      var mFeePct = Number(isFirstPattern ? feeRateLoan[1] : feeRateLoan[3]);
      var periodsF = Math.floor(Number(feeRateLoan[2]));
      var principalF = Number(isFirstPattern ? feeRateLoan[3] : feeRateLoan[1]);
      if (principalF > 0 && periodsF > 0 && mFeePct > 0) {
        var monthlyPayF = principalF / periodsF + principalF * (mFeePct / 100);
        var irrF = Engines.analyzeLoanIRR({ nominal: principalF, received: principalF, periods: periodsF, payment: monthlyPayF });
        if (irrF.status === 'over' || irrF.status === 'ok') {
          return '【引擎实算】按借款 ¥' + principalF.toLocaleString() + ' 分 ' + periodsF + ' 期、月费率 ' + mFeePct + '%（每期还 ¥' + monthlyPayF.toFixed(2) + '）代入 IRR 引擎：真实年化利率为 ' + irrF.aprIrr.toFixed(2) + '%（约合宣传年化 ' + (mFeePct * 12).toFixed(2) + '% 的 ' + (irrF.aprIrr / Math.max(0.01, mFeePct * 12)).toFixed(2) + ' 倍' + (irrF.status === 'over' ? '，已超过 4 倍 LPR 红线 ' + irrF.redline.toFixed(2) + '%' : '') + '）。';
        }
      }
    }

    var directPayLoan = q.match(/(?:借|贷|本金|分期)\s*(\d+(?:\.\d+)?)\s*元?.*?(\d+)\s*期.*?(?:每期|每月|月还|还款)\s*(?:还|仅还|付)?\s*(\d+(?:\.\d+)?)\s*元?/);
    if (directPayLoan && Engines.analyzeLoanIRR) {
      var pVal = Number(directPayLoan[1]);
      var nVal = Math.floor(Number(directPayLoan[2]));
      var payVal = Number(directPayLoan[3]);
      var cutMatch = q.match(/(?:手续费|服务费|砍头息|扣除)\s*(\d+(?:\.\d+)?)\s*元?/);
      var cutVal = cutMatch ? Number(cutMatch[1]) : 0;
      var recVal = Math.max(1, pVal - cutVal);
      if (pVal > 0 && nVal > 0 && payVal * nVal > recVal) {
        var irrD = Engines.analyzeLoanIRR({ nominal: pVal, received: recVal, periods: nVal, payment: payVal });
        if (irrD.status === 'over' || irrD.status === 'ok') {
          return '【引擎实算】名义本金 ¥' + pVal.toLocaleString() + (cutVal > 0 ? '（扣除前置费用实际到手 ¥' + recVal.toLocaleString() + '）' : '') + '，分 ' + nVal + ' 期每期还 ¥' + payVal.toFixed(2) + '，真实年化 IRR 达 ' + irrD.aprIrr.toFixed(2) + '%' + (irrD.status === 'over' ? '（已突破 ' + irrD.redline.toFixed(2) + '% 司法保护参考红线）' : '') + '。';
        }
      }
    }

    // 2. 识别“实习月薪 X 干 N 个月退税”
    var taxMatch = q.match(/(?:实习|兼职|劳务).*?(?:月薪|每月|工资|月入|收入)\s*(\d+(?:\.\d+)?)\s*元?.*?(?:干|做|实习|发|共)?\s*(\d+)\s*个?月/);
    if (taxMatch && Engines.calculateInternshipTaxRefund) {
      var wage = Number(taxMatch[1]);
      var mos = Math.min(12, Math.max(1, Math.floor(Number(taxMatch[2]))));
      if (wage > 0 && mos > 0) {
        var taxR = Engines.calculateInternshipTaxRefund({ monthlyWage: wage, months: mos, otherIncome: 0, deductions: 0 });
        return '【引擎实算】按劳务报酬月入 ¥' + wage.toLocaleString() + '、共 ' + mos + ' 个月测算：当期每月预扣 ¥' + taxR.monthlyWithheld.toFixed(0) + '（累计预扣 ¥' + taxR.totalWithheld.toFixed(0) + '）；若无其他综合所得，次年汇算享受 6 万元免征额后应纳税 ¥' + taxR.finalTax.toFixed(0) + '，可申请退税 ¥' + taxR.refund.toFixed(0) + '。';
      }
    }

    return '';
  }

  function buildQAPromptMessages(cleanedQuery, history, ragContext) {
    var ragText = (ragContext && ragContext.length)
      ? ragContext.map(function (r, idx) {
          return '[' + (idx + 1) + '] ' + r.title + '（分类：' + r.category + '）\n要点：' + r.detail + '\n风控警示：' + r.warning + '\n来源：' + r.source;
        }).join('\n\n')
      : '未直接命中本地词条，请以金融助手和风险控制官身份给出稳健、通俗、合规的基础概念与风险解读。';

    var sysContent = COMPLIANCE_SYSTEM + '\n\n' + UNIFIED_PERSONA_PROMPT +
      '\n\n请参考以下本地 RAG 知识底座片段，以「' + AI_IDENTITY + '」的统一身份直接、清晰地回答用户问题。不要输出“校园生活类比”“核心机制”“风险与避坑提醒”等固定分段标题，直接给出简明回答；若存在隐性费用或风险红线请自然点明；最后如适合可附 2 条“延伸追问：”（必须站在用户向 AI 提问的视角，例如“货币基金和 R2 理财哪个风险更低？”，严禁写成“请问您想了解……”等 AI 反问用户语气）。\n\n' +
      '【本地 RAG 检索片段】\n' + ragText;

    var msgs = [{ role: 'system', content: sysContent }];
    if (Array.isArray(history)) {
      history.slice(-6).forEach(function (h) {
        if (h && (h.role === 'user' || h.role === 'assistant') && h.content) {
          msgs.push({ role: h.role, content: String(h.content).slice(0, 800) });
        }
      });
    }
    msgs.push({ role: 'user', content: cleanedQuery });
    return msgs;
  }

  function dispatchAI(endpoint, payload, mockBuilder, redactedCount) {
    var cfg = loadConfig();
    if (cfg.mode !== 'remote') {
      return Promise.resolve({
        ok: true,
        source: 'mock',
        fallbackUsed: false,
        redactedCount: redactedCount || 0,
        data: mockBuilder(),
      });
    }

    return postRemote(endpoint, payload, cfg)
      .then(function (remoteData) {
        return {
          ok: true,
          source: 'remote',
          fallbackUsed: false,
          redactedCount: redactedCount || 0,
          data: remoteData,
        };
      })
      .catch(function (err) {
        if (!cfg.fallbackToMock) {
          return {
            ok: false,
            source: 'remote',
            fallbackUsed: false,
            redactedCount: redactedCount || 0,
            error: err.message || '远程接口请求失败',
          };
        }
        return {
          ok: true,
          source: 'mock',
          fallbackUsed: true,
          fallbackReason: err.message || '远程接口不可达，已自动降级为本地规则引擎',
          redactedCount: redactedCount || 0,
          data: mockBuilder(),
        };
      });
  }

  // ==================== 预留接口 1：金融助手和风险控制官问答 ====================
  function askFinanceQA(params) {
    var t0 = Date.now();
    var rawQuery = (params && params.query) || '';
    var persona = AI_IDENTITY;
    var history = (params && params.history) || [];
    var onToken = params && params.onToken;
    var cfg = loadConfig();

    var pii = PIIGuard.redactPII(rawQuery);
    var guard = PIIGuard.checkStockAdviceGuardrail(pii.cleaned);

    if (guard.blocked) {
      return Promise.resolve({
        ok: true,
        source: 'guardrail',
        fallbackUsed: false,
        redactedCount: pii.count,
        trace: {
          mode: cfg.mode,
          model: 'CampusPIIGuard',
          persona: persona,
          redactedCount: pii.count,
          redactedTypes: pii.types,
          guardrailBlocked: true,
          ragHits: [],
          latencyMs: Date.now() - t0,
          messages: [{ role: 'user', content: pii.cleaned }],
        },
        data: {
          blocked: true,
          title: '合规护栏已拦截 · 严禁非法荐股',
          reason: guard.reason,
          suggestion: '建议您从公司基本面出发，学习关注市盈率 (PE)、现金流质量与分散配置原则，警惕校园内“内幕消息/稳赚群”陷阱。',
          matchedEntries: [],
          followUps: ['什么是股票市盈率 PE？', '为什么“稳赚内部消息群”往往是陷阱？'],
          suggestedTool: { jump: 'knowledge:kb', label: '查看合规金融知识图谱' },
        },
      });
    }

    var ragResolution = resolveContextualRag(pii.cleaned, history);
    var ragContext = ragResolution.hits;
    var inlineCalcNote = tryComputeInlineDemo(pii.cleaned);
    var messages = buildQAPromptMessages(pii.cleaned, history, ragContext);
    var suggestedTool = inferToolLink(pii.cleaned, ragContext);
    var defaultFollowUps = buildFollowUps(pii.cleaned, ragContext);

    function buildMockQA(fallbackReason) {
      var latency = Date.now() - t0;
      var trace = {
        mode: fallbackReason ? cfg.mode + ' -> mock' : 'mock',
        model: '本地 RAG 检索 + 金融风控引擎',
        persona: persona,
        redactedCount: pii.count,
        redactedTypes: pii.types,
        guardrailBlocked: false,
        ragHits: ragContext.map(function (r) { return { id: r.id, title: r.title, category: r.category, source: r.source }; }),
        latencyMs: latency,
        messages: messages,
        fallbackReason: fallbackReason || '',
      };
      if (ragContext.length > 0) {
        var top = ragContext[0];
        var second = ragContext.length > 1 ? ragContext[1] : null;
        var analogyText = top.analogy;
        var detailText = top.detail;
        var warningText = '风险控制提示：' + top.warning;

        if (second && (/区别|对比|差异|还是|哪个/.test(pii.cleaned) || ragResolution.usedContext)) {
          detailText += ' ｜ 关联对照（' + second.title + '）：' + second.detail;
        }
        if (top.category === '反诈与合同避坑' || top.category === '信用与消费分期' || top.riskLevel === 'high' || /借|贷|分期|骗|陷阱|合同|违约|风险|维权/.test(pii.cleaned)) {
          detailText += ' 风险控制与维权提示：' + top.warning + ' 若遇诱导分期、违规扣费或欺诈，请保留合同、转账记录与聊天截图，拨打 12378（金融消保）/ 12315 投诉，涉威胁恐吓立即拨打 110。';
        } else {
          detailText += ' 风险控制提示：' + top.warning;
        }

        if (inlineCalcNote) {
          detailText = inlineCalcNote + ' ' + detailText;
        }

        return {
          trace: trace,
          data: {
            blocked: false,
            title: top.title,
            analogy: analogyText,
            detail: detailText,
            warning: warningText,
            source: top.source + ' (' + top.updatedAt + ')',
            matchedEntries: ragContext,
            followUps: defaultFollowUps,
            suggestedTool: suggestedTool,
          },
        };
      }

      var fallbackAnalogy = '可先把任何金融产品或合同拆成“钱去了哪里、什么时候能拿回、全部隐性成本是多少、最坏会亏多少”四项核查标准。';
      var fallbackDetail = (inlineCalcNote ? inlineCalcNote + ' ' : '') +
        '本地知识库（共 ' + KB.ENTRIES.length + ' 条权威词条）暂未精确命中“' + pii.cleaned.slice(0, 28) + '”。';
      if (/借|贷|分期|利息|白条|花呗/.test(pii.cleaned)) {
        fallbackDetail += '涉及借贷与分期时，核心是核查“实际到手本金（防砍头息）+ 每期还款额”对应的真实年化 IRR，并与 4 倍 LPR（12.40%）司法红线对照。';
      } else if (/基金|股票|理财|存款|收益|投资/.test(pii.cleaned)) {
        fallbackDetail += '涉及理财投资时，先区分“受 50 万存款保险保障的存款”与“打破刚兑、净值波动的 R1–R5 理财/基金”，生活费与学费绝不投入封闭期或高波动权益资产。';
      } else if (/合同|租房|兼职|实习|押金|退税/.test(pii.cleaned)) {
        fallbackDetail += '涉及签约或兼职实习时，坚决拒绝“交押金/扣证件/先学后付培训贷/无薪试岗”，并可用「合同红线扫描」与「实习退税计算器」进一步排查。';
      } else {
        fallbackDetail += '你可以尝试换用更具体的金融关键词（如“市盈率 PE / R3 理财 / 助学贷款 / 培训贷 / 实习退税 / DCC 换汇”），或在右上角切换到智谱云端模型获取解答。';
      }

      return {
        trace: trace,
        data: {
          blocked: false,
          title: '概念拆解与风险控制核查框架',
          analogy: fallbackAnalogy,
          detail: fallbackDetail,
          warning: '金融与风控提示仅供参考，不构成任何投资或借贷建议；切换智谱云端模型可获开放式深度多轮解答。',
          source: '校园财智通本地 RAG 知识底座 (2026-11)',
          matchedEntries: [],
          followUps: defaultFollowUps,
          suggestedTool: suggestedTool,
        },
      };
    }

    if (cfg.mode === 'direct') {
      return callDirectLLM(messages, cfg, { onToken: onToken })
        .then(function (rawReply) {
          var latency = Date.now() - t0;
          var unwrapped = unwrapQaPayloadText(rawReply);
          var cleanReply = '';
          var followMatches = [];
          if (unwrapped) {
            cleanReply = unwrapped.answer;
            followMatches = unwrapped.followUps || [];
          } else {
            var fuRegex = /(?:###\s*)?延伸(?:可)?追问[：:\s]*([\s\S]*)$/i;
            var fuSection = rawReply.match(fuRegex);
            if (fuSection) {
              fuSection[1].split(/\r?\n/).forEach(function (ln) {
                var cleanLn = ln.replace(/^\s*(?:[-*•↳]+\s*|\d+[.、)）]\s*)/, '').trim();
                if (cleanLn && cleanLn.length >= 4 && cleanLn.length <= 45) followMatches.push(cleanLn);
              });
            }
            cleanReply = fuSection ? rawReply.replace(fuRegex, '').trim() : rawReply;
            followMatches = sanitizeUserFollowUps(followMatches);
          }
          return {
            ok: true,
            source: 'direct',
            fallbackUsed: false,
            redactedCount: pii.count,
            trace: {
              mode: 'direct',
              model: cfg.llmModel,
              persona: persona,
              redactedCount: pii.count,
              redactedTypes: pii.types,
              guardrailBlocked: false,
              ragHits: ragContext.map(function (r) { return { id: r.id, title: r.title, category: r.category, source: r.source }; }),
              latencyMs: latency,
              messages: messages,
            },
            data: {
              blocked: false,
              title: ragContext[0] ? (AI_IDENTITY + ' · ' + ragContext[0].title) : (AI_IDENTITY + ' · ' + pii.cleaned.slice(0, 20)),
              markdown: cleanReply,
              source: cfg.llmModel + (ragContext.length ? ' + RAG(' + ragContext.length + '条)' : ''),
              matchedEntries: ragContext,
              followUps: followMatches.length ? followMatches : defaultFollowUps,
              suggestedTool: suggestedTool,
            },
          };
        })
        .catch(function (err) {
          if (!cfg.fallbackToMock) {
            return { ok: false, source: 'direct', fallbackUsed: false, redactedCount: pii.count, error: err.message || '直连大模型调用失败' };
          }
          var fb = buildMockQA(err.message);
          return { ok: true, source: 'mock', fallbackUsed: true, fallbackReason: err.message, redactedCount: pii.count, trace: fb.trace, data: fb.data };
        });
    }

    if (cfg.mode === 'remote') {
      return postRemote(ENDPOINTS.qa, { query: pii.cleaned, history: history, persona: persona, ragContext: ragContext }, cfg)
        .then(function (remoteData) {
          var normalizedData = Object.assign({ suggestedTool: suggestedTool }, remoteData);
          var unwrappedRemote = unwrapQaPayloadText(normalizedData.answer || normalizedData.markdown || '');
          if (unwrappedRemote) {
            normalizedData.answer = unwrappedRemote.answer;
            normalizedData.followUps = unwrappedRemote.followUps;
          }
          var cleanRemoteFollowUps = sanitizeUserFollowUps(normalizedData.followUps);
          normalizedData.followUps = cleanRemoteFollowUps.length ? cleanRemoteFollowUps : defaultFollowUps;
          return {
            ok: true,
            source: 'remote',
            fallbackUsed: false,
            redactedCount: pii.count,
            trace: {
              mode: 'remote',
              model: '智谱 AI',
              persona: persona,
              redactedCount: pii.count,
              redactedTypes: pii.types,
              guardrailBlocked: false,
              ragHits: ragContext.map(function (r) { return { id: r.id, title: r.title, category: r.category, source: r.source }; }),
              latencyMs: Date.now() - t0,
              messages: messages,
            },
            data: normalizedData,
          };
        })
        .catch(function (err) {
          if (!cfg.fallbackToMock) {
            return { ok: false, source: 'remote', fallbackUsed: false, redactedCount: pii.count, error: err.message || '远程接口请求失败' };
          }
          var fb = buildMockQA(err.message);
          return { ok: true, source: 'mock', fallbackUsed: true, fallbackReason: err.message, redactedCount: pii.count, trace: fb.trace, data: fb.data };
        });
    }

    var localRes = buildMockQA('');
    return Promise.resolve({
      ok: true,
      source: 'mock',
      fallbackUsed: false,
      redactedCount: pii.count,
      trace: localRes.trace,
      data: localRes.data,
    });
  }

  // ==================== 预留接口 2：理财说明书“翻译官” ====================
  function translateFinancialDoc(params) {
    var t0 = Date.now();
    var rawText = (params && params.text) || '';
    var pii = PIIGuard.redactPII(rawText);
    var cleaned = pii.cleaned;
    var cfg = loadConfig();

    function mockTranslate() {
      var isScamHighYield = /保本高息|稳赚不赔|零风险高回报|日返利|拉人头|内部渠道|月息\s*[2-9]%|保本保收益.*(?:[6-9]|\d{2,})%/.test(cleaned);
      var isTrap = /日息|万分之|万五|月费率|校园.*分期|免押金分期|手续费|砍头息|借\s*\d+|秒批|零门槛/.test(cleaned);
      var isAutoRenewTrap = /首月\s*[01]\s*元|免费领.*保|自动续费|自动扣款|先用后付/.test(cleaned);
      var isZeroInterestPromo = /免息分期|0\s*息|分期免息|全款立减/.test(cleaned);
      var isStructuredDeposit = /结构性存款|挂钩.*期权|看涨|看跌/.test(cleaned);
      var isCashTool = /货币基金|余额宝|零钱通|国债逆回购|七日年化|存款保险|定期存款|大额存单/.test(cleaned);

      var rateMatch = cleaned.match(/(?:业绩比较基准|预期年化|最高预期年化收益率|年化收益率|年化|利率|利息)[：:约为\s]*(\d+(?:\.\d+)?%?(?:\s*[-–~至]\s*\d+(?:\.\d+)?%?)?)/);
      var floorRateMatch = cleaned.match(/(?:保底年化收益率|保底收益|最低保底|保底)[：:约为\s]*(\d+(?:\.\d+)?%)/);
      var maxRateMatch = cleaned.match(/(?:最高预期年化收益率|最高年化|最高预期|最高)[：:约为\s]*(\d+(?:\.\d+)?%)/);
      var lockMatch = cleaned.match(/(?:封闭期?|锁定期?|存续期|期限)[：:约为\s]*(\d+\s*[天月年])/);
      var rLevelMatch = cleaned.match(/R[1-5]/i);
      var feeMatches = cleaned.match(/(?:固定管理费|管理费|托管费|销售服务费|服务费|咨询费|手续费)[：:约为\s]*(?:\d+(?:\.\d+)?\s*(?:元|%\/年|%))/g);

      var rateLabel = rateMatch ? rateMatch[1] : '未明确标注';
      var lockLabel = lockMatch ? lockMatch[1] : (/随取随用|随时赎回|T\+0|快赎/.test(cleaned) ? '支持随用随取（留意快赎日限额）' : '未明确标注（购买前须核查 T+N 赎回规则）');
      var rLabel = rLevelMatch ? rLevelMatch[0].toUpperCase() : '';
      var feeLabel = feeMatches && feeMatches.length ? feeMatches.join('，') : '需核查管理费、托管费与提前赎回费';

      if (isScamHighYield) {
        return {
          riskBadge: 'red',
          riskLabel: '极高危 · 疑似违规集资/保本骗局',
          headline: '红牌警示 · 违背资管新规的“保本高息”话术',
          logic: '正规金融机构已严禁承诺“保本保高收益”；凡宣称零风险、高月息、日返利或“内部渠道稳赚”，极可能是非法集资或资金盘骗局。',
          liquidity: '初期常允许小额提现博取信任，一旦大额资金进入即限制赎回甚至直接跑路。',
          hiddenFees: '常见以“解冻费/保证金/税费”名义要求继续转账才能提现。',
          drawdown: '本金存在 100% 血本无归风险！切勿转账或拉同学入局，如遇疑似诈骗请立即拨打 110 或 96110 反诈专线。',
          redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
          redactedTypes: pii.types,
        };
      }

      if (isTrap) {
        var loanCalcNote = '';
        if (Engines && Engines.analyzeLoanIRR) {
          var lMatch = cleaned.match(/(?:借|本金|贷)\s*(\d+(?:\.\d+)?)\s*元?.*?(\d+)\s*期.*?(?:每期|每月|仅还)\s*(?:还|仅还)?\s*(\d+(?:\.\d+)?)\s*元?/);
          var cutMatch = cleaned.match(/(?:放款前收取|手续费|服务费|砍头息)\s*(\d+(?:\.\d+)?)\s*元?/);
          if (lMatch) {
            var nom = Number(lMatch[1]);
            var per = Math.floor(Number(lMatch[2]));
            var pay = Number(lMatch[3]);
            var cut = cutMatch ? Number(cutMatch[1]) : 0;
            var rec = Math.max(1, nom - cut);
            if (nom > 0 && per > 0 && pay * per > rec) {
              var irrRes = Engines.analyzeLoanIRR({ nominal: nom, received: rec, periods: per, payment: pay });
              if (irrRes.status === 'over' || irrRes.status === 'ok') {
                loanCalcNote = '【本地 IRR 实算】名义借 ¥' + nom.toLocaleString() + (cut > 0 ? '、扣前置费 ¥' + cut + ' 后实际到手 ¥' + rec.toLocaleString() : '') + '，分 ' + per + ' 期每期还 ¥' + pay + '，真实年化 IRR 高达 ' + irrRes.aprIrr.toFixed(2) + '%（司法参考红线 ' + irrRes.redline.toFixed(2) + '%）！';
              }
            }
          }
        }
        return {
          riskBadge: 'red',
          riskLabel: '高风险 · 警惕隐性高息与砍头息',
          headline: '红牌高危警示 · 疑似高息消费分期/校园贷营销',
          logic: (loanCalcNote ? loanCalcNote + ' ' : '') + '宣传常以“日息低/免押金/每期只要几百”制造低价错觉；等额分期下由于本金逐月归还，真实年化 IRR 往往是表面费率的 1.8–2 倍以上。',
          liquidity: /提前还款.*剩余全部手续费/.test(cleaned)
            ? '已明确“提前还款仍须缴纳剩余全部手续费”，哪怕有钱提前还也省不下利息，资金灵活性极差。'
            : '提前结清通常仍需支付全额剩余手续费或高额违约金，资金弹性极差。',
          hiddenFees: '重点核查放款前扣除的“咨询费/服务费/砍头息”（' + feeLabel + '），以及逾期后的高额复利罚息条款。',
          drawdown: '若未能按期还款将直接影响个人征信 5 年，切忌“以贷养贷”。可点击下方按钮在计算器进一步核验真实年利率。',
          redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
          redactedTypes: pii.types,
        };
      }

      if (isAutoRenewTrap) {
        return {
          riskBadge: 'yellow',
          riskLabel: '中高警惕 · 诱导连续扣费条款',
          headline: '黄牌预警 · 警惕“低价首期/先用后付”自动续费陷阱',
          logic: '通过“首月 1 元”或“0 元先享”极低门槛诱导开通免密/代扣授权，实质在第二个月起恢复原价按月自动扣费。',
          liquidity: '往往将取消入口隐藏在多层二级菜单中，且部分保险/会员退订需联系人工客服或按短期费率扣费。',
          hiddenFees: '重点核查首期之后第 2–12 期的实际扣费总额与默认勾选的附加险/增值包。',
          drawdown: '虽不直接造成剧烈行情亏损，但易造成长期静默现金流漏损；务必在微信/支付宝「自动扣费」中核查关闭。',
          redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
          redactedTypes: pii.types,
        };
      }

      if (isZeroInterestPromo) {
        return {
          riskBadge: 'yellow',
          riskLabel: '消费比价 · 核查全款隐含折扣',
          headline: '黄牌提示 · “免息分期”需核算机会成本与现金流压力',
          logic: '若“免息分期”与全款同价（无任何优惠），则分期相当于免费保留资金时间价值；但若选分期就必须放弃“全款立减/赠品折扣”，该放弃的差价即为隐含利息成本。',
          liquidity: '分期期间每月固定占用生活费现金流，多笔免息分期叠加易引发后续月份预算吃紧。',
          hiddenFees: '核查是否强制绑定碎屏险、服务费或提前结清手续费，以及逾期后按日万五罚息条款。',
          drawdown: '建议用「5. 金融计算器 → 免息分期对比」输入全款立减金额测算是否划算。',
          redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
          redactedTypes: pii.types,
        };
      }

      if (rLabel === 'R4' || rLabel === 'R5' || /股票|权益|衍生品|期货|高波动|偏股/.test(cleaned)) {
        return {
          riskBadge: 'red',
          riskLabel: (rLabel || 'R4+') + ' 中高/高风险',
          headline: '红牌提示 · 高波动权益/衍生品类资产',
          logic: '主要投向股票或高波动资产（标注基准 ' + rateLabel + '），收益完全随市场净值起伏，不保本也不保收益。',
          liquidity: '封闭/持有期：' + lockLabel + '；若遇市场下跌被迫在低位赎回将造成实际亏损（基金不满 7 天赎回常扣 1.5% 惩罚性费用）。',
          hiddenFees: '核实申购费、赎回惩罚费、运作费用（' + feeLabel + '）及超额业绩报酬分成。',
          drawdown: '历史最大回撤可能达到 15%–40% 以上，不建议投入未来 1 年内需要用到的学费或生活费。',
          redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
          redactedTypes: pii.types,
        };
      }

      if (isStructuredDeposit) {
        var floorStr = floorRateMatch ? floorRateMatch[1] : '约 1.0%–1.5%';
        var capStr = maxRateMatch ? maxRateMatch[1] : rateLabel;
        var hasIns = /存款保险|50\s*万/.test(cleaned);
        return {
          riskBadge: 'green',
          riskLabel: '表内存款 · 收益区间浮动',
          headline: '绿牌提示 · 结构性存款（保底低息 + 期权博弈上限）',
          logic: '本质是“普通定期存款保底（本金 + ' + floorStr + ' 保底年化）+ 拿部分利息挂钩黄金/汇率期权博取最高 ' + capStr + ' 收益”。' + (hasIns ? '50 万元以内受《存款保险条例》保障，本金安全性高。' : '请确认属于银行表内结构性存款而非理财产品。'),
          liquidity: '存续期/期限：' + lockLabel + '；' + (/不支持提前|不可提前/.test(cleaned) ? '文本已明确存续期内不支持提前部分支取，流动性锁定较死。' : '通常不支持提前支取，请仅用确定闲置期匹配的资金参与。'),
          hiddenFees: '结构性存款一般不单收显性管理费，但期权触发条件较苛刻，实际到期收益常落在保底与中间档之间。',
          drawdown: '本金受表内存款机制保护，最大“风险”主要是达不到最高预期收益（只拿到 ' + floorStr + ' 保底息）的机会成本。',
          redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
          redactedTypes: pii.types,
        };
      }

      if (rLabel === 'R3' || /固收\+|净值|债券|封闭|混合/.test(cleaned)) {
        return {
          riskBadge: 'yellow',
          riskLabel: (rLabel || 'R3') + ' 中等风险',
          headline: '黄牌关注 · 净值型固收+ / 中等风险产品',
          logic: '通常以债券/存单打底，搭配少量权益或可转债增厚收益；标注的“' + rateLabel + '”仅为业绩比较基准，非保本承诺。',
          liquidity: '封闭期/期限：' + lockLabel + '，期间不可提前支取，务必与生活费支出周期错配隔离。',
          hiddenFees: '费用提示：' + feeLabel + '，实际到手收益须在扣除上述运作费用后计算。',
          drawdown: '债市利率上行或股市回调期间，产品净值可能短暂跌破面值，持有期不足易产生浮亏。',
          redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
          redactedTypes: pii.types,
        };
      }

      if (isCashTool) {
        return {
          riskBadge: 'green',
          riskLabel: (rLabel || 'R1') + ' 现金管理/存款',
          headline: '绿牌提示 · 稳健现金管理工具或银行存款',
          logic: '参考收益：' + rateLabel + '。若是货币基金（零钱通/余额宝）、国债逆回购或表内存款，主要投向高信用短期资产或国债抵押，本金回撤概率极低。',
          liquidity: '流动性：' + lockLabel + '；需留意货币基金单日快速赎回 1 万元限额及逆回购节前 T+1 可取时间差。',
          hiddenFees: '费用参考：' + feeLabel + '（页面展示的“七日年化”通常已扣除管理费与托管费）。',
          drawdown: '整体回撤风险很低，适合放置近期生活费与应急备用金；仍须遵守不轻信非官方高息跳转的原则。',
          redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
          redactedTypes: pii.types,
        };
      }

      return {
        riskBadge: 'green',
        riskLabel: (rLabel || 'R1–R2') + ' 常规核查',
        headline: '绿牌提示 · 基础稳健型说明常规拆解',
        logic: '预计收益参考：' + rateLabel + '。需区分清楚究竟是受《存款保险条例》50 万元保障的表内存款，还是“不保本净值型”的 R1–R2 理财。',
        liquidity: '流动性参考：' + lockLabel + '，关注封闭期限制与赎回到账时间差（T+1 / T+2）。',
        hiddenFees: '费用参考：' + feeLabel + '。',
        drawdown: '虽然整体标称风险相对较低，但仍须遵守“不保本、不轻信口头高息承诺、生活费留足应急金”原则。',
        redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
        redactedTypes: pii.types,
      };
    }

    if (cfg.mode === 'direct') {
      var sysPrompt = COMPLIANCE_SYSTEM +
        '\n请拆解用户粘贴的理财说明书或借贷营销文案（已完成端侧 PII 脱敏），仅输出合法 JSON：' +
        '{"riskBadge":"red|yellow|green","riskLabel":"简短风险标签","headline":"一句总结标题","logic":"核心收益/计息逻辑","liquidity":"封闭期与流动性风险","hiddenFees":"隐性费用拆解","drawdown":"最大回撤或违约后果"}';
      return callDirectLLM([{ role: 'system', content: sysPrompt }, { role: 'user', content: cleaned }], cfg, { jsonMode: true })
        .then(function (txt) {
          var parsed = parseJsonSafely(txt);
          return {
            ok: true, source: 'direct', fallbackUsed: false, redactedCount: pii.count, latencyMs: Date.now() - t0, model: cfg.llmModel,
            data: Object.assign({ redactedPreview: cleaned.slice(0, 120), redactedTypes: pii.types }, parsed),
          };
        })
        .catch(function (err) {
          if (!cfg.fallbackToMock) return { ok: false, source: 'direct', fallbackUsed: false, redactedCount: pii.count, error: err.message };
          return { ok: true, source: 'mock', fallbackUsed: true, fallbackReason: err.message, redactedCount: pii.count, latencyMs: Date.now() - t0, data: mockTranslate() };
        });
    }

    return dispatchAI(ENDPOINTS.translate, { text: cleaned }, mockTranslate, pii.count);
  }

  var VALID_CONTRACT_TYPES = { auto: true, parttime: true, training: true, rent: true, loan: true };

  // ==================== 预留接口 2.1：合同红线与套路条款扫描 ====================
  function scanContractRisk(params) {
    var t0 = Date.now();
    var rawText = (params && params.text) || '';
    var rawType = String((params && params.contractType) || 'auto');
    var contractType = VALID_CONTRACT_TYPES[rawType] ? rawType : 'auto';
    var pii = PIIGuard.redactPII(rawText);
    var cleaned = pii.cleaned;
    var cfg = loadConfig();

    function mockScan() {
      var rules = [
        {
          re: /培训贷|教育分期|先学后付|合作金融|分期学|就业包分配|签约分期/,
          tag: '培训贷 / 分期绑定陷阱',
          severity: 'high',
          explanation: '常见于兼职招聘或高薪转行广告，诱导在第三方金融平台签下长期分期贷款；即便退课或未找到工作仍需继续还款。',
          advice: '拒绝现场扫码办理任何分期/贷款 App，坚持“未实际授信不签电子分期协议”。',
        },
        {
          re: /保证金|押金|入职费|工装费|体检费|刷单|垫资|扣押身份证|扣押证件|学生证原件/,
          tag: '兼职收费 / 押金违法条款',
          severity: 'high',
          explanation: '根据《劳动合同法》及校园防诈规范，正规兼职与实习不得向求职者收取押金、保证金或扣押身份证件原件。',
          advice: '凡要求先交钱、垫付货款或扣留证件的兼职，立即停止并拉黑。',
        },
        {
          re: /无薪试岗|试岗期不计|试工期间无工资|试用期无底薪|培训期不发工资|未通过考核不结算/,
          tag: '无薪试岗 / 白嫖劳动条款',
          severity: 'high',
          explanation: '部分不良兼职以“试岗期 3–7 天不发工资”“未达标不结算”免费占用学生劳动力，违反劳动报酬保障原则。',
          advice: '坚持“试岗即算薪”，要求书面写明出勤小时/日薪标准及最低保底报酬结算日。',
        },
        {
          re: /高额违约金|概不退还|最终解释权|单方解除|单方面修改|违约金.*30%|每日.*千分之|罚息|复利/,
          tag: '显失公平 / 霸王违约条款',
          severity: 'high',
          explanation: '通过“概不退还”“单方解约”“畸高违约金”锁死退出通道，违约成本远超实际损失。',
          advice: '签约前要求划掉“概不退还/单方最终解释权”，并将违约金上限协商为不超过未履行部分合理比例。',
        },
        {
          re: /空白合同|签空白|个人微信收款|个人账户收款|代办营业执照|挂名法人|提供银行卡|跑分/,
          tag: '空白合同 / 账户洗钱高危风险',
          severity: 'high',
          explanation: '签署空白合同易被对方事后填加债务；出借银行卡收款或“挂名法人”则可能涉嫌违法犯罪与帮信罪。',
          advice: '坚决不签空白页合同，拒绝个人微信代收公司款项，绝对不出租出借银行卡或代办执照。',
        },
        {
          re: /授权扣款|代扣协议|连带担保|失信名单|口头承诺|以实际为准/,
          tag: '资金代扣 / 口头空头支票',
          severity: 'medium',
          explanation: '“授权自动代扣”可能导致银行卡被直接扣费；“口头承诺”未写入书面合同时在维权中极难举证。',
          advice: '取消不必要免密/代扣授权；所有薪资、押金退还条件必须白纸黑字写进合同并加盖公章。',
        },
        {
          re: /商水商电|退租.*扣除|克扣押金|强制转租|卫生费.*扣|未满租期不退|甲方单方面核定/,
          tag: '租房水电与押金克扣隐患',
          severity: 'medium',
          explanation: '校外租房若未明确水电计价标准（民水民电 vs 商业高价）和退租验房清单，退租时极易被借口扣光押金。',
          advice: '签约时拍照留存房屋现状与水电表底数，写明民水民电标准与押金退还时限（如退房后 3 个工作日内）。',
        },
        {
          re: /二房东|转租.*不承担|自然损耗.*乙方承担|家电维修.*租客|任意清退|提前收房不赔/,
          tag: '转租权属不清与维修责任转嫁',
          severity: 'medium',
          explanation: '若签署对象为二房东且无原房东书面转租授权，后续易发生被原房东清退且押金难退的纠纷；自然老化损耗不应由租客买单。',
          advice: '核验房产证及原房东书面同意转租声明，并在条款中明确“设施自然老化维修由房东承担”。',
        },
        {
          re: /竞业限制|竞业协议|服务期.*违约|实习.*赔偿|离职须赔偿培训费/,
          tag: '不合理竞业限制或高额服务期赔付',
          severity: 'medium',
          explanation: '普通实习生一般不负有竞业限制义务，且如无真金白银专项脱产培训发票，企业不得随意要求离职赔偿“培训费”。',
          advice: '实习协议应删除竞业限制与“离职赔付天价培训费”条款，仅保留合理的保密条款。',
        },
        {
          re: /自动续约|自动续期|默认续费|到期未书面通知.*续签|单方不可撤销/,
          tag: '静默自动续约与单方锁定条款',
          severity: 'medium',
          explanation: '合同到期若未提前 30 天书面发函即自动按高价续签一年，容易造成被动违约或被迫继续付费。',
          advice: '将“自动续约”修改为“到期后经双方书面确认方可续签”，并删除单方不可撤销限制。',
        },
        {
          re: /授权共享.*第三方|无偿永久使用.*肖像|通讯录权限|紧急联系人连带/,
          tag: '个人信息与通讯录越权采集',
          severity: 'medium',
          explanation: '索取通讯录权限或要求紧急联系人承担连带责任，常是违规网贷或不正规催收的前置手段。',
          advice: '拒绝授权无关通讯录/相册权限，禁止将亲友列为担保人或连带还款人。',
        },
      ];

      var detected = [];
      for (var i = 0; i < rules.length; i++) {
        var m = cleaned.match(rules[i].re);
        if (m) {
          var idx = Math.max(0, cleaned.indexOf(m[0]));
          var start = Math.max(0, idx - 14);
          var end = Math.min(cleaned.length, idx + m[0].length + 22);
          detected.push({
            tag: rules[i].tag,
            severity: rules[i].severity,
            snippet: (start > 0 ? '...' : '') + cleaned.slice(start, end) + (end < cleaned.length ? '...' : ''),
            explanation: rules[i].explanation,
            advice: rules[i].advice,
          });
        }
      }

      var highCount = detected.filter(function (d) { return d.severity === 'high'; }).length;
      var riskLevel = highCount > 0 ? 'high' : (detected.length > 0 ? 'medium' : 'low');
      var riskLabel = riskLevel === 'high' ? '高危红线 · 暂勿签字/付款' : (riskLevel === 'medium' ? '中度隐患 · 需修改后签约' : '暂未命中已知高危套路词');
      var score = Math.max(10, 100 - highCount * 35 - (detected.length - highCount) * 18);

      var checklistByType = {
        parttime: [
          '核查企业工商信息及招聘人身份，拒绝先交押金、服装费、体检费或扣押身份证/学生证。',
          '明确日薪/时薪标准、发薪日期与试岗期计薪规则，写入书面协议或保留确认截图。',
          '遇无薪试岗、拖欠兼职工资或强制垫资，及时拨打 12333（人社维权）或 12315 投诉。',
        ],
        training: [
          '坚持“不扫码签任何第三方先学后付/分期贷款 App”，核对收款方与授课机构是否一致。',
          '重点修改“退课扣 30% 违约金”条款，要求写明按实际已上课时比例退费。',
          '保留招生承诺聊天记录与电子协议全文；遇强制分期或暴力催收立即拨打 12378 / 12315 维权。',
        ],
        rent: [
          '核对房产证、房东身份证（二房东须出示原房东书面转租同意书），拒绝私下转给个人无凭证。',
          '合同写明“民水民电”单价、物业取暖谁付及退租后几个工作日内退还押金。',
          '入住当天全程录像拍照留存水电煤表底数与家具原有瑕疵，避免退租被借口扣押金。',
        ],
        loan: [
          '使用「模块 5 真实利率 IRR」输入实际到手金额与每期还款额，核对是否超过 12.40% 司法保护红线。',
          '仔细核查放款前是否预扣手续费/服务费，以及提前还款是否减免未发生利息。',
          '关闭不必要免密与自动代扣授权，并确认机构是否具备持牌金融资质及是否报送征信。',
        ],
        auto: [
          '核实对方营业执照及合同落款公章一致性（拒绝个人微信收款签公司合同）。',
          '凡涉及分期付款、自动代扣或预交费用，先用「模块 5 真实利率 IRR」测算隐含资金成本。',
          '保留完整合同原件/电子文本、转账截图与聊天记录；遇侵害立即拨打 12378 / 12315 维权。',
        ],
      };

      return {
        riskLevel: riskLevel,
        riskLabel: riskLabel,
        score: score,
        contractType: contractType,
        detectedClauses: detected,
        summary: detected.length
          ? '共扫描出 ' + detected.length + ' 处潜在风险条款（其中高危红线 ' + highCount + ' 处），请务必核改后再确认签字或授权扣款。'
          : '本地规则暂未匹配到高危违约或扣费套路词，但仍需逐条核对甲乙双方权责、退费路径与公章真伪。',
        actionChecklist: checklistByType[contractType] || checklistByType.auto,
        redactedPreview: cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''),
        redactedTypes: pii.types,
      };
    }

    if (cfg.mode === 'direct') {
      var sysPrompt = COMPLIANCE_SYSTEM +
        '\n请结合大学生场景快速审查合同条款（场景：' + contractType + '，已完成端侧脱敏），重点排查培训贷、押金、高额违约金、自动代扣与退租克扣。' +
        '要求精简快速输出：最多列 3 条核心风险条款，snippet 限 20 字内，explanation 与 advice 各限 40 字内；高危安全分 15-45、中危 46-75、低风险 76-95；actionChecklist 限 2-3 条。' +
        '\n仅返回单个合法 JSON：{"riskLevel":"high|medium|low","riskLabel":"","score":0到100整数,"detectedClauses":[{"tag":"","severity":"high|medium","snippet":"原文片段","explanation":"","advice":"建议改法"}],"summary":"","actionChecklist":["核查1","核查2"]}';
      return callDirectLLM([{ role: 'system', content: sysPrompt }, { role: 'user', content: cleaned }], cfg, { jsonMode: true })
        .then(function (txt) {
          var parsed = parseJsonSafely(txt);
          return {
            ok: true, source: 'direct', fallbackUsed: false, redactedCount: pii.count, latencyMs: Date.now() - t0, model: cfg.llmModel,
            data: Object.assign({ contractType: contractType, redactedPreview: cleaned.slice(0, 120), redactedTypes: pii.types }, parsed),
          };
        })
        .catch(function (err) {
          if (!cfg.fallbackToMock) return { ok: false, source: 'direct', fallbackUsed: false, redactedCount: pii.count, error: err.message };
          return { ok: true, source: 'mock', fallbackUsed: true, fallbackReason: err.message, redactedCount: pii.count, latencyMs: Date.now() - t0, data: mockScan() };
        });
    }

    return dispatchAI(ENDPOINTS.scanContract, { text: cleaned, contractType: contractType }, mockScan, pii.count);
  }

  // ==================== 预留接口 3：自然语言一句话记账 ====================
  function parseNaturalLedger(params) {
    var sentence = (params && params.sentence) || '';
    var date = params && params.date;
    var pii = PIIGuard.redactPII(sentence);

    return dispatchAI(
      ENDPOINTS.parseLedger,
      { sentence: pii.cleaned, date: date },
      function () {
        var items = Engines.parseNaturalLanguageTransactions(pii.cleaned, date);
        return { items: items };
      },
      pii.count
    );
  }

  // ==================== 预留接口 4：消费结构诊断与优化建议书 ====================
  function diagnoseConsumption(params) {
    var metrics = (params && params.metrics) || Engines.evaluateBudgetWatcher(params || {});
    return dispatchAI(
      ENDPOINTS.diagnoseBudget,
      {
        budget: params && params.budget ? {
          monthlyLimit: Number(params.budget.monthlyLimit) || 1500,
          currentMonth: String(params.budget.currentMonth || '').slice(0, 10),
        } : undefined,
        metrics: {
          spent: Number(metrics.spent) || 0,
          limit: Number(metrics.limit) || 1500,
          pct: Number(metrics.pct) || 0,
          engel: Number(metrics.engel) || 0,
          rigidPct: Number(metrics.rigidPct) || 0,
          latteMonth: Number(metrics.latteMonth) || 0,
          latteYear: Number(metrics.latteYear) || 0,
          categoryTotals: metrics.categoryTotals || {},
        },
      },
      function () {
        var tips = [];
        if (metrics.level === 'red') {
          tips.push('本月已超支 ¥' + Math.abs(metrics.remain).toFixed(0) + '，建议下月为弹性支出设立“物理隔离心理账户”（例如单独划出 25% 额度）。');
        } else if (metrics.level === 'orange') {
          tips.push('预算已达 ' + metrics.pct.toFixed(1) + '% 橙色警戒线，剩余 ' + metrics.remainDays + ' 天需严格守住日均 ¥' + metrics.dailySafe.toFixed(1) + ' 安全线。');
        } else {
          tips.push('本月预算执行节奏良好（已使用 ' + metrics.pct.toFixed(1) + '%），可将月底结余自动转入「52周存钱挑战」。');
        }

        if (metrics.latteMonth > 0) {
          tips.push('高频“拿铁因子”本月消费 ¥' + metrics.latteMonth.toFixed(0) + '（年化 ¥' + metrics.latteYear.toLocaleString() + '），下月若减半频次，每年可多留出 ¥' + (metrics.latteMonth * 6).toLocaleString() + '。');
        }
        if (metrics.engel > 55) {
          tips.push('个人恩格尔系数为 ' + metrics.engel.toFixed(1) + '%，饮食开支占比较高，可对比食堂基础餐与高频外卖差价。');
        } else {
          tips.push('刚性支出占 ' + metrics.rigidPct.toFixed(0) + '%、弹性支出占 ' + metrics.elasticPct.toFixed(0) + '%，下月优先压缩非刚性弹性消费即可提升结余率。');
        }

        return {
          title: '《下月预算优化建议书》',
          summary: tips.join(' '),
          tips: tips,
        };
      },
      0
    );
  }

  // ==================== 预留接口 5：多周期存钱鼓励点评 ====================
  function encourageSavings(params) {
    var summary = (params && params.summary) || Engines.evaluateSavingsChallenge(params && params.savingChallenge);
    var uLabel = summary.unitLabel || '周';
    var needPer = (summary.perPeriodNeeded !== undefined ? summary.perPeriodNeeded : summary.weeklyNeeded) || 0;
    var safeGoalName = PIIGuard.redactPII(String(summary.goalName || '心愿储蓄基金').slice(0, 60)).cleaned;
    return dispatchAI(
      ENDPOINTS.savingsPraise,
      {
        goalName: safeGoalName,
        unitLabel: uLabel,
        periods: Number(summary.periods) || 52,
        pct: Number(summary.pct) || 0,
        checkedCount: Number(summary.checkedCount) || 0,
        longestStreak: Number(summary.longestStreak) || 0,
      },
      function () {
        var msg = '';
        if (summary.pct >= 100) {
          msg = '[满贯达成] 「' + summary.goalName + '」已 100% 完成，累计攒下 ¥' + summary.currentTotal.toLocaleString() + '！你的跨期自律能力已远超同龄人。';
        } else if (summary.pct >= 75) {
          msg = '[冲刺阶段] 已达成 ' + summary.pct.toFixed(1) + '%！距离目标仅差 ¥' + summary.remainAmount.toLocaleString() + '，目标梯度效应正在为你加速！';
        } else if (summary.pct >= 50) {
          msg = '[半程突破] 已达成 ' + summary.pct.toFixed(1) + '%！连续最高打卡 ' + summary.longestStreak + ' ' + uLabel + '，继续保持先存后花的习惯！';
        } else if (summary.pct >= 25) {
          msg = '[起步勋章] 已达成 ' + summary.pct.toFixed(1) + '%！建议每' + uLabel + '固定打卡，后续每' + uLabel + '均需约 ¥' + needPer.toFixed(0) + '。';
        } else {
          msg = '[储蓄启航] 「' + summary.goalName + '」已攒下 ¥' + summary.currentTotal.toLocaleString() + '，每一次微小打卡都在构建你的安全边际。';
        }
        return { message: msg };
      },
      0
    );
  }

  // ==================== 预留接口 6：资产负债 AI 差异化把脉 ====================
  function diagnoseBalanceSheet(params) {
    var bs = params && params.balanceSheet;
    var monthlyBudget = params && params.monthlyBudget;
    var summary = (params && params.summary) || Engines.evaluateBalanceSheet(bs, monthlyBudget);

    return dispatchAI(
      ENDPOINTS.diagnoseBalance,
      { summary: summary },
      function () {
        if (summary.liquidityAlert) {
          return {
            status: 'danger',
            headline: '隐性负债流动性预警（短期流动性比率 ' + summary.liquidityRatio.toFixed(2) + ' < 1）',
            analysis: '您的花呗/白条等短期消费负债（¥' + summary.shortTermDebt.toLocaleString() + '）已高于现有流动资产（¥' + summary.liquidAssets.toLocaleString() + '），存在 ¥' + summary.gap.toLocaleString() + ' 短期偿债缺口。',
            distinction: '国家助学贷款（¥' + summary.longTermStudentLoan.toLocaleString() + '）属于在校贴息的良性人力资本投资，无需恐慌；真正需警惕的是短期消费透支滚动逾期风险。',
            actionPlan: summary.repaymentPlan
              ? '建议联动「模块 2 预算系统」执行 ' + summary.repaymentPlan.monthsToClear + ' 个月清偿方案：每月压缩弹性消费 ¥' + summary.repaymentPlan.suggestedBudgetCut + '（月度预算调至 ¥' + summary.repaymentPlan.adjustedMonthlyLimit + '），优先还清短期消费负债。'
              : '',
          };
        }
        return {
          status: 'healthy',
          headline: '短期偿债流动性健康（比率 ' + (summary.liquidityRatio === Infinity ? '无短期消费负债' : summary.liquidityRatio.toFixed(2)) + '）',
          analysis: '现有流动资产（¥' + summary.liquidAssets.toLocaleString() + '）可充分覆盖短期消费负债（¥' + summary.shortTermDebt.toLocaleString() + '），日常现金流缓冲垫充足。',
          distinction: summary.longTermStudentLoan > 0
            ? '账面负净资产主要由 ¥' + summary.longTermStudentLoan.toLocaleString() + ' 国家贴息助学贷款构成，属于良性教育负债，毕业后按宽限期正常履约即可。'
            : '无高息透支压力，资产结构稳健，可将结余持续投入「52周存钱挑战」或应急备用金。',
          actionPlan: '',
        };
      },
      0
    );
  }

  function checkHealth() {
    var cfg = loadConfig();
    if (cfg.mode === 'mock') {
      return Promise.resolve({ ok: true, mode: 'mock', body: { status: 'ready', entries: KB.ENTRIES.length } });
    }
    if (typeof fetch !== 'function') {
      return Promise.resolve({ ok: false, error: '当前环境不支持 fetch' });
    }
    if (cfg.mode === 'direct') {
      return callDirectLLM(
        [{ role: 'system', content: '仅回复OK' }, { role: 'user', content: 'ping' }],
        Object.assign({}, cfg, { stream: false, timeoutMs: 12000 }),
        { maxTokens: 32, acceptReasoning: true, skipRateLimit: true }
      )
        .then(function (reply) { return { ok: true, mode: 'direct', model: cfg.llmModel, reply: reply }; })
        .catch(function (err) { return { ok: false, mode: 'direct', error: err.message || '直连大模型接口失败' }; });
    }
    var headers = {};
    var token = normalizeBearerSecret(cfg.apiToken);
    if (token) headers['Authorization'] = 'Bearer ' + token;
    var base = normalizeBaseUrl(cfg.baseUrl, DEFAULT_CONFIG.baseUrl);
    var localFallbackBase = 'http://127.0.0.1:3000';

    function probeRemoteHealth(targetBase) {
      return fetch(targetBase + ENDPOINTS.health, { method: 'GET', headers: headers })
        .then(function (r) {
          if (!r.ok) {
            if (r.status === 404) throw new Error('PROXY_404');
            throw new Error(explainHttpStatus(r.status, ''));
          }
          return r.json();
        });
    }

    return probeRemoteHealth(base)
      .then(function (body) { return { ok: true, mode: 'remote', body: body }; })
      .catch(function (err) {
        if (isLocalBrowserContext() && base !== localFallbackBase && base !== 'http://localhost:3000') {
          return probeRemoteHealth(localFallbackBase)
            .then(function (body) {
              saveConfig({ mode: 'remote', baseUrl: localFallbackBase });
              return { ok: true, mode: 'remote', body: body };
            })
            .catch(function () {
              return { ok: false, mode: 'remote', error: '智谱服务暂未启动：请在项目目录运行 node server.example.js（或直接切回本地数据库）' };
            });
        }
        var errMsg = (err && err.message === 'PROXY_404')
          ? '智谱服务暂未启动：请在项目目录运行 node server.example.js（或直接切回本地数据库）'
          : explainFetchError(err, base, false);
        return { ok: false, mode: 'remote', error: errMsg };
      });
  }

  return {
    CONFIG_KEY: CONFIG_KEY,
    SESSION_SECRET_KEY: SESSION_SECRET_KEY,
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    ENDPOINTS: ENDPOINTS,
    LLM_PRESETS: LLM_PRESETS,
    AI_IDENTITY: AI_IDENTITY,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    clearSecrets: clearSecrets,
    checkHealth: checkHealth,
    getRateLimitStatus: getRateLimitStatus,
    resetRateLimit: resetRateLimit,
    askFinanceQA: askFinanceQA,
    translateFinancialDoc: translateFinancialDoc,
    scanContractRisk: scanContractRisk,
    parseNaturalLedger: parseNaturalLedger,
    diagnoseConsumption: diagnoseConsumption,
    encourageSavings: encourageSavings,
    diagnoseBalanceSheet: diagnoseBalanceSheet,
  };
});
