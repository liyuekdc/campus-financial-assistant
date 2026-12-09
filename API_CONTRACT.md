# 「校园财智通」使用说明与 AI 接口契约（v1.2.0）

## 一、快速使用（零后端 / 免 API Key）

当前交付版本为**模块化纯 Web 响应式应用**，已完整实现五大核心模块、确定性金融计算引擎、端侧隐私脱敏、合规护栏及本地 `localStorage` 持久化：

1. 直接用浏览器打开 [index.html](index.html) 查看首页，点击任意功能卡片或「进入工作台」即可无缝切换功能模块（支持 `#knowledge`、`#budget`、`#savings`、`#balance`、`#calculator`）。
2. 顶部「数据」菜单提供 **「导出 JSON 备份」**、**「导入恢复」** 与 **「加载校园示例」**，可将 `localStorage` 中的 `campus_fintech_store_v1` 账本数据保存为 JSON 文件；流水明细页同时支持导出带公式注入防护的 CSV 与 Excel（`.xls`）。

---

## 二、项目目录结构

| 文件路径 | 职责说明 |
| :--- | :--- |
| `index.html` | 首页与五大功能工作台主入口（内联设计系统样式与兼容层，已分离外部脚本，满足严格 CSP） |
| `css/compat.input.css` / `css/compat.css` | Tailwind CSS v3 兼容工具类源文件与压缩产物（由 `scripts/build-compat.js` 自动注入 `index.html`） |
| `scripts/build-compat.js` | 扫描 `index.html` 与 `js/*.js` 编译精简兼容 CSS 并注入 `index.html`（`npm run build:css`） |
| `js/head-init.js` | 首屏初始化与字体异步激活脚本（零内联 JS） |
| `js/pii-guard.js` | 端侧 8 类正则 PII 脱敏、HTML 转义与 3 层严禁非法荐股护栏（前后端共用） |
| `data/knowledge-base.js` | 结构化本地金融百科与校园贷政策知识库（24 条权威词条 + 同义词召回） |
| `js/engines.js` | 确定性计算引擎（牛顿法 IRR、等额本息/本金、实习退税、免息对比、税制差异、复利通胀、Budget Watcher、多周期存钱、资产负债、AA 分摊、汇率与损耗） |
| `js/api-service.js` | AI 接口适配层（支持 `mock` 本地引擎、`remote` 安全代理、`direct` 自定义接口与失败自动降级） |
| `js/app.js` | 前端视图路由、防抖异步调度、安全导入导出与交互控制 |
| `server.example.js` | **零外部依赖**的 Node.js 原生静态托管 + 安全大模型代理（`TRUST_PROXY`、CORS 白名单、Token 鉴权、IP 限流、CSP 安全响应头） |
| `worker.example.js` | Cloudflare Workers 边缘代理模板（内置完整脱敏/荐股护栏、权威 KB 防注入索引与 SHA-256 常量时间 Token 校验） |
| `tests/audit.test.js` | 基于 Node 内置 `node:test` 的计算引擎、安全护栏与代理集成测试 |
| `scripts/pack.js` | 白名单安全打包脚本（严格排除 `.env`、`node_modules/` 与临时文件） |

---

## 三、AI 后端接口契约（`js/api-service.js`）

前端通过 `window.CampusAPI` 统一调度 AI 能力，配置保存在 `localStorage` 的 `campus_fintech_api_config_v1`（启用“仅存当前会话”时，密钥保存在 `sessionStorage` 的 `campus_fintech_api_secrets_v1`）：

- 默认配置：`mode: 'mock'`，`baseUrl: location.origin`（`file://` 下为 `http://127.0.0.1:3000`），`fallbackToMock: true`
- 所有 `POST /api/ai/*` 请求均要求 `Content-Type: application/json`。

| 方法名 | 端点 | 请求体关键字段 | 响应体核心结构 |
| :--- | :--- | :--- | :--- |
| `checkHealth()` | `GET /api/health` | — | `{ ok, service, model, allowedModels, modelLocked, keyConfigured, tokenRequired }` |
| `askFinanceQA()` | `POST /api/ai/qa` | `{ query, history, ragContext }` | `{ blocked, answer, followUps, title?, reason? }` |
| `translateFinancialDoc()` | `POST /api/ai/translate` | `{ text }`（已前置端侧脱敏） | `{ riskBadge, riskLabel, headline, logic, liquidity, hiddenFees, drawdown, redactedPreview, redactedTypes }` |
| `scanContractRisk()` | `POST /api/ai/scan-contract` | `{ text, contractType }`（已前置端侧脱敏） | `{ riskLevel, riskLabel, score, detectedClauses, summary, actionChecklist, contractType }` |
| `parseNaturalLedger()` | `POST /api/ai/parse-ledger` | `{ sentence, date }` | `{ items: [{ id, date, amount, category, type, isLatteFactor, note }] }` |
| `diagnoseConsumption()` | `POST /api/ai/diagnose-budget` | `{ budget, metrics }` | `{ title, summary, tips }` |
| `encourageSavings()` | `POST /api/ai/savings-praise` | `{ goalName, unitLabel, periods, pct, checkedCount, longestStreak }` | `{ message }` |
| `diagnoseBalanceSheet()` | `POST /api/ai/diagnose-balance` | `{ summary }` | `{ status, headline, analysis, distinction, actionPlan }` |

---

## 四、本地启动、测试与部署指引

1. **配置环境变量**（无需 `npm install` 即可直接运行服务）：
   复制 `.env.example` 为 `.env`，填入 `LLM_API_KEY`（如智谱 `glm-4-flash` Key）：
   ```env
   PORT=3000
   HOST=127.0.0.1
   LLM_BASE_URL=https://open.bigmodel.cn/api/paas/v4
   LLM_MODEL=glm-4-flash
   ALLOWED_MODELS=glm-4-flash
   LLM_API_KEY=你的智谱APIKey
   ```
2. **启动本地安全代理与静态站点**：
   ```bash
   npm start
   ```
   浏览器访问 `http://127.0.0.1:3000` 即可自动连接代理（若设置了 `API_TOKEN`，可在右上角「AI 模式 → 智谱 → 高级选项」填入访问口令）。
3. **运行自动化测试、CSS 构建与纯净打包**：
   ```bash
   npm test
   npm run build:css
   npm run pack
   ```
4. **公网反向代理与 Cloudflare Workers 部署注意**：
   - 若部署在 Nginx / Caddy 后方，在 `.env` 设置 `TRUST_PROXY=true` 与精确的 `CORS_ORIGINS=https://your-domain.com`。
   - 若使用 Cloudflare Workers（`worker.example.js`），通过 `wrangler secret put LLM_API_KEY` 写入密钥，并在 `[vars]` 设置 `ALLOWED_ORIGINS` 白名单。
