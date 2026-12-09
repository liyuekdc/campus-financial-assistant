/* ==================== 主应用视图路由与全模块交互控制 ==================== */
(function () {
  'use strict';

  var STORE_KEY = 'campus_fintech_store_v1';
  var PIIGuard = window.CampusPIIGuard;
  var KB = window.CAMPUS_KB;
  var Engines = window.CampusEngines;
  var API = window.CampusAPI;

  var VIEW_META = {
    knowledge: ['金融助手和风险控制官', '本地隐私打码 · 金融科普解答 · 风险红线管控'],
    budget: ['收支记账与预算报警', '快捷 / 一句话 / 补记 · 花到 70%/90%/100% 自动提醒'],
    savings: ['多目标存钱挑战', '按天 / 周 / 月自由周期 · 打卡墙 · 里程碑勋章'],
    balance: ['个人资产负债体检', '5 步问答盘点 · 净资产测算 · 现金安全预警'],
    calculator: ['生活金融计算器', '借贷利率 · AA 分摊 · 跨境换汇 · 复利通胀'],
  };

  var DEFAULT_LPR = Engines.DEFAULT_LPR || 3.1;
  var calcLprInitEl = document.getElementById('calcLpr');
  if (calcLprInitEl) calcLprInitEl.value = DEFAULT_LPR;

  function formatLocalYMD(d) {
    var dt = d instanceof Date ? d : new Date();
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }

  function formatLocalYM(d) {
    var dt = d instanceof Date ? d : new Date();
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
  }

  function triggerResultPulse(el) {
    if (!el || !el.classList) return;
    el.classList.remove('result-pulse');
    void el.offsetWidth;
    el.classList.add('result-pulse');
  }

  // ---------- 首页轻量 IRR 试算（保持块级结构，避免进度条塌陷） ----------
  function updateHomeIRR(shouldPulse) {
    var res = Engines.analyzeLoanIRR({
      nominal: document.getElementById('irrPrincipal').value,
      received: document.getElementById('irrPrincipal').value,
      periods: document.getElementById('irrPeriods').value,
      payment: document.getElementById('irrPayment').value,
      lpr: DEFAULT_LPR,
    });

    var annualOut = document.getElementById('irrAnnualOut');
    var resultCard = document.getElementById('irrResultCard');
    var verdict = document.getElementById('irrVerdict');
    var refLine = document.getElementById('irrHomeRefLine');
    var gaugeBar = document.getElementById('irrHomeGaugeBar');
    if (refLine) refLine.innerHTML = '司法保护利率红线参考 <span class="font-mono tabular-nums">' + res.redline.toFixed(2) + '%</span>';

    annualOut.textContent = res.aprIrr.toFixed(2) + '%';
    document.getElementById('irrEffectiveOut').textContent = res.effIrr.toFixed(2) + '%';

    var barPct = (res.status === 'over' || res.status === 'ok')
      ? Math.min(100, Math.max(8, Math.round((res.aprIrr / Math.max(res.redline * 2.5, 1)) * 100)))
      : 0;

    if (res.status === 'over') {
      annualOut.className = 'mt-1 font-mono text-3xl font-semibold text-brick tabular-nums transition-colors sm:text-4xl';
      resultCard.className = 'mt-5 rounded-2xl border border-brick-line bg-surface p-5 sm:p-6 transition-colors';
      if (gaugeBar) {
        gaugeBar.style.width = barPct + '%';
        gaugeBar.className = 'h-full rounded-full bg-brick transition-all duration-300';
      }
      verdict.className = 'text-xs font-medium text-brick';
      verdict.textContent = '真实年化利率为 ' + res.aprIrr.toFixed(2) + '%，已高于 ' + res.redline.toFixed(2) + '% 的司法保护参考红线。';
    } else if (res.status === 'ok') {
      annualOut.className = 'mt-1 font-mono text-3xl font-semibold text-forest tabular-nums transition-colors sm:text-4xl';
      resultCard.className = 'mt-5 rounded-2xl border border-forest-line bg-surface p-5 sm:p-6 transition-colors';
      if (gaugeBar) {
        gaugeBar.style.width = barPct + '%';
        gaugeBar.className = 'h-full rounded-full bg-forest transition-all duration-300';
      }
      verdict.className = 'text-xs font-medium text-forest';
      verdict.textContent = '真实年化利率为 ' + res.aprIrr.toFixed(2) + '%，处于 ' + res.redline.toFixed(2) + '% 以内相对合理区间。';
    } else {
      annualOut.className = 'mt-1 font-mono text-3xl font-semibold text-ink-subtle tabular-nums transition-colors sm:text-4xl';
      resultCard.className = 'mt-5 rounded-2xl border border-line bg-surface p-5 sm:p-6 transition-colors';
      if (gaugeBar) {
        gaugeBar.style.width = '0%';
        gaugeBar.className = 'h-full rounded-full bg-line-strong transition-all duration-300';
      }
      verdict.className = 'text-xs font-medium text-ink-muted';
      verdict.textContent = '请输入总还款额大于本金的分期方案。';
    }
    if (shouldPulse !== false) triggerResultPulse(resultCard);
  }
  ['irrPrincipal', 'irrPeriods', 'irrPayment'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', function () { updateHomeIRR(true); });
  });

  // ---------- 本地账本持久化 ----------
  function getDefaultQuickPresets() {
    return [
      { id: 'qp_food', label: '食堂正餐', category: '餐饮', type: 'rigid', isLatteFactor: false, defaultAmount: 15 },
      { id: 'qp_drink', label: '奶茶咖啡', category: '饮品零食', type: 'elastic', isLatteFactor: true, defaultAmount: 18 },
      { id: 'qp_study', label: '学习资料', category: '学习', type: 'rigid', isLatteFactor: false, defaultAmount: 30 },
      { id: 'qp_trans', label: '校内交通', category: '交通', type: 'rigid', isLatteFactor: false, defaultAmount: 5 },
      { id: 'qp_shop', label: '日用购物', category: '购物', type: 'elastic', isLatteFactor: false, defaultAmount: 50 },
      { id: 'qp_fun', label: '休闲娱乐', category: '娱乐', type: 'elastic', isLatteFactor: false, defaultAmount: 40 },
    ];
  }

  function getDefaultSavingGoal(idx) {
    return {
      id: 'goal_' + (idx || 1),
      goalName: '心愿储蓄基金',
      unitType: 'week',
      periods: 52,
      mode: 'campus_light_5',
      customStart: 50,
      customStep: 5,
      checkedPeriods: [],
    };
  }

  function splitBalanceDetails(bs) {
    var liq = Math.max(0, Number(bs.liquidAssets) || 0);
    var real = Math.max(0, Number(bs.realizableAssets) || 0);
    var sh = Math.max(0, Number(bs.shortTermDebt) || 0);
    var wc = Math.round(liq * 0.4), ali = Math.round(liq * 0.4);
    var dev = Math.round(real * 0.8);
    var hb = Math.round(sh * 0.6);
    return {
      wechat: wc, alipay: ali, bank: Math.max(0, liq - wc - ali),
      device: dev, books: Math.max(0, real - dev),
      huabei: hb, baitiao: Math.max(0, sh - hb),
    };
  }

  function getDefaultStore() {
    return {
      version: '1.2.0',
      budget: {
        monthlyLimit: 1500,
        currentMonth: formatLocalYM(),
        alertThresholds: [0.7, 0.9, 1.0],
        quickPresets: getDefaultQuickPresets(),
        subscriptions: [],
      },
      transactions: [],
      incomes: [],
      savingGoals: [getDefaultSavingGoal(1)],
      activeSavingGoalId: 'goal_1',
      balanceSheet: {
        updatedAt: formatLocalYMD(),
        liquidAssets: 0, realizableAssets: 0, shortTermDebt: 0, longTermStudentLoan: 0,
        details: { wechat: 0, alipay: 0, bank: 0, device: 0, books: 0, huabei: 0, baitiao: 0 },
      },
    };
  }

  function safeNum(val, fallback, minVal) {
    var n = Number(val);
    if (!isFinite(n)) return fallback;
    return minVal !== undefined ? Math.max(minVal, n) : n;
  }

  function normalizeStore(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !parsed.budget || typeof parsed.budget !== 'object') {
      return getDefaultStore();
    }
    var out = getDefaultStore();
    var rawBudget = parsed.budget;
    out.budget.monthlyLimit = safeNum(rawBudget.monthlyLimit, 1500, 100);
    if (rawBudget.currentMonth && (rawBudget.currentMonth === 'all' || /^\d{4}-\d{2}$/.test(String(rawBudget.currentMonth)))) {
      out.budget.currentMonth = String(rawBudget.currentMonth);
    }
    if (Array.isArray(rawBudget.quickPresets) && rawBudget.quickPresets.length) {
      var cleanPresets = rawBudget.quickPresets.filter(function (p) { return p && typeof p === 'object'; }).map(function (p, i) {
        return {
          id: String(p.id || ('qp_' + i)).slice(0, 48),
          label: String(p.label || '日常消费').slice(0, 40),
          category: String(p.category || '购物').slice(0, 24),
          type: p.type === 'rigid' ? 'rigid' : 'elastic',
          isLatteFactor: Boolean(p.isLatteFactor),
          defaultAmount: safeNum(p.defaultAmount, 0, 0),
        };
      });
      if (cleanPresets.length) out.budget.quickPresets = cleanPresets;
    }
    if (Array.isArray(rawBudget.subscriptions)) {
      out.budget.subscriptions = rawBudget.subscriptions.filter(function (s) { return s && typeof s === 'object'; }).map(function (s, i) {
        return {
          id: String(s.id || ('sub_' + i)).slice(0, 48),
          name: String(s.name || '订阅服务').slice(0, 80),
          amount: safeNum(s.amount, 0, 0),
          billingDay: Math.min(31, Math.max(1, Math.floor(safeNum(s.billingDay, 1, 1)))),
          category: String(s.category || '娱乐').slice(0, 24),
          active: s.active !== false,
        };
      });
    }
    if (Array.isArray(parsed.transactions)) {
      out.transactions = parsed.transactions.filter(function (tx) { return tx && typeof tx === 'object'; }).map(function (tx, i) {
        return {
          id: String(tx.id || ('tx_' + i)).slice(0, 64),
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(tx.date || '')) ? String(tx.date) : formatLocalYMD(),
          amount: safeNum(tx.amount, 0, 0),
          category: String(tx.category || '购物').slice(0, 24),
          type: tx.type === 'rigid' ? 'rigid' : 'elastic',
          isLatteFactor: Boolean(tx.isLatteFactor),
          note: String(tx.note || tx.category || '日常消费').slice(0, 120),
        };
      });
    }
    if (Array.isArray(parsed.incomes)) {
      out.incomes = parsed.incomes.filter(function (inc) { return inc && typeof inc === 'object'; }).map(function (inc, i) {
        return {
          id: String(inc.id || ('inc_' + i)).slice(0, 64),
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(inc.date || '')) ? String(inc.date) : formatLocalYMD(),
          source: String(inc.source || '生活费').slice(0, 32),
          amount: safeNum(inc.amount, 0, 0),
          note: String(inc.note || inc.source || '收入').slice(0, 120),
        };
      });
    }
    if (Array.isArray(parsed.savingGoals) && parsed.savingGoals.length) {
      out.savingGoals = parsed.savingGoals.filter(function (g) { return g && typeof g === 'object'; }).map(function (g, i) {
        var unitType = (g.unitType === 'day' || g.unitType === 'month') ? g.unitType : 'week';
        var periods = Math.min(365, Math.max(1, Math.floor(safeNum(g.periods, unitType === 'day' ? 30 : unitType === 'month' ? 12 : 52, 1))));
        var checked = Array.isArray(g.checkedPeriods)
          ? g.checkedPeriods.map(function (p) { return Math.floor(Number(p)); }).filter(function (p) { return isFinite(p) && p >= 1 && p <= periods; })
          : [];
        return {
          id: String(g.id || ('goal_' + (i + 1))).slice(0, 48),
          goalName: String(g.goalName || '心愿储蓄基金').slice(0, 60),
          unitType: unitType,
          periods: periods,
          mode: String(g.mode || 'campus_light_5').slice(0, 32),
          customStart: safeNum(g.customStart, 50, 1),
          customStep: safeNum(g.customStep, 5),
          checkedPeriods: checked,
        };
      });
    } else if (parsed.savingChallenge && typeof parsed.savingChallenge === 'object') {
      var legacy = parsed.savingChallenge;
      var legUnit = (legacy.unitType === 'day' || legacy.unitType === 'month') ? legacy.unitType : 'week';
      var legPer = Math.min(365, Math.max(1, Math.floor(safeNum(legacy.periods, 52, 1))));
      out.savingGoals = [{
        id: 'goal_1',
        goalName: String(legacy.goalName || '心愿储蓄基金').slice(0, 60),
        unitType: legUnit,
        periods: legPer,
        mode: String(legacy.mode || 'campus_light_5').slice(0, 32),
        customStart: safeNum(legacy.customUnit, 50, 1),
        customStep: 5,
        checkedPeriods: Array.isArray(legacy.checkedWeeks) ? legacy.checkedWeeks.map(function (p) { return Math.floor(Number(p)); }).filter(function (p) { return isFinite(p) && p >= 1 && p <= legPer; }) : [],
      }];
    }
    var reqGoalId = String(parsed.activeSavingGoalId || '');
    out.activeSavingGoalId = out.savingGoals.some(function (g) { return g.id === reqGoalId; })
      ? reqGoalId
      : out.savingGoals[0].id;

    if (parsed.balanceSheet && typeof parsed.balanceSheet === 'object') {
      var bs = parsed.balanceSheet;
      out.balanceSheet = {
        updatedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(bs.updatedAt || '')) ? String(bs.updatedAt) : formatLocalYMD(),
        liquidAssets: safeNum(bs.liquidAssets, 0, 0),
        realizableAssets: safeNum(bs.realizableAssets, 0, 0),
        shortTermDebt: safeNum(bs.shortTermDebt, 0, 0),
        longTermStudentLoan: safeNum(bs.longTermStudentLoan, 0, 0),
        details: null,
      };
      if (bs.details && typeof bs.details === 'object') {
        out.balanceSheet.details = {
          wechat: safeNum(bs.details.wechat, 0, 0),
          alipay: safeNum(bs.details.alipay, 0, 0),
          bank: safeNum(bs.details.bank, 0, 0),
          device: safeNum(bs.details.device, 0, 0),
          books: safeNum(bs.details.books, 0, 0),
          huabei: safeNum(bs.details.huabei, 0, 0),
          baitiao: safeNum(bs.details.baitiao, 0, 0),
        };
      } else {
        out.balanceSheet.details = splitBalanceDetails(out.balanceSheet);
      }
    }
    return out;
  }

  function loadStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return getDefaultStore();
      return normalizeStore(JSON.parse(raw));
    } catch (e) { return getDefaultStore(); }
  }

  var store = loadStore();
  var lastStorageWarnAt = 0;
  function saveStore() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch (err) {
      var now = Date.now();
      if (now - lastStorageWarnAt > 5000) {
        lastStorageWarnAt = now;
        showToast('本地存储受限或空间已满，当前更改仅暂存内存，请及时导出 JSON 备份');
      }
    }
  }

  function showToast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(function () { el.classList.add('hidden'); }, 2800);
  }

  // ---------- 危险操作二次确认 ----------
  function confirmArm(btn, armedText) {
    if (btn.dataset.armed === '1') {
      clearTimeout(btn._armTimer);
      btn.dataset.armed = '';
      btn.classList.remove('is-armed');
      if (btn._origHtml !== undefined) btn.innerHTML = btn._origHtml;
      return true;
    }
    btn._origHtml = btn.innerHTML;
    btn.dataset.armed = '1';
    btn.classList.add('is-armed');
    btn.textContent = armedText || '再次点击确认';
    btn._armTimer = setTimeout(function () {
      btn.dataset.armed = '';
      btn.classList.remove('is-armed');
      btn.innerHTML = btn._origHtml;
    }, 3000);
    return false;
  }

  // ---------- 通用复制到剪贴板 ----------
  function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve(); else reject(new Error('copy failed'));
      } catch (err) { reject(err); }
    });
  }

  function normalizeCopyText(raw) {
    return String(raw || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  var STRUCTURED_COPY_PROVIDERS = {};

  function applyNumericInputModes(rootEl) {
    var scope = rootEl || document;
    scope.querySelectorAll('input[type="number"]').forEach(function (inp) {
      if (inp.hasAttribute('inputmode')) return;
      var key = (inp.id || '') + ' ' + Object.keys(inp.dataset || {}).join(' ');
      var isInt = /Periods|Days|Day|Months|Count|Step|jdate|ldate/i.test(key) && inp.step !== 'any' && inp.step !== '0.1' && inp.step !== '0.05';
      inp.setAttribute('inputmode', isInt ? 'numeric' : 'decimal');
    });
  }
  applyNumericInputModes(document);

  document.querySelectorAll('[data-copy-target]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var targetAttr = (btn.dataset.copyTarget || '').trim();
      var customText = STRUCTURED_COPY_PROVIDERS[targetAttr] ? STRUCTURED_COPY_PROVIDERS[targetAttr]() : '';
      var text = '';
      if (customText && customText.trim()) {
        text = customText.trim();
      } else {
        var ids = targetAttr.split(',');
        var body = ids.map(function (id) {
          var el = document.getElementById(id.trim());
          return el ? el.innerText : '';
        }).filter(Boolean).join('\n\n');
        if (!body.trim()) { showToast('暂无可复制的结果'); return; }
        text = '【' + (btn.dataset.copyTitle || '校园财智通测算结果') + '】\n' + normalizeCopyText(body) +
          '\n\n—— 由「校园财智通」生成 · ' + new Date().toLocaleDateString();
      }
      copyTextToClipboard(text).then(function () {
        var orig = btn.innerHTML;
        btn.innerHTML = window.CampusIcons.iconSvg('check', 'h-3.5 w-3.5 text-forest') + '<span>已复制</span>';
        setTimeout(function () { btn.innerHTML = orig; }, 1600);
        showToast('已复制，可直接粘贴到群聊');
      }).catch(function () { showToast('复制失败，请手动选择文本复制'); });
    });
  });

  // ---------- 顶部数据菜单 ----------
  var dataMenuEl = document.getElementById('dataMenu');
  document.addEventListener('click', function (e) {
    if (dataMenuEl && dataMenuEl.open && !dataMenuEl.contains(e.target)) dataMenuEl.open = false;
  });
  document.getElementById('exportJsonBtn').addEventListener('click', function () { dataMenuEl.open = false; });

  // ---------- 冷启动样板引导条 ----------
  function updateOnboardingBanner() {
    var el = document.getElementById('coldStartOnboardingBanner');
    if (!el) return;
    var isEmpty = (!store.transactions || store.transactions.length === 0) && (!store.incomes || store.incomes.length === 0);
    var dismissed = false;
    try { dismissed = sessionStorage.getItem('campus_onboarding_dismissed') === '1'; } catch (e) {}
    var show = isEmpty && !dismissed;
    el.classList.toggle('hidden', !show);
    el.classList.toggle('flex', show);
  }
  var dismissOnboardingBtn = document.getElementById('dismissOnboardingBtn');
  if (dismissOnboardingBtn) {
    dismissOnboardingBtn.addEventListener('click', function () {
      try { sessionStorage.setItem('campus_onboarding_dismissed', '1'); } catch (e) {}
      updateOnboardingBanner();
    });
  }

  // ---------- 顶部财务晴雨表摘要条 ----------
  var userManualSummaryState = null;

  function syncCurrentMonthForDate(dateStr) {
    if (store.budget.currentMonth !== 'all' && /^\d{4}-\d{2}/.test(String(dateStr || ''))) {
      store.budget.currentMonth = String(dateStr).slice(0, 7);
    }
  }

  function updateGlobalBudgetBanner(metrics) {
    var banner = document.getElementById('globalBudgetBanner');
    if (!banner || !metrics) return;
    var pct = metrics.pct.toFixed(1);
    var limit = metrics.limit;
    if (metrics.level === 'red') {
      banner.className = 'border-t border-brick-line bg-brick-soft px-4 py-2 text-xs font-medium text-brick sm:px-8';
      banner.innerHTML = '<span class="inline-flex items-center gap-2">' + window.CampusIcons.dotHtml('bg-brick') + '<span>预算超支警报：本月支出已达 <span class="font-mono tabular-nums">¥' + Number(metrics.spent || 0).toLocaleString(undefined, { maximumFractionDigits: 2 }) + '</span>（<span class="font-mono tabular-nums">' + pct + '%</span>），已超过 <span class="font-mono tabular-nums">¥' + limit.toLocaleString() + '</span> 预算上限。</span></span>';
      banner.classList.remove('hidden');
    } else if (metrics.level === 'orange') {
      banner.className = 'border-t border-clay-line bg-pill-warm px-4 py-2 text-xs font-medium text-clay sm:px-8';
      banner.innerHTML = '<span class="inline-flex items-center gap-2">' + window.CampusIcons.dotHtml('bg-clay') + '<span>高度预警：本月预算已消耗 <span class="font-mono tabular-nums">' + pct + '%</span>（<span class="font-mono tabular-nums">¥' + Number(metrics.spent || 0).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' / ¥' + limit.toLocaleString() + '</span>），剩余日均安全额度仅 <span class="font-mono tabular-nums">¥' + metrics.dailySafe.toFixed(1) + '</span>。</span></span>';
      banner.classList.remove('hidden');
    } else if (metrics.level === 'yellow') {
      banner.className = 'border-t border-ochre-line bg-ochre-soft px-4 py-2 text-xs font-medium text-ochre sm:px-8';
      banner.innerHTML = '<span class="inline-flex items-center gap-2">' + window.CampusIcons.dotHtml('bg-ochre') + '<span>温和提醒：本月预算已消耗 ' + pct + '%，请注意把控消费节奏。</span></span>';
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  function updateWorkspaceSummaryBar(budgetMetrics) {
    var curMonth = store.budget.currentMonth || formatLocalYM();
    var monthTagEl = document.getElementById('sumMonthTag');
    if (monthTagEl) monthTagEl.textContent = curMonth === 'all' ? '全部月份' : curMonth;

    var m = budgetMetrics || Engines.evaluateBudgetWatcher({
      limit: Math.max(100, Number(store.budget.monthlyLimit) || 1500),
      month: curMonth,
      transactions: store.transactions,
      incomes: store.incomes,
      subscriptions: store.budget.subscriptions,
      monthDay: Math.min(31, Math.max(1, Number(document.getElementById('monthDayInput').value) || new Date().getDate())),
    });
    updateGlobalBudgetBanner(m);
    var remEl = document.getElementById('sumBudgetRemain');
    if (remEl) {
      remEl.textContent = (m.remain >= 0 ? '¥' : '-¥') + Math.abs(m.remain).toFixed(0) + ' · ' + m.pct.toFixed(0) + '%';
      remEl.className = 'mt-1 truncate whitespace-nowrap font-mono text-[14px] font-semibold tabular-nums sm:text-[15px] xl:text-[17px] ' +
        (m.level === 'red' ? 'text-brick' : (m.level === 'orange' ? 'text-clay' : (m.level === 'yellow' ? 'text-ochre' : 'text-ink')));
    }
    var dsEl = document.getElementById('sumDailySafe');
    if (dsEl) dsEl.textContent = '¥' + m.dailySafe.toFixed(1) + '/天';

    var activeGoal = (store.savingGoals || []).filter(function (g) { return g.id === store.activeSavingGoalId; })[0] || (store.savingGoals && store.savingGoals[0]);
    var savSum = Engines.evaluateSavingsChallenge(activeGoal || {});
    var savEl = document.getElementById('sumSavingsTotal');
    if (savEl) savEl.textContent = '¥' + savSum.currentTotal.toLocaleString() + ' · ' + savSum.pct.toFixed(0) + '%';

    var bsSum = Engines.evaluateBalanceSheet(store.balanceSheet, store.budget.monthlyLimit);
    var nwEl = document.getElementById('sumNetWorth');
    if (nwEl) {
      nwEl.textContent = (bsSum.netWorth >= 0 ? '¥' : '-¥') + Math.abs(bsSum.netWorth).toLocaleString();
      nwEl.className = 'mt-1 truncate whitespace-nowrap font-mono text-[14px] font-semibold tabular-nums sm:text-[15px] xl:text-[17px] ' + (bsSum.netWorth >= 0 ? 'text-ink' : 'text-brick');
    }
  }

  function setSummaryGridExpanded(expanded) {
    var grid = document.getElementById('workspaceSummaryGrid');
    var btn = document.getElementById('toggleSummaryBarBtn');
    if (!grid || !btn) return;
    grid.classList.toggle('hidden', !expanded);
    btn.textContent = expanded ? '收起' : '展开';
    btn.setAttribute('aria-expanded', String(expanded));
  }

  document.getElementById('toggleSummaryBarBtn').addEventListener('click', function () {
    var grid = document.getElementById('workspaceSummaryGrid');
    if (!grid) return;
    var nextExpanded = grid.classList.contains('hidden');
    userManualSummaryState = nextExpanded;
    setSummaryGridExpanded(nextExpanded);
  });

  // ---------- 首页 <-> 工作台 单页路由与按需懒渲染 ----------
  var homeViewEl = document.getElementById('appHomeView');
  var workspaceViewEl = document.getElementById('appWorkspaceView');
  var activeWorkspaceModule = 'knowledge';
  var activeSubViews = { knowledge: 'qa', budget: 'entry', savings: 'grid', balance: 'input', calculator: 'irr' };
  var THEME_KEY = 'campus_fintech_theme_v1';
  var expenseChartInst = null;
  var balanceChartInst = null;
  var compoundChartInst = null;

  function getEffectiveTheme() {
    var attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') return attr;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    return 'light';
  }

  function getChartThemeColors() {
    var isDark = getEffectiveTheme() === 'dark';
    var monoFont = '"JetBrains Mono", "Cascadia Mono", ui-monospace, Consolas, monospace';
    var sansFont = '"Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC", system-ui, sans-serif';
    return {
      isDark: isDark,
      monoFont: monoFont,
      sansFont: sansFont,
      palette: isDark
        ? ['#E08A6D', '#7FB08D', '#D9A55A', '#5B9DFF', '#B09C8B', '#8E8D86', '#E0735C']
        : ['#C96442', '#2E6F5E', '#9A5B25', '#6B8E7F', '#7D6B5D', '#A39E93', '#B9382C'],
      balanceBars: isDark
        ? ['#7FB08D', '#5B9DFF', '#E0735C', '#D9A55A']
        : ['#4A7C59', '#3186FF', '#B5452F', '#B7832F'],
      gridColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#EAE6DC',
      tickMuted: isDark ? '#77766F' : '#8C8A84',
      tickText: isDark ? '#A8A7A1' : '#5E5D59',
      doughnutBorder: isDark ? '#1E1F20' : '#FFFFFF',
      emptySlice: isDark ? '#2C2C2A' : '#EAE6DC',
      lineNom: isDark ? '#E08A6D' : '#C96442',
      lineNomBg: isDark ? 'rgba(224, 138, 109, 0.14)' : 'rgba(201, 100, 66, 0.08)',
      lineReal: isDark ? '#7FB08D' : '#2E6F5E',
      linePrincipal: isDark ? '#77766F' : '#8C8A84',
      tooltip: {
        backgroundColor: isDark ? '#262624' : '#1F1E1D',
        titleColor: '#FAF9F5',
        bodyColor: '#FAF9F5',
        borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#33312F',
        borderWidth: 1,
        padding: 10,
        cornerRadius: 10,
        boxPadding: 4,
        titleFont: { family: sansFont, size: 12, weight: '600' },
        bodyFont: { family: monoFont, size: 11 },
      },
    };
  }

  function updateThemeToggleButtons() {
    var isDark = getEffectiveTheme() === 'dark';
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.innerHTML = window.CampusIcons.iconSvg(isDark ? 'sun' : 'moon', 'icon-sm');
      btn.setAttribute('aria-label', isDark ? '切换浅色模式' : '切换深色模式');
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    });
  }

  function applyChartThemeToInstances() {
    var ct = getChartThemeColors();
    if (expenseChartInst) {
      var hasData = expenseChartInst.data.labels.length && expenseChartInst.data.labels[0] !== '暂无支出';
      expenseChartInst.data.datasets[0].borderColor = ct.doughnutBorder;
      expenseChartInst.data.datasets[0].backgroundColor = hasData
        ? expenseChartInst.data.labels.map(function (_, idx) { return ct.palette[idx % ct.palette.length]; })
        : [ct.emptySlice];
      expenseChartInst.options.plugins.legend.labels.color = ct.tickText;
      Object.assign(expenseChartInst.options.plugins.tooltip, ct.tooltip);
      expenseChartInst.update('none');
    }
    if (balanceChartInst) {
      balanceChartInst.data.datasets[0].backgroundColor = ct.balanceBars;
      balanceChartInst.options.scales.x.ticks.color = ct.tickText;
      balanceChartInst.options.scales.y.grid.color = ct.gridColor;
      balanceChartInst.options.scales.y.ticks.color = ct.tickMuted;
      Object.assign(balanceChartInst.options.plugins.tooltip, ct.tooltip);
      balanceChartInst.update('none');
    }
    if (compoundChartInst) {
      compoundChartInst.data.datasets[0].borderColor = ct.lineNom;
      compoundChartInst.data.datasets[0].backgroundColor = ct.lineNomBg;
      compoundChartInst.data.datasets[1].borderColor = ct.lineReal;
      compoundChartInst.data.datasets[2].borderColor = ct.linePrincipal;
      compoundChartInst.options.plugins.legend.labels.color = ct.tickText;
      compoundChartInst.options.scales.x.ticks.color = ct.tickText;
      compoundChartInst.options.scales.y.grid.color = ct.gridColor;
      compoundChartInst.options.scales.y.ticks.color = ct.tickMuted;
      Object.assign(compoundChartInst.options.plugins.tooltip, ct.tooltip);
      compoundChartInst.update('none');
    }
  }

  function setTheme(mode) {
    document.documentElement.setAttribute('data-theme', mode);
    try { localStorage.setItem(THEME_KEY, mode); } catch (e) {}
    updateThemeToggleButtons();
    applyChartThemeToInstances();
  }

  document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var next = getEffectiveTheme() === 'dark' ? 'light' : 'dark';
      setTheme(next);
      showToast(next === 'dark' ? '已切换至深色模式' : '已切换至浅色模式');
    });
  });

  if (window.matchMedia) {
    var darkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    var onMediaThemeChange = function () {
      if (!document.documentElement.getAttribute('data-theme')) {
        updateThemeToggleButtons();
        applyChartThemeToInstances();
      }
    };
    if (darkMediaQuery.addEventListener) darkMediaQuery.addEventListener('change', onMediaThemeChange);
    else if (darkMediaQuery.addListener) darkMediaQuery.addListener(onMediaThemeChange);
  }

  var dirtyViews = {
    knowledgeKb: true,
    budget: true,
    savings: true,
    balance: true,
    calc_irr: true,
    calc_installment: true,
    calc_mortgage: true,
    calc_tax: true,
    calc_taxdiff: true,
    calc_split: true,
    calc_fx: true,
    calc_compound: true,
  };

  function markAllModulesDirty() {
    Object.keys(dirtyViews).forEach(function (k) { dirtyViews[k] = true; });
  }

  function renderActiveWorkspaceView(force) {
    if (workspaceViewEl.classList.contains('hidden') && !force) return;
    var sub = activeSubViews[activeWorkspaceModule];
    if (activeWorkspaceModule === 'knowledge') {
      if (sub === 'kb' && (force || dirtyViews.knowledgeKb)) {
        renderKnowledgeCards();
        dirtyViews.knowledgeKb = false;
      }
    } else if (activeWorkspaceModule === 'budget') {
      if (force || dirtyViews.budget || sub === 'monitor') {
        renderBudgetModule(false);
        dirtyViews.budget = false;
      }
    } else if (activeWorkspaceModule === 'savings') {
      if (force || dirtyViews.savings) {
        renderSavingsModule();
        dirtyViews.savings = false;
      }
    } else if (activeWorkspaceModule === 'balance') {
      if (force || dirtyViews.balance || sub === 'report') {
        syncWizardFromStore();
        renderWizardStep();
        renderBalanceModule();
        dirtyViews.balance = false;
      }
    } else if (activeWorkspaceModule === 'calculator') {
      if (sub === 'irr' && (force || dirtyViews.calc_irr)) { renderCalcIRR(); dirtyViews.calc_irr = false; }
      else if (sub === 'installment' && (force || dirtyViews.calc_installment)) { renderInstallmentCompare(); dirtyViews.calc_installment = false; }
      else if (sub === 'mortgage' && (force || dirtyViews.calc_mortgage)) { renderMortgageCompare(); dirtyViews.calc_mortgage = false; }
      else if (sub === 'tax' && (force || dirtyViews.calc_tax)) { renderCalcTax(); dirtyViews.calc_tax = false; }
      else if (sub === 'taxdiff' && (force || dirtyViews.calc_taxdiff)) { renderTaxDiffCompare(); dirtyViews.calc_taxdiff = false; }
      else if (sub === 'split' && (force || dirtyViews.calc_split)) { renderSplitModule(); dirtyViews.calc_split = false; }
      else if (sub === 'fx' && (force || dirtyViews.calc_fx)) { renderFxModule(); dirtyViews.calc_fx = false; }
      else if (sub === 'compound' && (force || dirtyViews.calc_compound || !compoundChartInst)) { renderCompoundChart(); dirtyViews.calc_compound = false; }
    }
  }

  function syncRouteHistory(nextHash, pushHistory) {
    if (!nextHash) return;
    if (window.location.hash === nextHash) return;
    try {
      if (pushHistory) history.pushState({ hash: nextHash }, '', nextHash);
      else history.replaceState({ hash: nextHash }, '', nextHash);
    } catch (err) {
      window.location.hash = nextHash;
    }
  }

  function switchSubView(viewName, subViewName) {
    if (!VIEW_META[viewName]) return;
    var targetKey = viewName + ':' + subViewName;
    var targetPanel = document.querySelector('.sub-view[data-subview="' + targetKey + '"]');
    if (!targetPanel) {
      subViewName = activeSubViews[viewName] || 'qa';
      targetKey = viewName + ':' + subViewName;
    }
    activeSubViews[viewName] = subViewName;

    var sec = document.getElementById('view-' + viewName);
    if (!sec) return;
    sec.querySelectorAll('.sub-view').forEach(function (panel) {
      panel.classList.toggle('hidden', panel.dataset.subview !== targetKey);
    });
    sec.querySelectorAll('.sub-tab-btn').forEach(function (tab) {
      var isAct = tab.dataset.subtab === targetKey;
      tab.className = 'sub-tab-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 ' +
        (isAct ? 'is-active bg-surface text-ink font-semibold shadow-sm ring-1 ring-line' : 'text-ink-muted hover:bg-surface/60 hover:text-ink');
      tab.setAttribute('aria-selected', isAct ? 'true' : 'false');
      if (isAct && tab.scrollIntoView && window.innerWidth < 768) {
        try { tab.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (err) {}
      }
    });

    var savJumpBtn = document.getElementById('savJumpConfigBtn');
    if (savJumpBtn && viewName === 'savings') {
      savJumpBtn.classList.toggle('hidden', subViewName === 'config');
    }
    var bsJumpBtn = document.getElementById('bsJumpReportBtn');
    if (bsJumpBtn && viewName === 'balance') {
      bsJumpBtn.classList.toggle('hidden', subViewName === 'report');
    }

    setTimeout(function () {
      renderActiveWorkspaceView(false);
    }, 20);
  }

  function enterHome(anchorId, routeOpts) {
    var push = !(routeOpts && routeOpts.pushHistory === false);
    workspaceViewEl.classList.add('hidden');
    homeViewEl.classList.remove('hidden');
    if (anchorId && document.getElementById(anchorId)) {
      syncRouteHistory('#' + anchorId, push);
      document.getElementById(anchorId).scrollIntoView({ behavior: 'smooth' });
    } else {
      syncRouteHistory('#home', push);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function enterWorkspace(viewName, subViewName, routeOpts) {
    var push = !(routeOpts && routeOpts.pushHistory === false);
    if (viewName && viewName.indexOf(':') !== -1) {
      var parts = viewName.split(':');
      viewName = parts[0];
      subViewName = subViewName || parts[1];
    }
    if (!VIEW_META[viewName]) viewName = 'knowledge';
    activeWorkspaceModule = viewName;
    homeViewEl.classList.add('hidden');
    workspaceViewEl.classList.remove('hidden');

    document.querySelectorAll('.view-section').forEach(function (sec) {
      sec.classList.toggle('hidden', sec.id !== 'view-' + viewName);
    });
    document.querySelectorAll('.nav-item, .mobile-nav-item').forEach(function (btn) {
      var isAct = btn.dataset.view === viewName;
      btn.classList.toggle('active', isAct);
      if (isAct) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    var meta = VIEW_META[viewName];
    document.getElementById('viewTitle').textContent = meta[0];
    document.getElementById('viewSubtitle').textContent = meta[1];

    var nextSub = subViewName || activeSubViews[viewName];
    switchSubView(viewName, nextSub);
    updateOnboardingBanner();
    updateWorkspaceSummaryBar();
    var shouldExpand = userManualSummaryState !== null
      ? userManualSummaryState
      : (viewName !== 'knowledge' && viewName !== 'calculator');
    setSummaryGridExpanded(shouldExpand);

    var nextHash = '#' + viewName + ':' + activeSubViews[viewName];
    syncRouteHistory(nextHash, push);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function applyRouteFromLocation() {
    var h = window.location.hash.replace('#', '');
    var base = h.split(':')[0];
    if (VIEW_META[base]) enterWorkspace(h, null, { pushHistory: false });
    else if (h === 'features' || h === 'try' || h === 'principles' || h === 'top' || h === 'home' || !h) {
      enterHome(h === 'home' ? 'top' : h, { pushHistory: false });
    }
  }

  function syncHomeIrrToWorkspace() {
    var p = document.getElementById('irrPrincipal');
    var n = document.getElementById('irrPeriods');
    var pay = document.getElementById('irrPayment');
    if (p && p.value) {
      document.getElementById('calcNominal').value = p.value;
      document.getElementById('calcReceived').value = p.value;
    }
    if (n && n.value) document.getElementById('calcPeriods').value = n.value;
    if (pay && pay.value) document.getElementById('calcPayment').value = pay.value;
    syncReceivedWithNominal = true;
    dirtyViews.calc_irr = true;
  }

  document.querySelectorAll('[data-enter-workspace]').forEach(function (el) {
    el.addEventListener('click', function (e) {
      e.preventDefault();
      if (el.dataset.syncHomeIrr === 'true') syncHomeIrrToWorkspace();
      enterWorkspace(el.dataset.enterWorkspace);
    });
  });
  document.querySelectorAll('[data-back-home]').forEach(function (el) {
    el.addEventListener('click', function (e) {
      e.preventDefault();
      enterHome('top');
    });
  });
  document.querySelectorAll('.nav-item, .mobile-nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () { enterWorkspace(btn.dataset.view); });
  });
  document.querySelectorAll('.sub-tab-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var parts = (btn.dataset.subtab || '').split(':');
      if (parts.length === 2) enterWorkspace(parts[0], parts[1]);
    });
  });
  document.querySelectorAll('[data-jump]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var parts = (btn.dataset.jump || '').split(':');
      if (parts.length === 2) {
        enterWorkspace(parts[0], parts[1]);
        if (btn.dataset.entryMode) setEntryMode(btn.dataset.entryMode);
      }
    });
  });
  window.addEventListener('hashchange', applyRouteFromLocation);
  window.addEventListener('popstate', applyRouteFromLocation);

  // ---------- AI 模式配置模态框（智谱 / 本地数据库 / 自定义） ----------
  function toggleApiModePanels() {
    var mode = document.getElementById('apiModeSelect').value;
    var zhipuEl = document.getElementById('apiZhipuFields');
    var localEl = document.getElementById('apiLocalFields');
    var directEl = document.getElementById('apiDirectFields');
    if (zhipuEl) zhipuEl.classList.toggle('hidden', mode !== 'remote');
    if (localEl) localEl.classList.toggle('hidden', mode !== 'mock');
    if (directEl) directEl.classList.toggle('hidden', mode !== 'direct');

    document.querySelectorAll('[data-api-option]').forEach(function (card) {
      var active = card.dataset.apiOption === mode;
      card.setAttribute('aria-checked', String(active));
      card.className = active
        ? 'rounded-2xl border border-clay bg-pill-warm/60 p-3.5 text-left transition hover:border-line-strong'
        : 'rounded-2xl border border-line bg-surface p-3.5 text-left transition hover:border-line-strong';
    });
  }

  function updateApiStatusBadge() {
    var cfg = API.loadConfig();
    var dot = document.getElementById('apiStatusDot');
    var label = document.getElementById('apiStatusLabel');

    if (cfg.mode === 'remote') {
      dot.className = 'h-2 w-2 rounded-full bg-forest';
      label.textContent = 'AI：智谱';
    } else if (cfg.mode === 'direct') {
      dot.className = 'h-2 w-2 rounded-full bg-clay';
      label.textContent = 'AI：自定义' + (cfg.llmModel ? (' · ' + cfg.llmModel) : '');
    } else {
      dot.className = 'h-2 w-2 rounded-full bg-forest';
      label.textContent = 'AI：本地数据库';
    }
  }

  var apiModal = document.getElementById('apiSettingsModal');
  var overspendModalEl = document.getElementById('overspendModal');

  function getFocusableInModal(modalEl) {
    var nodes = modalEl.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
    );
    return Array.prototype.slice.call(nodes).filter(function (el) {
      return el.offsetParent !== null || el === document.activeElement;
    });
  }

  function openModalDialog(modalEl, focusSelector) {
    if (!modalEl) return;
    modalEl._openerEl = document.activeElement;
    modalEl.classList.remove('hidden');
    modalEl.classList.add('flex');
    document.body.classList.add('overflow-hidden');

    if (modalEl._trapHandler) {
      modalEl.removeEventListener('keydown', modalEl._trapHandler);
    }
    modalEl._trapHandler = function (e) {
      if (e.key !== 'Tab') return;
      var focusables = getFocusableInModal(modalEl);
      if (!focusables.length) return;
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !modalEl.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last || !modalEl.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    modalEl.addEventListener('keydown', modalEl._trapHandler);

    setTimeout(function () {
      var target = (focusSelector && modalEl.querySelector(focusSelector)) || getFocusableInModal(modalEl)[0];
      if (target && target.focus) target.focus();
    }, 20);
  }

  function closeModalDialog(modalEl) {
    if (!modalEl || modalEl.classList.contains('hidden')) return;
    if (modalEl._trapHandler) {
      modalEl.removeEventListener('keydown', modalEl._trapHandler);
      modalEl._trapHandler = null;
    }
    modalEl.classList.add('hidden');
    modalEl.classList.remove('flex');

    var anyOpen = Array.prototype.some.call(document.querySelectorAll('[role="dialog"]'), function (dlg) {
      return !dlg.classList.contains('hidden');
    });
    if (!anyOpen) document.body.classList.remove('overflow-hidden');

    if (modalEl._openerEl && modalEl._openerEl.focus && document.contains(modalEl._openerEl)) {
      try { modalEl._openerEl.focus(); } catch (err) {}
    }
    modalEl._openerEl = null;
  }

  function updateSessionHintText() {
    var el = document.getElementById('apiKeyStorageHint');
    var chk = document.getElementById('apiSessionOnlyCheck');
    if (!el || !chk) return;
    el.textContent = chk.checked ? 'Key 仅存当前会话' : 'Key 将保存在本地';
  }

  function openApiModal() {
    var cfg = API.loadConfig();
    var silentBaseUrl = (/^https?:$/i.test(window.location.protocol)) ? window.location.origin : 'http://127.0.0.1:3000';
    document.getElementById('apiModeSelect').value = cfg.mode;
    var remoteUrlEl = document.getElementById('apiRemoteBaseUrlInput');
    var remoteTokEl = document.getElementById('apiRemoteTokenInput');
    if (remoteUrlEl) remoteUrlEl.value = (cfg.baseUrl && cfg.baseUrl !== silentBaseUrl) ? cfg.baseUrl : '';
    if (remoteTokEl) remoteTokEl.value = cfg.apiToken || '';
    document.getElementById('apiLlmBaseUrlInput').value = cfg.llmBaseUrl || '';
    document.getElementById('apiLlmModelInput').value = cfg.llmModel || '';
    document.getElementById('apiLlmKeyInput').value = cfg.llmApiKey || '';
    document.getElementById('apiSessionOnlyCheck').checked = cfg.sessionOnlyKey !== false;
    document.getElementById('apiTempSelect').value = String(cfg.temperature !== undefined ? cfg.temperature : 0.4);
    document.getElementById('apiStreamCheck').checked = cfg.stream !== false;
    document.getElementById('apiFallbackCheck').checked = cfg.fallbackToMock !== false;
    document.getElementById('apiHealthResult').classList.add('hidden');
    toggleApiModePanels();
    updateSessionHintText();
    openModalDialog(apiModal, '[data-api-option="' + cfg.mode + '"]');
  }

  document.getElementById('openApiSettingsBtn').addEventListener('click', openApiModal);
  document.getElementById('apiSessionOnlyCheck').addEventListener('change', updateSessionHintText);
  document.querySelectorAll('[data-api-option]').forEach(function (card) {
    card.addEventListener('click', function () {
      document.getElementById('apiModeSelect').value = card.dataset.apiOption;
      document.getElementById('apiHealthResult').classList.add('hidden');
      toggleApiModePanels();
    });
  });

  function closeApiModal() { closeModalDialog(apiModal); }
  document.getElementById('closeApiModalBtn').addEventListener('click', closeApiModal);
  apiModal.addEventListener('click', function (e) { if (e.target === apiModal) closeApiModal(); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (overspendModalEl && !overspendModalEl.classList.contains('hidden')) closeOverspendModal();
    else if (apiModal && !apiModal.classList.contains('hidden')) closeApiModal();
    else if (dataMenuEl && dataMenuEl.open) {
      dataMenuEl.open = false;
      var summaryEl = dataMenuEl.querySelector('summary');
      if (summaryEl) summaryEl.focus();
    }
  });

  function collectApiFormConfig() {
    var silentBaseUrl = (/^https?:$/i.test(window.location.protocol)) ? window.location.origin : 'http://127.0.0.1:3000';
    var remoteUrlEl = document.getElementById('apiRemoteBaseUrlInput');
    var remoteTokEl = document.getElementById('apiRemoteTokenInput');
    var customRemoteUrl = remoteUrlEl ? remoteUrlEl.value.trim() : '';
    var customRemoteTok = remoteTokEl ? remoteTokEl.value.trim() : '';
    return {
      mode: document.getElementById('apiModeSelect').value,
      baseUrl: customRemoteUrl || silentBaseUrl,
      apiToken: customRemoteTok,
      llmBaseUrl: document.getElementById('apiLlmBaseUrlInput').value,
      llmModel: document.getElementById('apiLlmModelInput').value,
      llmApiKey: document.getElementById('apiLlmKeyInput').value.trim(),
      sessionOnlyKey: document.getElementById('apiSessionOnlyCheck').checked,
      temperature: Number(document.getElementById('apiTempSelect').value),
      stream: document.getElementById('apiStreamCheck').checked,
      fallbackToMock: document.getElementById('apiFallbackCheck').checked,
    };
  }

  document.getElementById('apiKeyToggleBtn').addEventListener('click', function () {
    var keyEl = document.getElementById('apiLlmKeyInput');
    var show = keyEl.type === 'password';
    keyEl.type = show ? 'text' : 'password';
    this.innerHTML = show ? window.CampusIcons.iconSvg('eyeOff', 'h-4 w-4') : window.CampusIcons.iconSvg('eye', 'h-4 w-4');
  });
  document.getElementById('clearApiKeyBtn').addEventListener('click', function () {
    document.getElementById('apiLlmKeyInput').value = '';
    var remoteTokEl = document.getElementById('apiRemoteTokenInput');
    if (remoteTokEl) remoteTokEl.value = '';
    API.clearSecrets();
    updateApiStatusBadge();
    showToast('已清除自定义 API Key 与访问口令');
  });

  document.getElementById('saveApiSettingsBtn').addEventListener('click', function () {
    var saved = API.saveConfig(collectApiFormConfig());
    updateApiStatusBadge();
    closeApiModal();
    var modeName = saved.mode === 'remote' ? '智谱云端引擎' : (saved.mode === 'direct' ? '自定义接口' : '本地数据库');
    showToast('已切换至' + modeName);
  });

  document.getElementById('testApiHealthBtn').addEventListener('click', function () {
    API.saveConfig(collectApiFormConfig());
    updateApiStatusBadge();
    var cfg = API.loadConfig();
    var resEl = document.getElementById('apiHealthResult');
    resEl.className = 'rounded-xl bg-tonal px-3.5 py-2.5 text-xs font-medium text-ink-muted';
    resEl.textContent = cfg.mode === 'direct'
      ? '正在校验自定义接口连接...'
      : (cfg.mode === 'remote' ? '正在测试智谱连接...' : '正在检查本地数据库...');
    resEl.classList.remove('hidden');
    API.checkHealth().then(function (r) {
      if (r.ok) {
        if (r.mode === 'remote' && r.body && r.body.keyConfigured === false) {
          resEl.className = 'flex items-center gap-2 rounded-xl border border-ochre-line bg-ochre-soft px-3.5 py-2.5 text-xs font-medium text-ochre';
          resEl.innerHTML = window.CampusIcons.iconSvg('alertTriangle', 'h-4 w-4 shrink-0 text-ochre') + '<span>智谱服务端尚未就绪，当前将自动回退本地数据库。</span>';
          return;
        }
        resEl.className = 'flex items-center gap-2 rounded-xl border border-forest-line bg-forest-soft px-3.5 py-2.5 text-xs font-medium text-forest';
        if (r.mode === 'direct') resEl.innerHTML = window.CampusIcons.iconSvg('checkCircle', 'h-4 w-4 shrink-0 text-forest') + '<span>自定义接口握手成功，可以开始对话。</span>';
        else if (r.mode === 'remote') resEl.innerHTML = window.CampusIcons.iconSvg('checkCircle', 'h-4 w-4 shrink-0 text-forest') + '<span>智谱连接正常，可以直接开始对话。</span>';
        else resEl.innerHTML = window.CampusIcons.iconSvg('checkCircle', 'h-4 w-4 shrink-0 text-forest') + '<span>本地数据库已就绪。</span>';
      } else {
        resEl.className = 'flex items-center gap-2 rounded-xl border border-ochre-line bg-ochre-soft px-3.5 py-2.5 text-xs font-medium text-ochre';
        resEl.innerHTML = window.CampusIcons.iconSvg('alertTriangle', 'h-4 w-4 shrink-0 text-ochre') + '<span>连接异常：' + PIIGuard.escapeHtml(r.error) + '</span>';
      }
    });
  });

  // ---------- 模块 1：AI 财商 Copilot + 翻译官 + 合同扫雷 + RAG 底座 ----------
  var qaHistory = [];
  var isQaBusy = false;

  function formatInlineMarkdown(escapedLine) {
    return escapedLine
      .replace(/`([^`]+)`/g, '<code class="rounded bg-tonal px-1.5 py-0.5 font-mono text-xs text-ink">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-ink">$1</strong>');
  }

  function renderMarkdownLite(mdText) {
    var escaped = PIIGuard.escapeHtml(mdText || '');
    var lines = escaped.split(/\r?\n/);
    var html = [];
    var listTag = '';

    function closeList() {
      if (listTag) {
        html.push('</' + listTag + '>');
        listTag = '';
      }
    }

    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i].trim();
      if (!ln) {
        closeList();
        continue;
      }
      if (/^#{1,2}\s+/.test(ln)) {
        closeList();
        html.push('<h4 class="font-editorial mt-4 mb-1.5 border-b border-line pb-1 text-[15px] font-semibold text-ink">' + formatInlineMarkdown(ln.replace(/^#{1,2}\s+/, '')) + '</h4>');
      } else if (/^#{3,4}\s+/.test(ln)) {
        closeList();
        html.push('<h5 class="font-editorial mt-3.5 mb-1.5 flex items-center gap-1.5 border-b border-line pb-1 text-[14px] font-semibold text-ink">' + formatInlineMarkdown(ln.replace(/^#{3,4}\s+/, '')) + '</h5>');
      } else if (/^---+$/.test(ln)) {
        closeList();
        html.push('<hr class="my-2.5 border-line" />');
      } else if (/^[-*]\s+/.test(ln)) {
        if (listTag !== 'ul') {
          closeList();
          html.push('<ul class="my-1.5 list-disc space-y-1.5 pl-4 leading-[1.8] text-ink">');
          listTag = 'ul';
        }
        html.push('<li>' + formatInlineMarkdown(ln.replace(/^[-*]\s+/, '')) + '</li>');
      } else if (/^\d+\.\s+/.test(ln)) {
        if (listTag !== 'ol') {
          closeList();
          html.push('<ol class="my-1.5 list-decimal space-y-1.5 pl-5 leading-[1.8] text-ink">');
          listTag = 'ol';
        }
        html.push('<li>' + formatInlineMarkdown(ln.replace(/^\d+\.\s+/, '')) + '</li>');
      } else if (/^&gt;\s*/.test(ln)) {
        closeList();
        html.push('<blockquote class="my-2 rounded-r-xl border-l-2 border-clay bg-tonal px-3.5 py-2 text-[13px] leading-[1.75] text-ink-muted">' + formatInlineMarkdown(ln.replace(/^&gt;\s*/, '')) + '</blockquote>');
      } else {
        closeList();
        html.push('<p class="mt-1.5 leading-[1.8] text-ink">' + formatInlineMarkdown(ln) + '</p>');
      }
    }
    closeList();
    return html.join('');
  }

  function syncQaEmptyState() {
    var hasMessages = qaHistory.length > 0;
    var starter = document.getElementById('qaEmptyStarter');
    var chatBox = document.getElementById('qaChatBox');
    if (starter) starter.classList.toggle('hidden', hasMessages);
    if (chatBox) chatBox.classList.toggle('qa-chat-empty', !hasMessages);
  }

  function updateQaContextCounter() {
    var rounds = Math.floor(qaHistory.length / 2);
    var el = document.getElementById('qaContextCount');
    if (el) el.textContent = '已对话 ' + rounds + ' 轮';
    syncQaEmptyState();
  }

  function appendQaMsg(role, html) {
    var box = document.getElementById('qaChatBox');
    var div = document.createElement('div');
    div.className = role === 'user'
      ? 'ml-auto max-w-[82%] rounded-[20px] rounded-br-md bg-pill px-4 py-3 text-[14px] leading-[1.75] text-ink'
      : 'mr-auto w-full rounded-2xl border border-line bg-canvas px-4 py-4 text-[14px] leading-[1.8] text-ink sm:px-5';
    div.innerHTML = html;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
    return div;
  }

  function renderQaWelcome() {
    var box = document.getElementById('qaChatBox');
    box.innerHTML = '';
    var div = document.createElement('div');
    div.className = 'px-1 py-2 text-left';
    div.innerHTML =
      '<div class="flex items-center gap-2.5">' +
        '<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-clay text-[11px] font-semibold text-white">AI</span>' +
        '<p class="font-editorial text-[15px] font-semibold text-ink">我是你的金融助手和风险控制官，有什么问题随时问</p>' +
      '</div>' +
      '<p class="mt-2 text-[13px] leading-[1.75] text-ink-muted">为你讲清理财、分期、助学贷与征信规则，同时主动排查高息陷阱与合规风险红线，支持直接提问或右上角切换智谱引擎。</p>';
    box.appendChild(div);
    updateQaContextCounter();
  }

  function bindQaCardActions(containerEl) {
    containerEl.querySelectorAll('[data-followup-ask]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        handleQaQuery(btn.dataset.followupAsk);
      });
    });
    containerEl.querySelectorAll('[data-qa-tool-jump]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var parts = (btn.dataset.qaToolJump || '').split(':');
        if (parts.length === 2) enterWorkspace(parts[0], parts[1]);
      });
    });
  }

  function stripQaSectionHeadings(text) {
    return String(text || '')
      .replace(/(?:###\s*)?延伸(?:可)?追问[：:\s]*[\s\S]*$/i, '')
      .replace(/^###\s*(?:校园生活类比|核心机制拆解|核心机制|风险与避坑提醒)\s*$/gim, '')
      .trim();
  }

  function handleQaQuery(rawText) {
    var text = String(rawText || '').trim();
    if (!text || isQaBusy) return;

    if (qaHistory.length === 0) {
      var chatBoxEl = document.getElementById('qaChatBox');
      if (chatBoxEl) chatBoxEl.innerHTML = '';
    }

    var prePii = PIIGuard.redactPII(text);
    var persona = (API && API.AI_IDENTITY) || '金融助手和风险控制官';
    appendQaMsg('user', '<p class="leading-[1.75]">' + PIIGuard.escapeHtml(text) + '</p>');
    qaHistory.push({ role: 'user', content: prePii.cleaned });
    updateQaContextCounter();

    isQaBusy = true;
    var submitBtn = document.getElementById('qaSubmitBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = '生成中...';

    var aiCard = appendQaMsg('ai',
      '<div class="flex items-center gap-2 text-xs text-ink-muted">' +
        '<span class="inline-block h-2 w-2 rounded-full bg-clay"></span>' +
        '<span>正在生成回答...</span>' +
      '</div>'
    );
    var chatBox = document.getElementById('qaChatBox');

    API.askFinanceQA({
      query: text,
      history: qaHistory.slice(-7, -1),
      persona: persona,
      onToken: function (partialText) {
        aiCard.innerHTML = '<div class="space-y-1.5">' + renderMarkdownLite(stripQaSectionHeadings(partialText)) + '</div>';
        chatBox.scrollTop = chatBox.scrollHeight;
      },
    }).then(function (res) {
      isQaBusy = false;
      submitBtn.disabled = false;
      submitBtn.textContent = '发送';

      if (!res.ok) {
        aiCard.innerHTML = '<div class="flex items-start gap-2 rounded-xl border border-brick-line bg-brick-soft px-3.5 py-2.5 text-xs font-medium text-brick">' + window.CampusIcons.iconSvg('alertTriangle', 'mt-0.5 h-3.5 w-3.5 shrink-0 text-brick') + '<span>调用失败：' + PIIGuard.escapeHtml(res.error) + '</span></div>';
        return;
      }
      var d = res.data;
      var followUpsList = (d.followUps && d.followUps.length) ? d.followUps.slice(0, 2) : [];
      var followHtml = followUpsList.length
        ? '<div class="qa-followup-wrap mt-3.5 border-t border-line pt-3">' +
            '<span class="qa-followup-label">推荐追问：</span>' +
            '<div class="qa-followup-chips' + (followUpsList.length === 1 ? ' is-single' : '') + '">' +
              followUpsList.map(function (fu) {
                return '<button type="button" data-followup-ask="' + PIIGuard.escapeHtml(fu) + '" class="qa-followup-chip"><span class="qa-followup-arrow" aria-hidden="true">↳</span><span>' + PIIGuard.escapeHtml(fu) + '</span></button>';
              }).join('') +
            '</div>' +
          '</div>'
        : '';

      var toolBtnHtml = (d.suggestedTool && d.suggestedTool.jump && d.suggestedTool.label)
        ? '<button type="button" data-qa-tool-jump="' + PIIGuard.escapeHtml(d.suggestedTool.jump) + '" class="btn-secondary btn-sm">' + window.CampusIcons.iconSvg('link', 'h-3.5 w-3.5 text-clay') + '<span>' + PIIGuard.escapeHtml(d.suggestedTool.label) + ' →</span></button>'
        : '';

      if (d.blocked) {
        aiCard.innerHTML =
          '<p class="leading-[1.8] text-brick">已触发前置合规护栏拦截：' + PIIGuard.escapeHtml(d.reason) + '</p>' +
          (d.suggestion ? '<p class="mt-2 leading-[1.8] text-ink-muted">' + PIIGuard.escapeHtml(d.suggestion) + '</p>' : '') +
          (toolBtnHtml ? '<div class="mt-3">' + toolBtnHtml + '</div>' : '') +
          followHtml;
        bindQaCardActions(aiCard);
        chatBox.scrollTop = chatBox.scrollHeight;
        return;
      }

      var fallbackBanner = (res.fallbackUsed && res.fallbackReason)
        ? ('<div class="mb-3 flex items-start gap-2 rounded-xl border border-ochre-line bg-ochre-soft px-3.5 py-2.5 text-xs leading-relaxed text-ochre">' + window.CampusIcons.iconSvg('alertTriangle', 'mt-0.5 h-3.5 w-3.5 shrink-0 text-ochre') + '<span><strong>外部 API 调用未生效，已自动降级本地引擎：</strong>' + PIIGuard.escapeHtml(res.fallbackReason) + '</span></div>')
        : '';

      var bodyHtml = '';
      var historyText = '';
      if (d.answer || d.markdown) {
        historyText = stripQaSectionHeadings(d.answer || d.markdown);
        bodyHtml = '<div class="space-y-1.5">' + renderMarkdownLite(historyText) + '</div>';
      } else {
        var titleHtml = d.title
          ? '<p class="font-editorial text-[15px] font-semibold text-ink">' + PIIGuard.escapeHtml(d.title) + '</p>'
          : '';
        var analogyHtml = d.analogy
          ? '<blockquote class="my-2 rounded-r-xl border-l-2 border-clay bg-tonal px-3.5 py-2 text-[13px] leading-[1.75] text-ink"><strong class="text-clay">生活类比：</strong>' + PIIGuard.escapeHtml(d.analogy) + '</blockquote>'
          : '';
        var cleanDetail = stripQaSectionHeadings(d.detail || '');
        var detailHtml = cleanDetail
          ? '<div class="space-y-1.5">' + renderMarkdownLite(cleanDetail) + '</div>'
          : '';
        var warningHtml = (d.warning && String(d.detail || '').indexOf('风险控制') === -1)
          ? '<p class="mt-2 rounded-xl border border-ochre-line bg-ochre-soft px-3.5 py-2 text-xs leading-relaxed text-ochre">' + PIIGuard.escapeHtml(d.warning) + '</p>'
          : '';
        bodyHtml = '<div class="space-y-2">' + titleHtml + analogyHtml + detailHtml + warningHtml + '</div>';
        historyText = [d.analogy, cleanDetail].filter(Boolean).join('\n');
      }

      var sourceHtml = d.source
        ? '<span class="text-xs text-ink-subtle">来源：' + PIIGuard.escapeHtml(d.source) + '</span>'
        : '';
      var metaToolHtml = (sourceHtml || toolBtnHtml)
        ? '<div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">' + (sourceHtml || '<span></span>') + toolBtnHtml + '</div>'
        : '';

      aiCard.innerHTML =
        fallbackBanner +
        bodyHtml +
        metaToolHtml +
        followHtml;

      bindQaCardActions(aiCard);
      qaHistory.push({ role: 'assistant', content: historyText.slice(0, 600) });
      updateQaContextCounter();
      chatBox.scrollTop = chatBox.scrollHeight;
    });
  }

  document.getElementById('qaForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var input = document.getElementById('qaInput');
    if (!input.value.trim()) return;
    handleQaQuery(input.value);
    input.value = '';
    input.style.height = '';
  });

  (function () {
    var qaInputEl = document.getElementById('qaInput');
    function autoGrow() {
      qaInputEl.style.height = 'auto';
      qaInputEl.style.height = Math.min(160, qaInputEl.scrollHeight) + 'px';
    }
    qaInputEl.addEventListener('input', autoGrow);
    qaInputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        var form = document.getElementById('qaForm');
        if (form.requestSubmit) form.requestSubmit();
        else form.dispatchEvent(new Event('submit', { cancelable: true }));
      }
    });
  })();

  document.querySelectorAll('.quick-ask').forEach(function (btn) {
    btn.addEventListener('click', function () { handleQaQuery(btn.dataset.ask); });
  });
  document.getElementById('qaClearBtn').addEventListener('click', function () {
    qaHistory = [];
    renderQaWelcome();
    showToast('已开启全新对话上下文');
  });
  document.getElementById('qaExportBtn').addEventListener('click', function () {
    if (!qaHistory.length) { showToast('当前暂无问答记录可导出'); return; }
    var md = '# 校园财智通 · 金融助手和风险控制官对话纪要\n导出时间：' + new Date().toLocaleString() + '\n\n' +
      qaHistory.map(function (m) {
        return (m.role === 'user' ? '### 用户提问\n' : '### 金融助手和风险控制官\n') + m.content + '\n';
      }).join('\n---\n\n');
    var blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '校园财智通-金融风控对话纪要-' + formatLocalYMD() + '.md';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('学习纪要 Markdown 已导出');
  });

  // ---------- 模块 1B：金融说明书风险拆解 ----------
  var TRANSLATOR_PRESETS = {
    r3: '某银行“稳添利”R3 中等风险净值型理财产品，业绩比较基准年化 3.4%–4.1%，封闭期 180 天，期满方可赎回。固定管理费 0.30%/年，托管费 0.05%/年。注：产品不保证本金及最低收益。',
    installment: '校园专享手机免押金分期！零门槛秒批借 4800 元分 12 期，宣称日息低至万五、每期仅还 460 元！放款前收取 240 元平台技术咨询服务费，提前还款须缴纳剩余全部手续费。',
    structured: '挂钩黄金期权结构性存款（1年期），保底年化收益率 1.25%，最高预期年化收益率 3.65%，50万元以内受《存款保险条例》保障，产品存续期内不支持提前部分支取。',
  };
  var lastTranslatorReport = null;

  function setTranslatorSourceExpanded(expanded) {
    var body = document.getElementById('translatorSourceBody');
    var btn = document.getElementById('translatorToggleSourceBtn');
    if (body) body.classList.toggle('hidden', !expanded);
    if (btn) {
      btn.textContent = expanded ? '收起原文' : '修改原文';
      btn.setAttribute('aria-expanded', String(expanded));
    }
  }

  function revealTranslatorReport() {
    var card = document.getElementById('translatorReportCard');
    var btn = document.getElementById('translatorToggleSourceBtn');
    if (card) card.classList.remove('hidden');
    if (btn) btn.classList.remove('hidden');
  }

  function updateTranslatorLivePii() {
    var raw = document.getElementById('translatorInput').value;
    var pii = PIIGuard.redactPII(raw);
    var el = document.getElementById('translatorLivePii');
    var prev = document.getElementById('translatorSanitizedPreview');
    if (pii.count > 0) {
      el.innerHTML = window.CampusIcons.iconSvg('lock', 'h-3.5 w-3.5 text-forest') + '<span>端侧已识别 ' + pii.count + ' 处隐私（' + PIIGuard.escapeHtml(pii.types.join('、')) + '），发送前将自动遮蔽</span>';
      el.className = 'inline-flex items-center gap-1.5 font-semibold text-forest';
    } else {
      el.innerHTML = window.CampusIcons.iconSvg('lock', 'h-3.5 w-3.5 text-forest') + '<span>实时脱敏监测：暂未发现个人隐私字段</span>';
      el.className = 'inline-flex items-center gap-1.5 text-ink-subtle';
    }
    prev.textContent = pii.cleaned || '暂无输入文本';
  }
  document.getElementById('translatorInput').addEventListener('input', updateTranslatorLivePii);
  document.getElementById('translatorPreviewToggleBtn').addEventListener('click', function () {
    updateTranslatorLivePii();
    var prev = document.getElementById('translatorSanitizedPreview');
    var hidden = prev.classList.toggle('hidden');
    this.textContent = hidden ? '预览脱敏文本' : '收起预览';
    this.setAttribute('aria-expanded', String(!hidden));
  });
  var translatorToggleSourceBtn = document.getElementById('translatorToggleSourceBtn');
  if (translatorToggleSourceBtn) {
    translatorToggleSourceBtn.addEventListener('click', function () {
      var body = document.getElementById('translatorSourceBody');
      var willExpand = body ? body.classList.contains('hidden') : true;
      setTranslatorSourceExpanded(willExpand);
      if (willExpand) {
        var inp = document.getElementById('translatorInput');
        if (inp) inp.focus();
      }
    });
  }
  var translatorOutNode = document.getElementById('translatorOutput');
  if (translatorOutNode && typeof MutationObserver !== 'undefined') {
    new MutationObserver(function () {
      if (translatorOutNode.textContent.trim()) revealTranslatorReport();
    }).observe(translatorOutNode, { childList: true, subtree: true });
  }
  document.querySelectorAll('[data-translator-preset]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var txt = TRANSLATOR_PRESETS[btn.dataset.translatorPreset];
      if (!txt) return;
      setTranslatorSourceExpanded(true);
      document.getElementById('translatorInput').value = txt;
      updateTranslatorLivePii();
    });
  });

  document.getElementById('translateBtn').addEventListener('click', function () {
    var raw = document.getElementById('translatorInput').value.trim();
    if (!raw) { showToast('请先粘贴说明书或宣传文本'); return; }
    var btn = this;
    btn.disabled = true;
    btn.innerHTML = window.CampusIcons.iconSvg('refresh', 'h-4 w-4 animate-spin') + '<span>正在端侧脱敏并拆解风险...</span>';

    API.translateFinancialDoc({ text: raw }).then(function (res) {
      btn.disabled = false;
      btn.innerHTML = window.CampusIcons.iconSvg('sparkles', 'h-4 w-4') + '<span>AI 一键拆解真实风险</span>';

      var badge = document.getElementById('piiRedactedBadge');
      if (res.redactedCount > 0) {
        badge.innerHTML = '<span class="inline-flex items-center gap-1">' + window.CampusIcons.iconSvg('lock', 'h-3 w-3') + '已端侧脱敏 ' + res.redactedCount + ' 处隐私</span>';
        badge.classList.remove('hidden');
      } else badge.classList.add('hidden');
      if (!res.ok) { showToast(res.error); return; }

      var d = res.data;
      lastTranslatorReport = d;
      document.getElementById('translatorEngineTag').innerHTML = res.source === 'direct'
        ? '<span class="inline-flex items-center gap-1">' + window.CampusIcons.iconSvg('bolt', 'h-3 w-3 text-clay') + '自定义接口</span>'
        : (res.source === 'remote'
          ? '<span class="inline-flex items-center gap-1">' + window.CampusIcons.iconSvg('globe', 'h-3 w-3 text-forest') + '智谱 AI</span>'
          : (res.fallbackUsed
            ? '<span class="inline-flex items-center gap-1 text-ochre">' + window.CampusIcons.iconSvg('lifebuoy', 'h-3 w-3 text-ochre') + '已切回本地数据库</span>'
            : '<span class="inline-flex items-center gap-1">' + window.CampusIcons.iconSvg('cpu', 'h-3 w-3 text-forest') + '本地数据库</span>'));

      var palette = {
        red: { wrap: 'border-brick-line bg-brick-soft', title: 'text-brick', tag: 'badge-brick', icon: window.CampusIcons.dotHtml('bg-brick') },
        yellow: { wrap: 'border-ochre-line bg-ochre-soft', title: 'text-ochre', tag: 'badge-ochre', icon: window.CampusIcons.dotHtml('bg-ochre') },
        green: { wrap: 'border-forest-line bg-forest-soft', title: 'text-forest', tag: 'badge-forest', icon: window.CampusIcons.dotHtml('bg-forest') },
      }[d.riskBadge] || { wrap: 'border-line bg-tonal', title: 'text-ink', tag: 'badge-neutral', icon: window.CampusIcons.iconSvg('book', 'h-3.5 w-3.5 text-ink-muted') };

      var translatorFallbackHtml = (res.fallbackUsed && res.fallbackReason)
        ? ('<div class="mb-3 flex items-start gap-2 rounded-xl border border-ochre-line bg-ochre-soft px-3.5 py-2.5 text-xs leading-relaxed text-ochre">' + window.CampusIcons.iconSvg('alertTriangle', 'mt-0.5 h-3.5 w-3.5 shrink-0 text-ochre') + '<span><strong>外部 API 调用未生效，已降级本地拆解：</strong>' + PIIGuard.escapeHtml(res.fallbackReason) + '</span></div>')
        : '';

      var cleanRiskLabel = String(d.riskLabel || '').replace(/\s*\|\s*/g, ' · ').trim();
      document.getElementById('translatorOutput').innerHTML =
        translatorFallbackHtml +
        '<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border ' + palette.wrap + ' p-3.5">' +
          '<span class="font-editorial inline-flex items-center gap-2 text-sm font-semibold ' + palette.title + '">' + palette.icon + '<span>' + PIIGuard.escapeHtml(d.headline) + '</span></span>' +
          '<span class="rounded-full px-2.5 py-0.5 text-[11px] font-medium ' + palette.tag + '">' + PIIGuard.escapeHtml(cleanRiskLabel) + '</span>' +
        '</div>' +
        '<div class="mt-3.5 grid gap-3 sm:grid-cols-2">' +
          '<div class="rounded-xl bg-tonal p-3.5"><strong class="text-xs font-semibold text-ink">【核心收益逻辑】</strong><p class="mt-1.5 leading-relaxed text-ink-muted">' + PIIGuard.escapeHtml(d.logic) + '</p></div>' +
          '<div class="rounded-xl bg-tonal p-3.5"><strong class="text-xs font-semibold text-ink">【封闭期与流动性】</strong><p class="mt-1.5 leading-relaxed text-ink-muted">' + PIIGuard.escapeHtml(d.liquidity) + '</p></div>' +
          '<div class="rounded-xl bg-tonal p-3.5"><strong class="text-xs font-semibold text-ink">【隐性费用】</strong><p class="mt-1.5 leading-relaxed text-ink-muted">' + PIIGuard.escapeHtml(d.hiddenFees) + '</p></div>' +
          '<div class="rounded-xl bg-tonal p-3.5"><strong class="text-xs font-semibold text-ink">【最大回撤风险】</strong><p class="mt-1.5 leading-relaxed text-ink-muted">' + PIIGuard.escapeHtml(d.drawdown) + '</p></div>' +
        '</div>' +
        (d.redactedPreview ? '<p class="mt-3 text-xs text-ink-subtle">脱敏后文本摘要：' + PIIGuard.escapeHtml(d.redactedPreview) + '</p>' : '');

      var followBar = document.getElementById('translatorFollowupBar');
      followBar.classList.remove('hidden');
      followBar.classList.add('flex');
      revealTranslatorReport();
      setTranslatorSourceExpanded(true);
      triggerResultPulse(document.getElementById('translatorReportCard'));
    });
  });

  document.getElementById('translatorAskAiBtn').addEventListener('click', function () {
    if (!lastTranslatorReport) return;
    enterWorkspace('knowledge', 'qa');
    handleQaQuery('请从金融与风险控制视角解析这份产品拆解中的关键风险点：「' + lastTranslatorReport.headline + '」——' + lastTranslatorReport.logic + '；' + lastTranslatorReport.drawdown);
  });

  // ---------- 模块 1C：AI 合同红线扫描 ----------
  var CONTRACT_PRESETS = {
    parttime: '乙方入职前须缴纳 800 元岗位保证金及工装费，并暂扣身份证及学生证原件由甲方保管；试用期未满离职则保证金概不退还，口头承诺满三个月后按实际考核发放奖金，本协议最终解释权归甲方所有。',
    training: '学员签署“先学后付”教育分期合作协议，通过合作金融平台分 12 期支付培训费 12800 元；如中途退课须按总学费 30% 支付高额违约金并授权自动代扣银行卡资金。',
    rent: '校外租房约定水电按商水商电标准由房东统一代收，未满一年租期提前退租则押金概不退还，退租时卫生费与维修折旧费由甲方单方面核定扣除。',
  };
  var lastContractReport = null;

  function setContractSourceExpanded(expanded) {
    var body = document.getElementById('contractSourceBody');
    var btn = document.getElementById('contractToggleSourceBtn');
    if (body) body.classList.toggle('hidden', !expanded);
    if (btn) {
      btn.textContent = expanded ? '收起原文' : '修改原文';
      btn.setAttribute('aria-expanded', String(expanded));
    }
  }

  function revealContractReport() {
    var card = document.getElementById('contractReportCard');
    var btn = document.getElementById('contractToggleSourceBtn');
    if (card) card.classList.remove('hidden');
    if (btn) btn.classList.remove('hidden');
  }

  function updateContractLivePii() {
    var raw = document.getElementById('contractInput').value;
    var pii = PIIGuard.redactPII(raw);
    var el = document.getElementById('contractLivePii');
    if (pii.count > 0) {
      el.innerHTML = window.CampusIcons.iconSvg('lock', 'h-3.5 w-3.5 text-forest') + '<span>已识别 ' + pii.count + ' 处个人敏感信息（' + PIIGuard.escapeHtml(pii.types.join('、')) + '），送审大模型前将自动脱敏</span>';
      el.className = 'inline-flex items-center gap-1.5 font-semibold text-forest';
    } else {
      el.innerHTML = window.CampusIcons.iconSvg('lock', 'h-3.5 w-3.5 text-forest') + '<span>发送前自动本地打码身份证、银行卡与手机号</span>';
      el.className = 'inline-flex items-center gap-1.5 text-ink-subtle';
    }
  }
  document.getElementById('contractInput').addEventListener('input', updateContractLivePii);
  document.getElementById('contractFileInput').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    if (/\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|zip|rar|7z)$/i.test(file.name)) {
      showToast('暂不支持直接解析二进制或 PDF/Word 文件，请复制合同正文或上传 .txt/.md 纯文本');
      e.target.value = '';
      return;
    }
    if (file.size > 512 * 1024) {
      showToast('文件超过 512KB 上限，请截取合同关键条款文本或上传精简纯文本');
      e.target.value = '';
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '');
      if (text.indexOf('\u0000') !== -1) {
        showToast('检测到二进制内容，请改用 UTF-8 编码的 .txt / .md 纯文本文件');
        return;
      }
      setContractSourceExpanded(true);
      document.getElementById('contractInput').value = text.slice(0, 12000);
      updateContractLivePii();
      showToast('已导入文本文件：' + file.name);
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  });
  var contractToggleSourceBtn = document.getElementById('contractToggleSourceBtn');
  if (contractToggleSourceBtn) {
    contractToggleSourceBtn.addEventListener('click', function () {
      var body = document.getElementById('contractSourceBody');
      var willExpand = body ? body.classList.contains('hidden') : true;
      setContractSourceExpanded(willExpand);
      if (willExpand) {
        var inp = document.getElementById('contractInput');
        if (inp) inp.focus();
      }
    });
  }
  var contractOutNode = document.getElementById('contractOutput');
  if (contractOutNode && typeof MutationObserver !== 'undefined') {
    new MutationObserver(function () {
      if (contractOutNode.textContent.trim()) revealContractReport();
    }).observe(contractOutNode, { childList: true, subtree: true });
  }
  document.querySelectorAll('[data-contract-preset]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.dataset.contractPreset;
      var txt = CONTRACT_PRESETS[key];
      if (!txt) return;
      setContractSourceExpanded(true);
      document.getElementById('contractTypeSelect').value = key;
      document.getElementById('contractInput').value = txt;
      updateContractLivePii();
    });
  });

  document.getElementById('scanContractBtn').addEventListener('click', function () {
    var raw = document.getElementById('contractInput').value.trim();
    if (!raw) { showToast('请先粘贴合同条款或协议文本'); return; }
    var contractType = document.getElementById('contractTypeSelect').value;
    var btn = this;
    btn.disabled = true;
    btn.innerHTML = window.CampusIcons.iconSvg('refresh', 'h-4 w-4 animate-spin') + '<span>正在端侧脱敏并扫描红线条款...</span>';

    API.scanContractRisk({ text: raw, contractType: contractType }).then(function (res) {
      btn.disabled = false;
      btn.innerHTML = window.CampusIcons.iconSvg('search', 'h-4 w-4') + '<span>AI 扫描风险红线</span>';

      var badge = document.getElementById('contractPiiBadge');
      if (res.redactedCount > 0) {
        badge.innerHTML = '<span class="inline-flex items-center gap-1">' + window.CampusIcons.iconSvg('lock', 'h-3 w-3') + '已端侧脱敏 ' + res.redactedCount + ' 处隐私</span>';
        badge.classList.remove('hidden');
      } else badge.classList.add('hidden');
      if (!res.ok) { showToast(res.error); return; }

      var d = res.data;
      lastContractReport = d;
      document.getElementById('contractEngineTag').innerHTML = res.source === 'direct'
        ? '<span class="inline-flex items-center gap-1">' + window.CampusIcons.iconSvg('bolt', 'h-3 w-3 text-clay') + '自定义接口</span>'
        : (res.source === 'remote'
          ? '<span class="inline-flex items-center gap-1">' + window.CampusIcons.iconSvg('globe', 'h-3 w-3 text-forest') + '智谱 AI</span>'
          : (res.fallbackUsed
            ? '<span class="inline-flex items-center gap-1 text-ochre">' + window.CampusIcons.iconSvg('lifebuoy', 'h-3 w-3 text-ochre') + '已切回本地数据库</span>'
            : '<span class="inline-flex items-center gap-1">' + window.CampusIcons.iconSvg('cpu', 'h-3 w-3 text-forest') + '本地数据库</span>'));

      var styleMap = {
        high: { border: 'border-brick-line bg-brick-soft', text: 'text-brick', tag: 'badge-brick', bar: 'bg-brick', icon: window.CampusIcons.dotHtml('bg-brick') },
        medium: { border: 'border-ochre-line bg-ochre-soft', text: 'text-ochre', tag: 'badge-ochre', bar: 'bg-ochre', icon: window.CampusIcons.dotHtml('bg-ochre') },
        low: { border: 'border-forest-line bg-forest-soft', text: 'text-forest', tag: 'badge-forest', bar: 'bg-forest', icon: window.CampusIcons.dotHtml('bg-forest') },
      }[d.riskLevel] || { border: 'border-line bg-tonal', text: 'text-ink', tag: 'badge-neutral', bar: 'bg-ink', icon: window.CampusIcons.iconSvg('doc', 'h-3.5 w-3.5 text-ink-muted') };

      var clausesHtml = (d.detectedClauses && d.detectedClauses.length)
        ? d.detectedClauses.map(function (c) {
            var sevCls = c.severity === 'high' ? 'badge-brick' : 'badge-ochre';
            return '<div class="rounded-xl border border-line bg-canvas p-4">' +
              '<div class="flex flex-wrap items-center justify-between gap-2">' +
                '<span class="font-semibold text-ink">' + PIIGuard.escapeHtml(c.tag) + '</span>' +
                '<span class="rounded-full px-2.5 py-0.5 text-[11px] font-medium ' + sevCls + '">' + (c.severity === 'high' ? '高危红线' : '中度隐患') + '</span>' +
              '</div>' +
              (c.snippet ? '<p class="mt-2 rounded-lg bg-tonal px-3 py-2 font-mono text-xs text-ink-muted">命中原文：' + PIIGuard.escapeHtml(c.snippet) + '</p>' : '') +
              '<p class="mt-2 leading-relaxed text-ink-muted">' + PIIGuard.escapeHtml(c.explanation) + '</p>' +
              '<div class="mt-2.5 flex flex-col gap-2.5 border-t border-line pt-2.5 sm:flex-row sm:items-start sm:justify-between">' +
                '<p class="flex-1 text-xs leading-relaxed font-medium text-ink">建议改法/应对：' + PIIGuard.escapeHtml(c.advice) + '</p>' +
                '<button type="button" data-copy-advice="' + PIIGuard.escapeHtml(c.advice) + '" class="btn-secondary btn-sm self-end shrink-0 sm:self-start">' + window.CampusIcons.iconSvg('clipboard', 'h-3.5 w-3.5') + '复制建议</button>' +
              '</div>' +
            '</div>';
          }).join('')
        : '<div class="rounded-xl bg-tonal p-4 text-ink-muted">未检测到高危违约或扣费陷阱关键词，仍请结合下方核查清单人工复核。</div>';

      var checkHtml = (d.actionChecklist || []).map(function (item) {
        return '<li>' + PIIGuard.escapeHtml(item) + '</li>';
      }).join('');

      var scoreVal = Math.max(0, Math.min(100, Number(d.score) || 0));
      var cleanContractRiskLabel = String(d.riskLabel || '').replace(/\s*\|\s*/g, ' · ').trim();
      var contractFallbackHtml = (res.fallbackUsed && res.fallbackReason)
        ? ('<div class="mb-3 flex items-start gap-2 rounded-xl border border-ochre-line bg-ochre-soft px-3.5 py-2.5 text-xs leading-relaxed text-ochre">' + window.CampusIcons.iconSvg('alertTriangle', 'mt-0.5 h-3.5 w-3.5 shrink-0 text-ochre') + '<span><strong>外部 API 调用未生效，已降级本地扫雷：</strong>' + PIIGuard.escapeHtml(res.fallbackReason) + '</span></div>')
        : '';
      var outEl = document.getElementById('contractOutput');
      outEl.innerHTML =
        contractFallbackHtml +
        '<div class="rounded-xl border ' + styleMap.border + ' p-4">' +
          '<div class="flex flex-wrap items-center justify-between gap-2">' +
            '<span class="font-editorial inline-flex items-center gap-2 text-sm font-semibold ' + styleMap.text + '">' + styleMap.icon + '<span>' + PIIGuard.escapeHtml(cleanContractRiskLabel) + '</span></span>' +
            '<span class="rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums ' + styleMap.tag + '">安全分 ' + scoreVal + '/100</span>' +
          '</div>' +
          '<div class="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-surface/90"><div class="h-full rounded-full ' + styleMap.bar + '" style="width:' + scoreVal + '%"></div></div>' +
          '<p class="mt-2.5 text-ink-muted">' + PIIGuard.escapeHtml(d.summary) + '</p>' +
        '</div>' +
        '<div class="mt-3.5 space-y-2.5">' + clausesHtml + '</div>' +
        '<div class="mt-3.5 rounded-xl bg-tonal p-4">' +
          '<p class="flex items-center gap-1.5 font-semibold text-ink">' + window.CampusIcons.iconSvg('shield', 'h-3.5 w-3.5 text-clay') + '<span>签约前避坑核查清单</span></p>' +
          '<ul class="mt-2 list-disc space-y-1 pl-4 text-ink-muted">' + checkHtml + '</ul>' +
        '</div>';

      outEl.querySelectorAll('[data-copy-advice]').forEach(function (copyBtn) {
        copyBtn.addEventListener('click', function () {
          var val = copyBtn.dataset.copyAdvice || '';
          copyTextToClipboard(val).then(function () {
            showToast('已复制修改建议条文');
          }).catch(function () {
            showToast('复制失败，请手动选中复制');
          });
        });
      });

      var cBar = document.getElementById('contractFollowupBar');
      cBar.classList.remove('hidden');
      cBar.classList.add('flex');
      revealContractReport();
      setContractSourceExpanded(true);
      triggerResultPulse(document.getElementById('contractReportCard'));
    });
  });

  document.getElementById('contractAskAiBtn').addEventListener('click', function () {
    if (!lastContractReport) return;
    var tags = (lastContractReport.detectedClauses || []).map(function (c) { return c.tag; }).join('、') || '潜在履约风险';
    enterWorkspace('knowledge', 'qa');
    handleQaQuery('我刚扫描了一份合同（场景：' + lastContractReport.contractType + '），识别出【' + tags + '】问题，请以金融助手和风险控制官的视角说明关键违约隐患，并拟定一条礼貌但坚定的条款修改沟通消息。');
  });

  // ---------- 模块 1D：RAG 知识底座与政策白名单 ----------
  var activeKbCat = '全部';
  var kbSearchKeyword = '';
  document.getElementById('kbSearchInput').addEventListener('input', function () {
    kbSearchKeyword = this.value.trim().toLowerCase();
    renderKnowledgeCards();
  });

  function renderKnowledgeCards() {
    var cats = ['全部'].concat(KB.getCategories());
    var filterBar = document.getElementById('kbFilterBar');
    filterBar.innerHTML = cats.map(function (c) {
      var act = c === activeKbCat;
      return '<button type="button" aria-pressed="' + (act ? 'true' : 'false') + '" data-kb-cat="' + PIIGuard.escapeHtml(c) + '" class="rounded-full px-3.5 py-1 text-xs transition ' +
        (act ? 'bg-pill font-semibold text-ink' : 'bg-tonal font-medium text-ink-muted hover:bg-pill/70 hover:text-ink') + '">' + PIIGuard.escapeHtml(c) + '</button>';
    }).join('');
    filterBar.querySelectorAll('[data-kb-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () { activeKbCat = btn.dataset.kbCat; renderKnowledgeCards(); });
    });

    var list = KB.ENTRIES.filter(function (item) {
      var catOk = activeKbCat === '全部' || item.category === activeKbCat;
      if (!catOk) return false;
      if (!kbSearchKeyword) return true;
      var hay = (item.title + ' ' + item.category + ' ' + item.analogy + ' ' + item.detail + ' ' + (item.keywords || []).join(' ')).toLowerCase();
      return hay.indexOf(kbSearchKeyword) !== -1;
    });

    var countEl = document.getElementById('kbCountBadge');
    if (countEl) countEl.textContent = list.length + '/' + KB.ENTRIES.length + ' 条词条';

    var grid = document.getElementById('kbCardGrid');
    if (!list.length) {
      grid.innerHTML = '<div class="col-span-full rounded-2xl border border-dashed border-line-strong p-8 text-center text-xs text-ink-muted">未检索到匹配的本地词条，可直接前往「问答与风控」向金融助手和风险控制官提问。</div>';
      return;
    }

    grid.innerHTML = list.map(function (item) {
      var badge = item.riskLevel === 'high' ? 'badge-brick' : (item.riskLevel === 'medium' ? 'badge-ochre' : 'badge-forest');
      var label = item.riskLevel === 'high' ? '高风险警示' : (item.riskLevel === 'medium' ? '中等波动' : '稳健/政策');
      return (
        '<div class="flex flex-col justify-between rounded-2xl border border-line bg-canvas p-5 transition hover:border-line-strong hover:bg-surface">' +
          '<div>' +
            '<div class="flex items-center justify-between gap-2">' +
              '<span class="text-xs font-medium text-ink-subtle">' + PIIGuard.escapeHtml(item.category) + '</span>' +
              '<span class="rounded-full px-2.5 py-0.5 text-[11px] font-medium ' + badge + '">' + label + '</span>' +
            '</div>' +
            '<p class="font-editorial mt-2.5 text-[15px] font-semibold text-ink">' + PIIGuard.escapeHtml(item.title) + '</p>' +
            '<p class="mt-2 text-[13px] leading-[1.7] text-ink-muted">' + PIIGuard.escapeHtml(item.analogy) + '</p>' +
            '<div class="mt-3 hidden space-y-1.5 rounded-xl border border-line bg-surface p-3 text-xs leading-relaxed text-ink-muted" data-kb-detail>' +
              '<p><strong class="text-ink">核心机制：</strong>' + PIIGuard.escapeHtml(item.detail) + '</p>' +
              '<p class="text-ochre"><strong>避坑警示：</strong>' + PIIGuard.escapeHtml(item.warning) + '</p>' +
              '<p class="text-[11px] text-ink-subtle">来源：' + PIIGuard.escapeHtml(item.source) + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="mt-4 flex items-center justify-between border-t border-line pt-3">' +
            '<button type="button" data-kb-toggle-detail class="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink">' + window.CampusIcons.iconSvg('book', 'h-3.5 w-3.5') + '<span>展开细节</span></button>' +
            '<button type="button" data-kb-ask="' + PIIGuard.escapeHtml(item.title) + '" class="inline-flex items-center gap-1 text-xs font-medium text-clay hover:text-clay-hover">' + window.CampusIcons.iconSvg('sparkles', 'h-3.5 w-3.5') + '<span>深度解答与风控 →</span></button>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    grid.querySelectorAll('[data-kb-toggle-detail]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var card = btn.closest('div').parentElement;
        var detailBox = card.querySelector('[data-kb-detail]');
        var hidden = detailBox.classList.toggle('hidden');
        btn.innerHTML = window.CampusIcons.iconSvg('book', 'h-3.5 w-3.5') + '<span>' + (hidden ? '展开细节' : '收起细节') + '</span>';
      });
    });

    grid.querySelectorAll('[data-kb-ask]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        enterWorkspace('knowledge', 'qa');
        handleQaQuery('请结合金融常识和风险控制要点，详细讲解「' + btn.dataset.kbAsk + '」有哪些需要注意的坑？');
      });
    });
  }

  // ---------- 模块 2：记账与预算报警 ----------
  var activeTxFilter = 'all';
  var lastAlertLevel = null;

  function openOverspendModal(metrics) {
    if (!metrics.overspendReport) return;
    var r = metrics.overspendReport;
    var topHtml = r.topItems.length
      ? '<ul class="mt-1.5 list-disc pl-4 text-ink-muted">' + r.topItems.map(function (t) {
          return '<li>' + PIIGuard.escapeHtml(t.note) + '（' + PIIGuard.escapeHtml(t.category) + ' ¥' + Number(t.amount).toFixed(0) + '）</li>';
        }).join('') + '</ul>'
      : '<p class="text-ink-subtle">暂无单项弹性消费记录。</p>';

    document.getElementById('overspendModalBody').innerHTML =
      '<p>本月已支出 <strong class="font-mono text-brick tabular-nums">¥' + metrics.spent.toFixed(0) + '</strong>，超出预算上限（¥' + metrics.limit + '）<strong class="font-mono tabular-nums">¥' + r.overspendAmount.toFixed(0) + '</strong>！</p>' +
      '<div class="rounded-2xl border border-brick-line bg-brick-soft p-4 text-ink"><p class="font-semibold text-brick">《超支原因速查表》</p><p class="mt-1">最高弹性分类：<strong>' + PIIGuard.escapeHtml(r.topElasticCategory) + '</strong>（¥' + r.topElasticAmt.toFixed(0) + '）</p>' + topHtml + '</div>' +
      '<p class="text-ink-muted">' + PIIGuard.escapeHtml(r.freezeSuggestion) + '</p>';
    openModalDialog(overspendModalEl, '#confirmOverspendModalBtn');
  }

  function closeOverspendModal() { closeModalDialog(overspendModalEl); }
  overspendModalEl.addEventListener('click', function (e) { if (e.target === overspendModalEl) closeOverspendModal(); });
  document.getElementById('closeOverspendModalBtn').addEventListener('click', closeOverspendModal);
  document.getElementById('confirmOverspendModalBtn').addEventListener('click', closeOverspendModal);

  function getQuickPresets() {
    if (!Array.isArray(store.budget.quickPresets) || !store.budget.quickPresets.length) {
      store.budget.quickPresets = getDefaultQuickPresets();
    }
    return store.budget.quickPresets;
  }

  function renderQuickLedgerUI() {
    renderEntryRecent();
    var presets = getQuickPresets();
    var selectEl = document.getElementById('qTxPreset');
    var prevId = selectEl.value;
    selectEl.innerHTML = presets.map(function (p) {
      var attrText = p.type === 'rigid' ? '刚性' : (p.isLatteFactor ? '弹性·拿铁因子' : '弹性');
      return '<option value="' + PIIGuard.escapeHtml(p.id) + '">' + PIIGuard.escapeHtml(p.label) + '（' + PIIGuard.escapeHtml(p.category) + ' · ' + attrText + '）</option>';
    }).join('');
    if (prevId && presets.some(function (p) { return p.id === prevId; })) selectEl.value = prevId;

    var chipsWrap = document.getElementById('quickPresetChips');
    function syncQuickChipHighlight() {
      var curVal = selectEl.value;
      chipsWrap.querySelectorAll('[data-qp-chip]').forEach(function (btn) {
        var on = btn.dataset.qpChip === curVal;
        btn.className = on
          ? 'rounded-full border border-clay-line bg-pill-warm px-3.5 py-1.5 text-xs font-semibold text-clay transition'
          : 'chip-pill px-3.5 py-1.5 text-xs font-medium';
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    chipsWrap.innerHTML = '';
    presets.forEach(function (p) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.dataset.qpChip = p.id;
      chip.textContent = p.label + (p.defaultAmount > 0 ? ' ¥' + p.defaultAmount : '');
      chip.addEventListener('click', function () {
        selectEl.value = p.id;
        syncQuickChipHighlight();
        var amtEl = document.getElementById('qTxAmount');
        if (p.defaultAmount > 0) amtEl.value = p.defaultAmount;
        amtEl.focus();
      });
      chipsWrap.appendChild(chip);
    });
    selectEl.onchange = syncQuickChipHighlight;
    syncQuickChipHighlight();

    var listWrap = document.getElementById('quickPresetsList');
    listWrap.innerHTML = '';
    presets.forEach(function (p) {
      var badge = document.createElement('div');
      badge.className = 'inline-flex items-center gap-1.5 rounded-full border border-line bg-tonal px-3 py-1 text-xs text-ink';
      var tagText = (p.type === 'rigid' ? '刚性' : '弹性') + (p.isLatteFactor ? '·拿铁' : '');
      badge.innerHTML =
        '<span class="font-semibold">' + PIIGuard.escapeHtml(p.label) + '</span>' +
        '<span class="text-ink-subtle">[' + PIIGuard.escapeHtml(p.category) + '/' + tagText + ']</span>' +
        (p.defaultAmount > 0 ? '<span class="font-mono text-clay tabular-nums">¥' + p.defaultAmount + '</span>' : '') +
        '<button type="button" data-del-qp="' + PIIGuard.escapeHtml(p.id) + '" class="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-ink-subtle transition hover:bg-brick-soft hover:text-brick" aria-label="删除快捷类型 ' + PIIGuard.escapeHtml(p.label) + '" title="删除此快捷类型">×</button>';
      listWrap.appendChild(badge);
    });
    listWrap.querySelectorAll('[data-del-qp]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (presets.length <= 1) { showToast('至少保留 1 个快捷消费类型'); return; }
        store.budget.quickPresets = presets.filter(function (item) { return item.id !== btn.dataset.delQp; });
        saveStore();
        renderQuickLedgerUI();
        showToast('已移除该快捷消费类型');
      });
    });
  }

  function renderSubscriptionsUI(limit) {
    var subs = Array.isArray(store.budget.subscriptions) ? store.budget.subscriptions : [];
    var activeSubs = subs.filter(function (s) { return s.active !== false; });
    var subTotal = activeSubs.reduce(function (sum, s) { return sum + (Number(s.amount) || 0); }, 0);
    document.getElementById('subActiveCount').textContent = activeSubs.length + ' 项';
    document.getElementById('subMonthlyTotal').textContent = '¥' + subTotal.toFixed(0);
    document.getElementById('subBudgetRatio').textContent = (limit > 0 ? ((subTotal / limit) * 100).toFixed(1) : '0') + '%';

    var listEl = document.getElementById('subscriptionList');
    if (!subs.length) {
      listEl.innerHTML = '<p class="rounded-2xl bg-tonal px-4 py-6 text-center text-xs text-ink-muted">暂无登记的隐形自动扣费订阅，可在上方添加会员/校园网/话费套餐</p>';
      return;
    }
    listEl.innerHTML = subs.map(function (s) {
      var isOn = s.active !== false;
      var safeDay = Math.min(31, Math.max(1, Math.floor(Number(s.billingDay) || 1)));
      return '<div class="flex flex-col gap-2 rounded-2xl border border-line px-4 py-3 text-[13px] transition sm:flex-row sm:flex-wrap sm:items-center sm:justify-between ' + (isOn ? 'bg-surface hover:bg-canvas' : 'bg-tonal/70 opacity-75') + '">' +
        '<div class="flex min-w-0 flex-wrap items-center gap-2">' +
          '<button type="button" data-toggle-sub="' + PIIGuard.escapeHtml(s.id) + '" class="inline-flex min-h-[40px] items-center rounded-full px-3 py-1 text-xs font-medium sm:min-h-0 sm:px-2.5 sm:py-0.5 ' + (isOn ? 'badge-forest' : 'badge-neutral') + '">' + (isOn ? '生效中' : '已停用') + '</button>' +
          '<span class="font-semibold text-ink">' + PIIGuard.escapeHtml(s.name) + '</span>' +
          '<span class="text-xs text-ink-subtle">每月 ' + safeDay + ' 日 · ' + PIIGuard.escapeHtml(s.category || '娱乐') + '</span>' +
        '</div>' +
        '<div class="flex items-center justify-between gap-3 border-t border-line pt-1.5 sm:justify-end sm:border-0 sm:pt-0">' +
          '<span class="font-mono font-semibold text-ink tabular-nums">¥' + Number(s.amount).toFixed(2) + '/月</span>' +
          '<div class="flex items-center gap-3">' +
            '<button type="button" data-charge-sub="' + PIIGuard.escapeHtml(s.id) + '" class="inline-flex min-h-[40px] items-center px-1.5 -my-1 text-xs font-medium text-clay hover:text-clay-hover sm:my-0 sm:min-h-0 sm:px-1">记入本月</button>' +
            '<button type="button" data-del-sub="' + PIIGuard.escapeHtml(s.id) + '" class="inline-flex min-h-[40px] items-center px-1.5 -my-1 text-xs text-ink-subtle hover:text-brick sm:my-0 sm:min-h-0 sm:px-1">删除</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('');

    listEl.querySelectorAll('[data-toggle-sub]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        subs.forEach(function (s) { if (s.id === btn.dataset.toggleSub) s.active = !(s.active !== false); });
        saveStore(); renderBudgetModule(false);
      });
    });
    listEl.querySelectorAll('[data-charge-sub]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var item = subs.filter(function (s) { return s.id === btn.dataset.chargeSub; })[0];
        if (!item) return;
        var subDate = formatLocalYMD();
        store.transactions.push({
          id: 'tx_' + Date.now(), date: subDate,
          amount: Number(item.amount) || 0, category: item.category || '娱乐',
          type: item.category === '交通' || item.category === '学习' ? 'rigid' : 'elastic',
          isLatteFactor: false, note: '[订阅] ' + item.name,
        });
        syncCurrentMonthForDate(subDate);
        saveStore(); renderBudgetModule(true);
        showToast('已将订阅「' + item.name + '」¥' + Number(item.amount).toFixed(2) + ' 记入本月支出');
      });
    });
    listEl.querySelectorAll('[data-del-sub]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        store.budget.subscriptions = subs.filter(function (s) { return s.id !== btn.dataset.delSub; });
        saveStore(); renderBudgetModule(false);
      });
    });
  }

  function renderIncomesUI() {
    var incomes = Array.isArray(store.incomes) ? store.incomes : [];
    var totalInc = incomes.reduce(function (sum, inc) { return sum + (Number(inc.amount) || 0); }, 0);
    document.getElementById('incomeMonthlyTotal').textContent = '¥' + totalInc.toLocaleString();
    var wrap = document.getElementById('incomeList');
    if (!incomes.length) {
      wrap.innerHTML = '<p class="py-2 text-xs text-ink-subtle">暂无收入记录，可在上方登记本月生活费、兼职或奖学金到账。</p>';
      return;
    }
    wrap.innerHTML = incomes.slice().reverse().map(function (inc) {
      return '<div class="bill-row flex flex-wrap items-center justify-between gap-2 px-2 py-2.5 text-xs">' +
        '<div class="min-w-0 flex-1"><span class="font-mono text-ink-subtle tabular-nums">' + PIIGuard.escapeHtml(inc.date) + '</span> · <span class="font-semibold text-ink">' + PIIGuard.escapeHtml(inc.source) + '</span>' +
        (inc.note ? ' <span class="break-words text-ink-muted">(' + PIIGuard.escapeHtml(inc.note) + ')</span>' : '') + '</div>' +
        '<div class="flex shrink-0 items-center gap-3"><span class="font-mono font-semibold text-forest tabular-nums">+¥' + Number(inc.amount).toFixed(2) + '</span>' +
        '<button type="button" data-del-inc="' + PIIGuard.escapeHtml(inc.id) + '" class="inline-flex min-h-[40px] items-center px-1.5 -my-1.5 text-ink-subtle transition hover:text-brick sm:my-0 sm:min-h-0 sm:px-0">删除</button></div>' +
      '</div>';
    }).join('');
    wrap.querySelectorAll('[data-del-inc]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        store.incomes = incomes.filter(function (inc) { return inc.id !== btn.dataset.delInc; });
        saveStore(); renderBudgetModule(false);
      });
    });
  }

  function getAvailableBudgetMonths() {
    var set = {};
    set[formatLocalYM()] = true;
    if (store.budget.currentMonth && store.budget.currentMonth !== 'all') set[store.budget.currentMonth] = true;
    (store.transactions || []).forEach(function (tx) { if (tx && tx.date && tx.date.length >= 7) set[tx.date.slice(0, 7)] = true; });
    (store.incomes || []).forEach(function (inc) { if (inc && inc.date && inc.date.length >= 7) set[inc.date.slice(0, 7)] = true; });
    return Object.keys(set).sort().reverse();
  }

  function syncBudgetMonthSelectors() {
    var cur = store.budget.currentMonth || formatLocalYM();
    var months = getAvailableBudgetMonths();
    var optionsHtml = months.map(function (m) {
      return '<option value="' + PIIGuard.escapeHtml(m) + '">' + PIIGuard.escapeHtml(m) + '</option>';
    }).join('') + '<option value="all">全部月份</option>';
    ['budgetMonthSelect', 'ledgerMonthSelect'].forEach(function (id) {
      var sel = document.getElementById(id);
      if (!sel) return;
      sel.innerHTML = optionsHtml;
      sel.value = (cur === 'all' || months.indexOf(cur) !== -1) ? cur : months[0];
    });
  }

  ['budgetMonthSelect', 'ledgerMonthSelect'].forEach(function (id) {
    var sel = document.getElementById(id);
    if (sel) sel.addEventListener('change', function () {
      store.budget.currentMonth = sel.value;
      saveStore();
      renderBudgetModule(false);
    });
  });

  var budgetAiTimer = null;
  var budgetAiSeq = 0;

  function scheduleBudgetAiDiagnosis(metrics, immediate) {
    var seq = ++budgetAiSeq;
    clearTimeout(budgetAiTimer);
    var run = function () {
      API.diagnoseConsumption({ budget: store.budget, transactions: store.transactions, metrics: metrics }).then(function (res) {
        if (seq !== budgetAiSeq || !res.ok) return;
        document.getElementById('bAiAdvice').innerHTML = '<strong class="text-ink">' + PIIGuard.escapeHtml(res.data.title) + '：</strong>' + PIIGuard.escapeHtml(res.data.summary);
      });
    };
    var cfg = API.loadConfig();
    if (immediate || cfg.mode === 'mock') run();
    else budgetAiTimer = setTimeout(run, 550);
  }

  function renderBudgetModule(triggerOverspendPopup, forceImmediateAi) {
    renderQuickLedgerUI();
    syncBudgetMonthSelectors();
    var curMonth = store.budget.currentMonth || formatLocalYM();
    var limit = Math.max(100, Number(store.budget.monthlyLimit) || 1500);
    document.getElementById('budgetLimitInput').value = limit;
    renderSubscriptionsUI(limit);
    renderIncomesUI();
    var monthDayInputEl = document.getElementById('monthDayInput');
    var monthDay = Math.min(31, Math.max(1, Number(monthDayInputEl.value) || new Date().getDate()));

    var metrics = Engines.evaluateBudgetWatcher({
      limit: limit, month: curMonth, transactions: store.transactions,
      incomes: store.incomes, subscriptions: store.budget.subscriptions, monthDay: monthDay,
    });
    if (monthDayInputEl && metrics.daysInMonth) {
      monthDayInputEl.max = String(metrics.daysInMonth);
    }
    var pct = metrics.pct.toFixed(1);
    var miniSpentEl = document.getElementById('bMiniSpent');
    var miniLimitEl = document.getElementById('bMiniLimit');
    var miniPctEl = document.getElementById('bMiniPct');
    var miniBarEl = document.getElementById('bMiniBar');
    if (miniSpentEl) miniSpentEl.textContent = '¥' + metrics.spent.toLocaleString();
    if (miniLimitEl) miniLimitEl.textContent = '¥' + limit.toLocaleString();
    if (miniPctEl) {
      miniPctEl.textContent = pct + '%';
      miniPctEl.className = 'font-mono font-semibold tabular-nums ' + (
        metrics.level === 'red' ? 'text-brick' : (metrics.level === 'orange' ? 'text-clay' : (metrics.level === 'yellow' ? 'text-ochre' : 'text-forest'))
      );
    }
    if (miniBarEl) {
      miniBarEl.style.width = Math.min(100, metrics.ratio * 100) + '%';
      miniBarEl.className = 'h-full rounded-full transition-all duration-300 ' + (
        metrics.level === 'red' ? 'bg-brick' : (metrics.level === 'orange' ? 'bg-clay' : (metrics.level === 'yellow' ? 'bg-ochre' : 'bg-forest'))
      );
    }

    document.getElementById('entryTxCount').textContent = store.transactions.length + (store.incomes ? store.incomes.length : 0);
    document.getElementById('bSpent').textContent = '¥' + metrics.spent.toLocaleString();
    document.getElementById('bLimit').textContent = '¥' + limit.toLocaleString();
    document.getElementById('bRatio').textContent = pct + '%';
    document.getElementById('bRemain').textContent = metrics.remain >= 0 ? '¥' + metrics.remain.toFixed(0) : '-¥' + Math.abs(metrics.remain).toFixed(0);
    document.getElementById('bDailySafe').textContent = '¥' + metrics.dailySafe.toFixed(1);
    var netEl = document.getElementById('bNetBalance');
    netEl.textContent = (metrics.netBalance >= 0 ? '¥' : '-¥') + Math.abs(metrics.netBalance).toFixed(0);
    netEl.className = 'mt-1 truncate whitespace-nowrap font-mono text-base font-semibold tabular-nums sm:text-lg lg:text-base xl:text-lg ' + (metrics.netBalance >= 0 ? 'text-forest' : 'text-brick');
    document.getElementById('bIncomeSubNote').textContent =
      '本月已记收入 ¥' + metrics.totalIncome.toLocaleString() +
      ' ｜ 生效隐形订阅 ' + metrics.activeSubscriptionsCount + ' 项（¥' + metrics.subscriptionMonthly.toFixed(0) + '/月，占预算 ' + metrics.subscriptionRatio.toFixed(1) + '%）';

    var bar = document.getElementById('bProgressBar'), pill = document.getElementById('bStatusPill');
    var card = document.getElementById('bAlertCard'), sheet = document.getElementById('bOverspendSheet');
    bar.style.width = Math.min(100, metrics.ratio * 100) + '%';
    updateGlobalBudgetBanner(metrics);

    if (metrics.level === 'red') {
      bar.className = 'h-full rounded-full bg-brick transition-all duration-300';
      pill.className = 'badge-brick inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold';
      pill.innerHTML = window.CampusIcons.dotHtml('bg-brick') + '<span>红色超支警报 (≥100%)</span>';
      card.className = 'mt-4 rounded-2xl border border-brick-line bg-brick-soft p-4 text-[13px] leading-relaxed text-ink';
      card.innerHTML = '<strong class="text-brick">超支锁定警示：</strong>本月已超支 ¥' + Math.abs(metrics.remain).toFixed(0) + '！非刚性消费推荐已锁定，请立即核查《超支原因速查表》。';

      var rep = metrics.overspendReport;
      sheet.innerHTML = '<p class="flex items-center gap-1.5 font-semibold text-brick">' + window.CampusIcons.iconSvg('doc', 'h-3.5 w-3.5 text-brick') + '<span>《超支原因速查表》</span></p><p class="mt-1 text-ink">主要弹性支出源：<strong>' + PIIGuard.escapeHtml(rep.topElasticCategory) + '</strong>（¥' + rep.topElasticAmt.toFixed(0) + '），全部弹性支出共 ¥' + rep.elasticSpend.toFixed(0) + '。</p><p class="mt-1 text-ink-muted">' + PIIGuard.escapeHtml(rep.freezeSuggestion) + '</p>';
      sheet.classList.remove('hidden');

      if (triggerOverspendPopup && lastAlertLevel !== 'red') openOverspendModal(metrics);
    } else {
      sheet.classList.add('hidden');
      if (metrics.level === 'orange') {
        bar.className = 'h-full rounded-full bg-clay transition-all duration-300';
        pill.className = 'inline-flex items-center gap-1.5 rounded-full border border-clay-line bg-pill-warm px-3 py-1 text-xs font-semibold text-clay';
        pill.innerHTML = window.CampusIcons.dotHtml('bg-clay') + '<span>高度预警 (≥90%)</span>';
        card.className = 'mt-4 rounded-2xl border border-clay-line bg-pill-warm p-4 text-[13px] leading-relaxed text-ink';
        card.innerHTML = '<strong class="text-clay">损失厌恶助推：</strong>剩余预算仅剩 <strong class="font-mono tabular-nums">¥' + metrics.remain.toFixed(0) + '</strong>，若今日再消费一杯 ¥25 奶茶，未来 ' + metrics.remainDays + ' 天日均餐费将被压缩至 <strong class="font-mono tabular-nums">¥' + metrics.afterTeaDailySafe.toFixed(1) + '</strong>！';
      } else if (metrics.level === 'yellow') {
        bar.className = 'h-full rounded-full bg-ochre transition-all duration-300';
        pill.className = 'badge-ochre inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold';
        pill.innerHTML = window.CampusIcons.dotHtml('bg-ochre') + '<span>温和提醒 (≥70%)</span>';
        card.className = 'mt-4 rounded-2xl border border-ochre-line bg-ochre-soft p-4 text-[13px] leading-relaxed text-ink';
        card.innerHTML = '<strong class="text-ochre">温和提示：</strong>本月预算已消耗 <span class="font-mono tabular-nums">' + pct + '%</span>，建议后续日均消费控制在 <strong class="font-mono tabular-nums">¥' + metrics.dailySafe.toFixed(1) + '</strong> 以内。';
      } else {
        bar.className = 'h-full rounded-full bg-forest transition-all duration-300';
        pill.className = 'badge-forest inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold';
        pill.innerHTML = window.CampusIcons.dotHtml('bg-forest') + '<span>状态健康 (&lt;70%)</span>';
        card.className = 'mt-4 rounded-2xl border border-forest-line bg-forest-soft p-4 text-[13px] leading-relaxed text-ink';
        card.innerHTML = '<strong class="text-forest">财务纪律良好：</strong>目前处于安全区间，剩余 ' + metrics.remainDays + ' 天日均可用额度为 <strong class="font-mono tabular-nums">¥' + metrics.dailySafe.toFixed(1) + '</strong>。';
      }
    }
    lastAlertLevel = metrics.level;

    var burnCard = document.getElementById('bBurnRateCard');
    if (metrics.burnRateAlert) {
      burnCard.innerHTML = '<span class="inline-flex items-center gap-1.5">' + window.CampusIcons.iconSvg('bolt', 'h-3.5 w-3.5 text-ochre') + '<span>消费速率过快预警：当前仅本月第 ' + metrics.monthDay + ' 天（时间进度 ' + (metrics.timeProgress * 100).toFixed(0) + '%），预算却已消耗 ' + pct + '%，谨防“前松后紧”。</span></span>';
      burnCard.classList.remove('hidden');
    } else burnCard.classList.add('hidden');

    document.getElementById('bEngel').textContent = metrics.engel.toFixed(1) + '%';
    document.getElementById('bRigidRatio').textContent = metrics.rigidPct.toFixed(0) + '% / ' + metrics.elasticPct.toFixed(0) + '%';
    document.getElementById('bLatteYear').textContent = '¥' + metrics.latteYear.toLocaleString();

    scheduleBudgetAiDiagnosis(metrics, Boolean(forceImmediateAi));

    var ct = getChartThemeColors();
    var labels = Object.keys(metrics.categoryTotals), data = Object.values(metrics.categoryTotals);
    var chartLabels = labels.length ? labels : ['暂无支出'];
    var chartData = data.length ? data : [1];
    var chartColors = data.length
      ? labels.map(function (_, idx) { return ct.palette[idx % ct.palette.length]; })
      : [ct.emptySlice];
    var chartHoverOffset = data.length ? 6 : 0;
    var legendPos = window.innerWidth < 640 ? 'bottom' : 'right';
    var isMonitorVisible = !workspaceViewEl.classList.contains('hidden') && activeWorkspaceModule === 'budget' && activeSubViews.budget === 'monitor';

    if (typeof Chart !== 'undefined') {
      if (isMonitorVisible) {
        document.getElementById('expenseChartBox').classList.remove('hidden');
        document.getElementById('expenseFallbackBox').classList.add('hidden');
        var ctx = document.getElementById('expenseChart');
        if (expenseChartInst) {
          expenseChartInst.data.labels = chartLabels;
          expenseChartInst.data.datasets[0].data = chartData;
          expenseChartInst.data.datasets[0].backgroundColor = chartColors;
          expenseChartInst.data.datasets[0].borderColor = ct.doughnutBorder;
          expenseChartInst.data.datasets[0].hoverOffset = chartHoverOffset;
          expenseChartInst.options.plugins.legend.position = legendPos;
          expenseChartInst.options.plugins.legend.labels.color = ct.tickText;
          Object.assign(expenseChartInst.options.plugins.tooltip, ct.tooltip);
          expenseChartInst.update('none');
        } else {
          expenseChartInst = new Chart(ctx, {
            type: 'doughnut',
            data: {
              labels: chartLabels,
              datasets: [{ data: chartData, backgroundColor: chartColors, borderWidth: 2, borderColor: ct.doughnutBorder, hoverOffset: chartHoverOffset }],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              cutout: '66%',
              plugins: {
                legend: { position: legendPos, labels: { boxWidth: 10, color: ct.tickText, font: { family: ct.sansFont, size: 11 } } },
                tooltip: Object.assign({}, ct.tooltip, {
                  callbacks: {
                    label: function (tooltipCtx) {
                      if (!data.length) return ' 暂无支出记录';
                      var total = tooltipCtx.dataset.data.reduce(function (a, b) { return a + (Number(b) || 0); }, 0);
                      var val = Number(tooltipCtx.parsed) || 0;
                      var share = total > 0 ? ((val / total) * 100).toFixed(1) : '0.0';
                      return ' ' + tooltipCtx.label + ': ¥' + val.toLocaleString() + ' (' + share + '%)';
                    },
                  },
                }),
              },
            },
          });
        }
      }
    } else {
      document.getElementById('expenseChartBox').classList.add('hidden');
      var fb = document.getElementById('expenseFallbackBox');
      fb.classList.remove('hidden');
      fb.innerHTML = labels.map(function (l) {
        return '<div class="flex justify-between rounded-xl bg-surface px-3 py-1.5"><span>' + PIIGuard.escapeHtml(l) + '</span><span class="font-mono font-semibold tabular-nums">¥' + metrics.categoryTotals[l].toFixed(0) + '</span></div>';
      }).join('') || '<p class="text-ink-subtle">暂无支出记录</p>';
    }

    updateWorkspaceSummaryBar(metrics);
    updateOnboardingBanner();

    var allRows = store.transactions.map(function (tx) {
      return {
        kind: 'expense', id: tx.id, date: tx.date, note: tx.note, category: tx.category,
        type: tx.type, isLatteFactor: !!tx.isLatteFactor, amount: Number(tx.amount) || 0,
      };
    }).concat((store.incomes || []).map(function (inc) {
      return {
        kind: 'income', id: inc.id, date: inc.date, note: inc.note || inc.source, category: inc.source || '收入',
        type: 'income', isLatteFactor: false, amount: Number(inc.amount) || 0,
      };
    }));

    var filtered = allRows.filter(function (row) {
      if (curMonth !== 'all' && String(row.date || '').indexOf(curMonth) !== 0) return false;
      if (activeTxFilter === 'income') return row.kind === 'income';
      if (activeTxFilter === 'rigid') return row.kind === 'expense' && row.type === 'rigid';
      if (activeTxFilter === 'elastic') return row.kind === 'expense' && row.type !== 'rigid';
      if (activeTxFilter === 'latte') return row.kind === 'expense' && !!row.isLatteFactor;
      return true;
    }).sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });

    document.getElementById('txCountLabel').textContent = (curMonth === 'all' ? '累计 ' : curMonth + ' ') + '显示 ' + filtered.length + ' / 总 ' + allRows.length + ' 笔';
    document.getElementById('txEmptyHint').classList.toggle('hidden', filtered.length > 0);
    var tbody = document.getElementById('txTableBody');
    tbody.innerHTML = '';
    filtered.forEach(function (row) {
      var tr = document.createElement('tr');
      tr.className = 'bill-row';
      var attrBadge = row.kind === 'income'
        ? '<span class="badge-forest rounded-full px-2 py-0.5 text-[11px] font-medium">收入</span>'
        : (row.type === 'rigid' ? '<span class="badge-neutral rounded-full px-2 py-0.5 text-[11px] font-medium text-ink">刚性</span>' : '<span class="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-muted">弹性</span>');
      var amtHtml = row.kind === 'income'
        ? '<span class="text-forest">+¥' + row.amount.toFixed(2) + '</span>'
        : '-¥' + row.amount.toFixed(2);
      tr.innerHTML =
        '<td class="whitespace-nowrap py-3 pr-4 font-mono text-xs text-ink-subtle tabular-nums">' + PIIGuard.escapeHtml(row.date) + '</td>' +
        '<td class="min-w-[140px] max-w-[260px] break-words py-3 pr-4 font-medium text-ink">' + PIIGuard.escapeHtml(row.note) + (row.isLatteFactor ? ' <span class="badge-ochre ml-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px]">拿铁因子</span>' : '') + '</td>' +
        '<td class="whitespace-nowrap py-3 pr-4"><span class="rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-ink-muted">' + PIIGuard.escapeHtml(row.category) + '</span></td>' +
        '<td class="whitespace-nowrap py-3 pr-4">' + attrBadge + '</td>' +
        '<td class="whitespace-nowrap py-3 pr-4 text-right font-mono font-semibold text-ink tabular-nums">' + amtHtml + '</td>' +
        '<td class="whitespace-nowrap py-3 text-right"><button type="button" data-del-kind="' + row.kind + '" data-del-row="' + PIIGuard.escapeHtml(row.id) + '" class="inline-flex min-h-[40px] items-center justify-end px-2 -my-2 -mr-2 text-xs text-ink-subtle transition hover:text-brick sm:my-0 sm:mr-0 sm:min-h-0 sm:px-0">删除</button></td>';
      tbody.appendChild(tr);
    });
    tbody.querySelectorAll('[data-del-row]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.delKind === 'income') {
          store.incomes = (store.incomes || []).filter(function (i) { return i.id !== btn.dataset.delRow; });
        } else {
          store.transactions = store.transactions.filter(function (t) { return t.id !== btn.dataset.delRow; });
        }
        saveStore();
        renderBudgetModule(false);
      });
    });
  }

  document.getElementById('quickLedgerForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var presets = getQuickPresets();
    var presetId = document.getElementById('qTxPreset').value;
    var preset = presets.filter(function (p) { return p.id === presetId; })[0] || presets[0];
    var amt = parseFloat(document.getElementById('qTxAmount').value);
    if (!(amt > 0)) { showToast('请输入有效消费金额'); document.getElementById('qTxAmount').focus(); return; }
    var noteVal = document.getElementById('qTxNote').value.trim();
    var txDate = formatLocalYMD();
    store.transactions.push({
      id: 'tx_' + Date.now(),
      date: txDate,
      amount: amt,
      category: preset.category,
      type: preset.type,
      isLatteFactor: !!preset.isLatteFactor,
      note: noteVal || preset.label,
    });
    syncCurrentMonthForDate(txDate);
    saveStore();
    document.getElementById('qTxAmount').value = '';
    document.getElementById('qTxNote').value = '';
    renderBudgetModule(true);
    showToast('已快捷记账「' + preset.label + '」¥' + amt.toFixed(2));
  });

  function setEntryMode(mode) {
    var map = {
      quick: { btn: 'entryModeQuickBtn', panel: 'entryPanelQuick' },
      nl: { btn: 'entryModeNlBtn', panel: 'entryPanelNl' },
      manual: { btn: 'entryModeManualBtn', panel: 'entryPanelManual' },
      income: { btn: 'entryModeIncomeBtn', panel: 'entryPanelIncome' },
    };
    if (!map[mode]) mode = 'quick';
    Object.keys(map).forEach(function (k) {
      var isAct = k === mode;
      document.getElementById(map[k].panel).classList.toggle('hidden', !isAct);
      var tabBtn = document.getElementById(map[k].btn);
      tabBtn.className = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3.5 py-1.5 ' +
        (isAct ? (k === 'income' ? 'bg-forest font-semibold text-white shadow-sm' : 'bg-surface font-semibold text-ink shadow-sm') : 'text-ink-muted hover:text-ink');
      tabBtn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    var incomeIconEl = document.getElementById('entryModeIncomeIcon');
    if (incomeIconEl) {
      incomeIconEl.setAttribute('class', 'h-3.5 w-3.5 ' + (mode === 'income' ? 'text-white' : 'text-forest'));
    }
    var focusMap = { quick: 'qTxAmount', nl: 'nlLedgerInput', manual: 'mTxAmount', income: 'qiAmount' };
    var fEl = document.getElementById(focusMap[mode]);
    if (fEl && window.innerWidth >= 768) setTimeout(function () { fEl.focus(); }, 60);
  }
  document.getElementById('entryModeQuickBtn').addEventListener('click', function () { setEntryMode('quick'); });
  document.getElementById('entryModeNlBtn').addEventListener('click', function () { setEntryMode('nl'); });
  document.getElementById('entryModeManualBtn').addEventListener('click', function () { setEntryMode('manual'); });
  document.getElementById('entryModeIncomeBtn').addEventListener('click', function () { setEntryMode('income'); });

  var qiSelectedSource = '生活费';
  document.getElementById('qiDate').value = formatLocalYMD();
  document.querySelectorAll('.qi-source-chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      qiSelectedSource = chip.dataset.qiSource;
      document.querySelectorAll('.qi-source-chip').forEach(function (c) {
        var on = c === chip;
        c.className = 'qi-source-chip inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-xs ' +
          (on ? 'border-forest-line bg-forest-soft font-semibold text-forest' : 'border-line bg-surface font-medium text-ink-muted hover:text-ink');
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
  });
  document.getElementById('quickIncomeForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var amtEl = document.getElementById('qiAmount');
    var amt = parseFloat(amtEl.value);
    if (!(amt > 0)) { showToast('请输入有效收入金额'); amtEl.focus(); return; }
    var note = document.getElementById('qiNote').value.trim();
    var incDate = document.getElementById('qiDate').value || formatLocalYMD();
    if (!Array.isArray(store.incomes)) store.incomes = [];
    store.incomes.push({
      id: 'inc_' + Date.now(),
      date: incDate,
      source: qiSelectedSource, amount: amt, note: note || qiSelectedSource,
    });
    syncCurrentMonthForDate(incDate);
    saveStore();
    amtEl.value = '';
    document.getElementById('qiNote').value = '';
    renderBudgetModule(false);
    showToast('已记入收入「' + qiSelectedSource + '」+¥' + amt.toFixed(2));
  });

  function extractIdTs(id) {
    var m = String(id || '').match(/\d{10,}/);
    return m ? Number(m[0]) : 0;
  }

  function renderEntryRecent() {
    var wrap = document.getElementById('entryRecentList');
    if (!wrap) return;
    var rows = [];
    (store.transactions || []).forEach(function (t, i) { rows.push({ kind: 'tx', item: t, order: i }); });
    (store.incomes || []).forEach(function (inc, i) { rows.push({ kind: 'inc', item: inc, order: i }); });
    rows.sort(function (a, b) {
      var ta = extractIdTs(a.item.id), tb = extractIdTs(b.item.id);
      if (tb !== ta) return tb - ta;
      return String(b.item.date || '').localeCompare(String(a.item.date || '')) || (b.order - a.order);
    });
    rows = rows.slice(0, 4);
    if (!rows.length) {
      wrap.innerHTML = '<p class="rounded-xl bg-tonal px-3 py-3 text-center text-xs text-ink-subtle">还没有记录，记下第一笔吧</p>';
      return;
    }
    wrap.innerHTML = rows.map(function (r) {
      var it = r.item;
      var isInc = r.kind === 'inc';
      var title = isInc ? (it.note || it.source) : (it.note || it.category);
      var tag = isInc ? it.source : it.category;
      return '<div class="bill-row flex items-center justify-between gap-2 px-2 py-2.5 text-xs">' +
        '<div class="flex min-w-0 items-center gap-2">' +
          '<span class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ' + (isInc ? 'badge-forest' : 'bg-tonal text-ink-muted') + '">' + PIIGuard.escapeHtml(tag || '') + '</span>' +
          '<span class="truncate font-medium text-ink">' + PIIGuard.escapeHtml(title || '') + '</span>' +
          '<span class="hidden shrink-0 font-mono text-[11px] text-ink-subtle tabular-nums sm:inline">' + PIIGuard.escapeHtml(it.date || '') + '</span>' +
        '</div>' +
        '<div class="flex shrink-0 items-center gap-3">' +
          '<span class="font-mono font-semibold tabular-nums ' + (isInc ? 'text-forest' : 'text-ink') + '">' + (isInc ? '+' : '-') + '¥' + Number(it.amount || 0).toFixed(2) + '</span>' +
          '<button type="button" data-undo-kind="' + r.kind + '" data-undo-id="' + PIIGuard.escapeHtml(it.id) + '" class="text-xs font-medium text-ink-subtle hover:text-brick">撤销</button>' +
        '</div>' +
      '</div>';
    }).join('');
    wrap.querySelectorAll('[data-undo-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.undoId;
        if (btn.dataset.undoKind === 'inc') store.incomes = (store.incomes || []).filter(function (x) { return x.id !== id; });
        else store.transactions = (store.transactions || []).filter(function (x) { return x.id !== id; });
        saveStore(); renderBudgetModule(false);
        showToast('已撤销该笔记录');
      });
    });
  }

  document.getElementById('addQuickPresetForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var label = document.getElementById('qpLabelInput').value.trim();
    if (!label) { showToast('请输入快捷类型名称'); return; }
    var category = document.getElementById('qpCategoryInput').value;
    var type = document.getElementById('qpTypeInput').value;
    var defaultAmt = parseFloat(document.getElementById('qpAmountInput').value);
    var isLatte = document.getElementById('qpLatteInput').checked;
    var newPreset = {
      id: 'qp_' + Date.now(),
      label: label,
      category: category,
      type: type,
      isLatteFactor: isLatte,
      defaultAmount: defaultAmt > 0 ? defaultAmt : 0,
    };
    var presets = getQuickPresets();
    presets.push(newPreset);
    store.budget.quickPresets = presets;
    saveStore();
    document.getElementById('qpLabelInput').value = '';
    document.getElementById('qpAmountInput').value = '';
    document.getElementById('qpLatteInput').checked = false;
    renderQuickLedgerUI();
    document.getElementById('qTxPreset').value = newPreset.id;
    showToast('已添加快捷类型「' + label + '」');
  });

  document.getElementById('resetQuickPresetsBtn').addEventListener('click', function () {
    store.budget.quickPresets = getDefaultQuickPresets();
    saveStore();
    renderQuickLedgerUI();
    showToast('已恢复默认快捷消费类型');
  });

  document.getElementById('nlLedgerForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var input = document.getElementById('nlLedgerInput'), sentence = input.value.trim();
    if (!sentence) return;
    var nlDate = formatLocalYMD();
    API.parseNaturalLedger({ sentence: sentence, date: nlDate }).then(function (res) {
      var items = res.ok && res.data && res.data.items ? res.data.items : [];
      if (!items.length) { showToast('未识别到金额，请尝试如“食堂吃饭 18 元”'); return; }
      store.transactions.push.apply(store.transactions, items);
      syncCurrentMonthForDate((items[0] && items[0].date) || nlDate);
      saveStore(); input.value = ''; renderBudgetModule(true);
      showToast('已智能入账 ' + items.length + ' 笔消费');
    });
  });

  document.getElementById('mTxDate').value = formatLocalYMD();
  document.getElementById('manualLedgerForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var amt = parseFloat(document.getElementById('mTxAmount').value);
    if (!(amt > 0)) { showToast('请输入有效支出金额'); return; }
    var cat = document.getElementById('mTxCategory').value;
    var mDate = document.getElementById('mTxDate').value || formatLocalYMD();
    store.transactions.push({
      id: 'tx_' + Date.now(), date: mDate,
      amount: amt, category: cat, type: document.getElementById('mTxType').value,
      isLatteFactor: document.getElementById('mTxLatte').checked, note: document.getElementById('mTxNote').value.trim() || cat,
    });
    syncCurrentMonthForDate(mDate);
    saveStore();
    document.getElementById('mTxAmount').value = ''; document.getElementById('mTxNote').value = ''; document.getElementById('mTxLatte').checked = false;
    renderBudgetModule(true);
    showToast('已记录支出 ¥' + amt.toFixed(2));
  });

  document.querySelectorAll('.tx-filter-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeTxFilter = btn.dataset.txFilter;
      document.querySelectorAll('.tx-filter-btn').forEach(function (b) {
        var active = b.dataset.txFilter === activeTxFilter;
        b.className = 'tx-filter-btn rounded-full px-3 py-1.5 ' + (active ? 'bg-pill font-semibold text-ink' : 'bg-tonal font-medium text-ink-muted hover:text-ink');
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      renderBudgetModule(false);
    });
  });

  document.getElementById('refreshBudgetAiBtn').addEventListener('click', function () { renderBudgetModule(false, true); showToast('已更新《下月预算优化建议书》'); });
  document.getElementById('budgetLimitInput').addEventListener('input', function (e) { store.budget.monthlyLimit = Math.max(100, Number(e.target.value) || 1500); saveStore(); renderBudgetModule(false); });
  document.getElementById('monthDayInput').addEventListener('input', function () { renderBudgetModule(false); });

  document.getElementById('addSubForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = document.getElementById('subNameInput').value.trim();
    var amt = parseFloat(document.getElementById('subAmountInput').value);
    if (!name || !(amt > 0)) { showToast('请输入订阅名称与有效月费金额'); return; }
    var day = Math.min(31, Math.max(1, Math.floor(Number(document.getElementById('subDayInput').value) || 1)));
    var cat = document.getElementById('subCatInput').value;
    if (!Array.isArray(store.budget.subscriptions)) store.budget.subscriptions = [];
    store.budget.subscriptions.push({ id: 'sub_' + Date.now(), name: name, amount: amt, billingDay: day, category: cat, active: true });
    saveStore();
    document.getElementById('subNameInput').value = '';
    document.getElementById('subAmountInput').value = '';
    renderBudgetModule(false);
    showToast('已添加隐形订阅「' + name + '」¥' + amt.toFixed(2) + '/月');
  });

  document.getElementById('chargeAllSubsBtn').addEventListener('click', function () {
    var subs = (store.budget.subscriptions || []).filter(function (s) { return s.active !== false; });
    if (!subs.length) { showToast('当前没有生效中的订阅项目'); return; }
    var today = formatLocalYMD();
    var ts = Date.now();
    subs.forEach(function (item, idx) {
      store.transactions.push({
        id: 'tx_' + ts + '_sub_' + idx, date: today, amount: Number(item.amount) || 0,
        category: item.category || '娱乐', type: item.category === '交通' || item.category === '学习' ? 'rigid' : 'elastic',
        isLatteFactor: false, note: '[订阅] ' + item.name,
      });
    });
    syncCurrentMonthForDate(today);
    saveStore(); renderBudgetModule(true);
    showToast('已将 ' + subs.length + ' 项生效订阅记入本月支出');
  });

  document.getElementById('incomeForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var source = document.getElementById('incomeSourceInput').value;
    var amt = parseFloat(document.getElementById('incomeAmountInput').value);
    var note = document.getElementById('incomeNoteInput').value.trim();
    if (!(amt > 0)) { showToast('请输入有效收入金额'); return; }
    if (!Array.isArray(store.incomes)) store.incomes = [];
    var incD = formatLocalYMD();
    store.incomes.push({
      id: 'inc_' + Date.now(), date: incD,
      source: source, amount: amt, note: note || source,
    });
    syncCurrentMonthForDate(incD);
    saveStore();
    document.getElementById('incomeAmountInput').value = '';
    document.getElementById('incomeNoteInput').value = '';
    renderBudgetModule(false);
    showToast('已记入收入「' + source + '」+¥' + amt.toFixed(2));
  });

  function buildExportRows() {
    var rows = [];
    store.transactions.forEach(function (tx) {
      rows.push({
        date: tx.date || '', kind: '支出', note: tx.note || '', category: tx.category || '',
        attr: tx.type === 'rigid' ? '刚性支出' : '弹性支出', latte: tx.isLatteFactor ? '是' : '否',
        amount: Number(tx.amount) || 0,
      });
    });
    (store.incomes || []).forEach(function (inc) {
      rows.push({
        date: inc.date || '', kind: '收入', note: inc.note || inc.source || '', category: inc.source || '收入',
        attr: '收入到账', latte: '否', amount: Number(inc.amount) || 0,
      });
    });
    rows.sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); });
    return rows;
  }

  function neutralizeSpreadsheetFormula(v) {
    var s = String(v === undefined || v === null ? '' : v);
    return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  }

  document.getElementById('exportCsvBtn').addEventListener('click', function () {
    var rows = buildExportRows();
    if (!rows.length) { showToast('暂无可导出的收支流水'); return; }
    var escCsv = function (v, isText) {
      var s = isText ? neutralizeSpreadsheetFormula(v) : String(v === undefined || v === null ? '' : v);
      if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    var header = ['日期', '收支类型', '名称/备注', '分类', '消费属性', '拿铁因子', '金额(元)'];
    var lines = [header.join(',')].concat(rows.map(function (r) {
      return [
        escCsv(r.date, true),
        escCsv(r.kind, true),
        escCsv(r.note, true),
        escCsv(r.category, true),
        escCsv(r.attr, true),
        escCsv(r.latte, true),
        escCsv(r.amount.toFixed(2), false),
      ].join(',');
    }));
    var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'campus_ledger_' + formatLocalYMD() + '.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出 CSV 收支流水（含 UTF-8 编码防乱码）');
  });

  document.getElementById('exportExcelBtn').addEventListener('click', function () {
    var rows = buildExportRows();
    if (!rows.length) { showToast('暂无可导出的收支流水'); return; }
    var escXml = function (v) {
      return neutralizeSpreadsheetFormula(v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var headerCells = ['日期', '收支类型', '名称/备注', '分类', '消费属性', '拿铁因子', '金额(元)'].map(function (h) {
      return '<Cell ss:StyleID="hdr"><Data ss:Type="String">' + escXml(h) + '</Data></Cell>';
    }).join('');
    var dataRowsXml = rows.map(function (r) {
      return '<Row>' +
        '<Cell><Data ss:Type="String">' + escXml(r.date) + '</Data></Cell>' +
        '<Cell><Data ss:Type="String">' + escXml(r.kind) + '</Data></Cell>' +
        '<Cell><Data ss:Type="String">' + escXml(r.note) + '</Data></Cell>' +
        '<Cell><Data ss:Type="String">' + escXml(r.category) + '</Data></Cell>' +
        '<Cell><Data ss:Type="String">' + escXml(r.attr) + '</Data></Cell>' +
        '<Cell><Data ss:Type="String">' + escXml(r.latte) + '</Data></Cell>' +
        '<Cell><Data ss:Type="Number">' + r.amount.toFixed(2) + '</Data></Cell>' +
      '</Row>';
    }).join('');
    var xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<?mso-application progid="Excel.Sheet"?>\n' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n' +
      '  <Styles><Style ss:ID="hdr"><Font ss:Bold="1"/><Interior ss:Color="#F3F1EA" ss:Pattern="Solid"/></Style></Styles>\n' +
      '  <Worksheet ss:Name="收支流水明细"><Table>' +
      '<Row>' + headerCells + '</Row>' + dataRowsXml +
      '</Table></Worksheet></Workbook>';
    var blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'campus_ledger_' + formatLocalYMD() + '.xls';
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出 Excel (.xls) 收支明细表');
  });

  // ---------- 模块 3：多目标存钱挑战 ----------
  var lastMilestonePct = 0;

  function getActiveSavingGoal() {
    if (!Array.isArray(store.savingGoals) || !store.savingGoals.length) {
      store.savingGoals = [getDefaultSavingGoal(1)];
      store.activeSavingGoalId = store.savingGoals[0].id;
    }
    var found = store.savingGoals.filter(function (g) { return g.id === store.activeSavingGoalId; })[0];
    if (!found) {
      found = store.savingGoals[0];
      store.activeSavingGoalId = found.id;
    }
    return found;
  }

  function renderSavingsGoalTabs() {
    var wrap = document.getElementById('savingsGoalTabs');
    var active = getActiveSavingGoal();
    wrap.innerHTML = store.savingGoals.map(function (g) {
      var isAct = g.id === active.id;
      var sum = Engines.evaluateSavingsChallenge(g);
      return '<button type="button" data-sel-goal="' + PIIGuard.escapeHtml(g.id) + '" class="rounded-full px-3.5 py-1.5 text-xs transition ' +
        (isAct ? 'bg-ink font-semibold text-canvas' : 'bg-tonal font-medium text-ink-muted hover:bg-pill hover:text-ink') + '">' +
        PIIGuard.escapeHtml(g.goalName || '未命名目标') + ' <span class="ml-1 font-mono tabular-nums opacity-80">' + sum.pct.toFixed(0) + '%</span></button>';
    }).join('');
    wrap.querySelectorAll('[data-sel-goal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        store.activeSavingGoalId = btn.dataset.selGoal;
        lastMilestonePct = 0;
        saveStore(); renderSavingsModule();
      });
    });
  }

  var saveGridFilter = 'all';
  var savingsAiTimer = null;
  var savingsAiSeq = 0;

  function renderSavingsModule() {
    renderSavingsGoalTabs();
    var sc = getActiveSavingGoal();
    var summary = Engines.evaluateSavingsChallenge(sc);

    document.getElementById('saveGoalNameInput').value = sc.goalName || '心愿储蓄基金';
    document.getElementById('saveUnitTypeSelect').value = summary.unitType;
    document.getElementById('savePeriodsInput').value = summary.periods;
    document.getElementById('saveModeSelect').value = summary.mode;
    document.getElementById('saveCustomUnitInput').value = sc.customStart !== undefined ? sc.customStart : 50;
    document.getElementById('saveCustomStartInput').value = sc.customStart !== undefined ? sc.customStart : 10;
    document.getElementById('saveCustomStepInput').value = sc.customStep !== undefined ? sc.customStep : 2;
    document.getElementById('freeUnitWrap').classList.toggle('hidden', summary.mode !== 'free');
    document.getElementById('customModeWrap').classList.toggle('hidden', summary.mode !== 'custom');
    document.getElementById('deleteSavingsGoalBtn').classList.toggle('hidden', store.savingGoals.length <= 1);
    document.getElementById('saveConfigPreview').textContent =
      '预计共 ' + summary.periods + ' ' + summary.unitLabel + '，全部打卡累计可攒下：¥' + summary.targetTotal.toLocaleString();

    document.getElementById('saveGoalLabel').textContent = summary.goalName + '（按' + summary.unitLabel + ' · 共' + summary.periods + summary.unitLabel + '）';
    document.getElementById('saveUnitLabel1').textContent = summary.unitLabel;
    document.getElementById('saveUnitLabel2').textContent = summary.unitLabel;
    document.getElementById('saveTotalPeriods').textContent = summary.periods;
    document.getElementById('saveGridTitle').textContent = summary.periods + ' ' + summary.unitLabel + '热力打卡矩阵';
    document.getElementById('checkNextWeekBtn').textContent = '打卡下一' + summary.unitLabel + ' +1';

    var grid = document.getElementById('fullSavingsGrid');
    grid.innerHTML = '';
    var gridItems = saveGridFilter === 'todo' ? summary.items.filter(function (it) { return !it.checked; }) : summary.items;
    if (!gridItems.length) {
      grid.innerHTML = '<p class="col-span-full flex items-center justify-center gap-2 rounded-2xl bg-forest-soft py-8 text-center text-xs font-semibold text-forest">' + window.CampusIcons.iconSvg('trophy', 'h-4 w-4 text-forest') + '<span>全部打卡完成！</span></p>';
    }
    var minAmt = summary.items.length ? summary.items[0].amount : 0;
    var maxAmt = minAmt;
    summary.items.forEach(function (it) {
      if (it.amount < minAmt) minAmt = it.amount;
      if (it.amount > maxAmt) maxAmt = it.amount;
    });
    gridItems.forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', item.checked ? 'true' : 'false');
      btn.setAttribute('aria-label', '第 ' + item.index + ' ' + summary.unitLabel + ' ¥' + item.amount + (item.checked ? '，已打卡' : '，未打卡'));
      var tileStateCls = 'week-tile-todo';
      if (item.checked) {
        var ratio = maxAmt > minAmt
          ? (item.amount - minAmt) / (maxAmt - minAmt)
          : (summary.periods > 1 ? (item.index - 1) / (summary.periods - 1) : 1);
        if (ratio < 0.30) tileStateCls = 'week-tile-step-1';
        else if (ratio < 0.62) tileStateCls = 'week-tile-step-2';
        else if (ratio < 0.86) tileStateCls = 'week-tile-step-3';
        else tileStateCls = 'week-tile-step-4';
      }
      btn.className = 'week-tile ' + tileStateCls + ' flex min-h-[48px] flex-col items-center justify-center py-2.5 text-[11px] font-mono tabular-nums';
      btn.innerHTML = '<span class="text-[10px] ' + (item.checked ? 'opacity-90' : 'text-ink-subtle') + '">' + summary.shortPrefix + item.index + '</span><span class="mt-0.5 font-semibold">¥' + item.amount + '</span>';
      btn.addEventListener('click', function () {
        var arr = Array.isArray(sc.checkedPeriods) ? sc.checkedPeriods : [];
        var set = new Set(arr);
        if (set.has(item.index)) set.delete(item.index); else set.add(item.index);
        sc.checkedPeriods = Array.from(set).sort(function (a, b) { return a - b; });
        saveStore(); renderSavingsModule();
      });
      grid.appendChild(btn);
    });

    document.getElementById('saveCurrentTotal').textContent = '¥' + summary.currentTotal.toLocaleString();
    document.getElementById('saveTargetTotal').textContent = '¥' + summary.targetTotal.toLocaleString();
    document.getElementById('saveWeeksCount').textContent = summary.checkedCount;
    document.getElementById('saveStreakCount').textContent = summary.longestStreak;
    document.getElementById('saveWeeklyNeed').textContent = '¥' + summary.perPeriodNeeded.toFixed(0);
    var waveFillEl = document.getElementById('waveFill');
    if (waveFillEl) {
      waveFillEl.style.height = summary.pct.toFixed(1) + '%';
      waveFillEl.classList.toggle('opacity-0', summary.pct <= 0);
    }

    var pctTextEl = document.getElementById('savePctText');
    var pctSubEl = document.getElementById('savePctSubLabel');
    var isHalfOrAbove = summary.pct >= 50;
    if (pctTextEl) {
      pctTextEl.textContent = summary.pct.toFixed(0) + '%';
      pctTextEl.className = 'font-mono text-lg font-bold tabular-nums transition-colors ' +
        (isHalfOrAbove
          ? (summary.pct < 72 ? 'rounded-full bg-forest px-2 text-white' : 'text-white')
          : (summary.pct >= 30 ? 'rounded-full bg-tonal/90 px-2 text-ink' : 'text-ink'));
    }
    if (pctSubEl) {
      pctSubEl.className = 'text-[11px] font-medium transition-colors ' +
        (isHalfOrAbove
          ? 'text-white'
          : (summary.pct >= 18 ? 'rounded-full bg-tonal/90 px-1.5 text-ink-muted' : 'text-ink-muted'));
    }

    document.getElementById('milestoneBadges').innerHTML = summary.milestones.map(function (m) {
      return '<div class="rounded-xl border px-2.5 py-2 ' + (m.unlocked ? 'border-forest-line bg-forest-soft font-semibold text-forest' : 'border-transparent bg-tonal text-ink-subtle') + '">' +
        (m.unlocked ? window.CampusIcons.iconSvg('medal', 'mx-auto h-4 w-4 text-forest') : window.CampusIcons.iconSvg('lock', 'mx-auto h-4 w-4 text-ink-subtle')) +
        '<div class="mt-0.5 tabular-nums">' + m.label + '</div></div>';
    }).join('');

    var currentTier = Math.floor(summary.pct / 25) * 25;
    if (currentTier > lastMilestonePct && lastMilestonePct > 0) showToast('恭喜解锁 ' + currentTier + '% 储蓄里程碑勋章！');
    lastMilestonePct = currentTier;

    function runSavingsPraise() {
      var seq = ++savingsAiSeq;
      API.encourageSavings({ savingChallenge: sc, summary: summary }).then(function (res) {
        if (seq !== savingsAiSeq || !res.ok) return;
        document.getElementById('saveAiPraise').innerHTML =
          '<span class="inline-flex items-center gap-1.5">' + window.CampusIcons.iconSvg('sparkles', 'h-3.5 w-3.5 shrink-0 text-clay') +
          '<span>' + PIIGuard.escapeHtml(res.data.message) + '</span></span>';
      });
    }
    clearTimeout(savingsAiTimer);
    if (API.loadConfig().mode === 'mock') runSavingsPraise();
    else savingsAiTimer = setTimeout(runSavingsPraise, 550);
    updateWorkspaceSummaryBar();
  }

  document.getElementById('newSavingsGoalBtn').addEventListener('click', function () {
    var idx = store.savingGoals.length + 1;
    var g = getDefaultSavingGoal(idx);
    g.id = 'goal_' + Date.now();
    g.goalName = '心愿目标 ' + idx;
    store.savingGoals.push(g);
    store.activeSavingGoalId = g.id;
    lastMilestonePct = 0;
    saveStore(); renderSavingsModule();
    enterWorkspace('savings', 'config');
    showToast('已创建新储蓄目标，可自由选择天/周/月周期与模式');
  });

  function setSaveGridFilter(mode) {
    saveGridFilter = mode;
    var allBtn = document.getElementById('saveGridFilterAll');
    var todoBtn = document.getElementById('saveGridFilterTodo');
    allBtn.className = 'rounded-full px-3 py-1 transition ' + (mode === 'all' ? 'bg-surface font-semibold text-ink shadow-sm' : 'text-ink-muted hover:text-ink');
    allBtn.setAttribute('aria-pressed', mode === 'all' ? 'true' : 'false');
    todoBtn.className = 'rounded-full px-3 py-1 transition ' + (mode === 'todo' ? 'bg-surface font-semibold text-ink shadow-sm' : 'text-ink-muted hover:text-ink');
    todoBtn.setAttribute('aria-pressed', mode === 'todo' ? 'true' : 'false');
    renderSavingsModule();
  }
  document.getElementById('saveGridFilterAll').addEventListener('click', function () { setSaveGridFilter('all'); });
  document.getElementById('saveGridFilterTodo').addEventListener('click', function () { setSaveGridFilter('todo'); });

  document.getElementById('deleteSavingsGoalBtn').addEventListener('click', function () {
    if (store.savingGoals.length <= 1) { showToast('至少保留 1 个储蓄目标'); return; }
    if (!confirmArm(this, '再点一次确认删除')) return;
    var cur = getActiveSavingGoal();
    store.savingGoals = store.savingGoals.filter(function (g) { return g.id !== cur.id; });
    store.activeSavingGoalId = store.savingGoals[0].id;
    lastMilestonePct = 0;
    saveStore(); renderSavingsModule();
    enterWorkspace('savings', 'grid');
    showToast('已删除目标「' + cur.goalName + '」');
  });

  document.getElementById('saveGoalNameInput').addEventListener('input', function (e) {
    var sc = getActiveSavingGoal();
    sc.goalName = e.target.value;
    saveStore(); renderSavingsGoalTabs();
    document.getElementById('saveGoalLabel').textContent = (e.target.value || '心愿储蓄基金');
  });
  document.getElementById('saveUnitTypeSelect').addEventListener('change', function (e) {
    var sc = getActiveSavingGoal();
    sc.unitType = e.target.value;
    sc.periods = e.target.value === 'day' ? 30 : e.target.value === 'month' ? 12 : 52;
    saveStore(); renderSavingsModule();
  });
  document.getElementById('savePeriodsInput').addEventListener('input', function (e) {
    var sc = getActiveSavingGoal();
    sc.periods = Math.max(1, Math.min(365, Math.floor(Number(e.target.value) || 12)));
    saveStore(); renderSavingsModule();
  });
  document.getElementById('saveModeSelect').addEventListener('change', function (e) {
    var sc = getActiveSavingGoal();
    sc.mode = e.target.value;
    saveStore(); renderSavingsModule();
  });
  document.getElementById('saveCustomUnitInput').addEventListener('input', function (e) {
    var sc = getActiveSavingGoal();
    sc.customStart = Math.max(1, Number(e.target.value) || 50);
    saveStore(); renderSavingsModule();
  });
  document.getElementById('saveCustomStartInput').addEventListener('input', function (e) {
    var sc = getActiveSavingGoal();
    sc.customStart = Math.max(1, Number(e.target.value) || 10);
    saveStore(); renderSavingsModule();
  });
  document.getElementById('saveCustomStepInput').addEventListener('input', function (e) {
    var sc = getActiveSavingGoal();
    var v = Number(e.target.value);
    sc.customStep = isFinite(v) ? v : 0;
    saveStore(); renderSavingsModule();
  });
  document.getElementById('checkNextWeekBtn').addEventListener('click', function () {
    var sc = getActiveSavingGoal();
    var summary = Engines.evaluateSavingsChallenge(sc);
    var set = new Set(sc.checkedPeriods || []);
    for (var p = 1; p <= summary.periods; p++) {
      if (!set.has(p)) {
        set.add(p);
        sc.checkedPeriods = Array.from(set).sort(function (a, b) { return a - b; });
        saveStore(); renderSavingsModule();
        showToast('已点亮第 ' + p + ' ' + summary.unitLabel + '储蓄打卡！');
        return;
      }
    }
    showToast('「' + summary.goalName + '」全部 ' + summary.periods + ' ' + summary.unitLabel + '已打卡完成！');
  });

  // ---------- 模块 4：资产负债体检 ----------
  var bsWizStep = 1;
  var WIZ_TITLES = ['第 1 / 5 步：流动资产盘点', '第 2 / 5 步：可变现资产盘点', '第 3 / 5 步：短期消费负债盘点', '第 4 / 5 步：长期政策性负债', '第 5 / 5 步：体检结论与建议'];

  function syncWizardFromStore(forceSplit) {
    var bs = store.balanceSheet;
    if (!bs.details || typeof bs.details !== 'object') bs.details = splitBalanceDetails(bs);
    var d = bs.details;
    var liqSum = (Number(d.wechat) || 0) + (Number(d.alipay) || 0) + (Number(d.bank) || 0);
    var realSum = (Number(d.device) || 0) + (Number(d.books) || 0);
    var shortSum = (Number(d.huabei) || 0) + (Number(d.baitiao) || 0);
    if (forceSplit || Math.abs(liqSum - (Number(bs.liquidAssets) || 0)) > 0.01 ||
        Math.abs(realSum - (Number(bs.realizableAssets) || 0)) > 0.01 ||
        Math.abs(shortSum - (Number(bs.shortTermDebt) || 0)) > 0.01) {
      d = splitBalanceDetails(bs);
      bs.details = d;
    }
    document.getElementById('wWechat').value = d.wechat || 0;
    document.getElementById('wAlipay').value = d.alipay || 0;
    document.getElementById('wBank').value = d.bank || 0;
    document.getElementById('wDevice').value = d.device || 0;
    document.getElementById('wBooks').value = d.books || 0;
    document.getElementById('wHuabei').value = d.huabei || 0;
    document.getElementById('wBaitiao').value = d.baitiao || 0;
    document.getElementById('wStudentLoan').value = bs.longTermStudentLoan;
  }

  function renderWizardStep() {
    document.getElementById('bsWizardStepLabel').textContent = WIZ_TITLES[bsWizStep - 1];
    document.querySelectorAll('.bs-wiz-page').forEach(function (el) { el.classList.toggle('hidden', Number(el.dataset.wiz) !== bsWizStep); });
    var dots = '';
    for (var i = 1; i <= 5; i++) {
      var isDone = i < bsWizStep;
      var isCurrent = i === bsWizStep;
      var dotCls = isCurrent
        ? 'w-7 border-clay bg-clay text-white shadow-sm'
        : (isDone
          ? 'w-6 border-forest-line bg-forest-soft text-forest hover:opacity-90'
          : 'w-6 border-line bg-tonal text-ink-subtle hover:border-line-strong hover:text-ink');
      dots += '<button type="button" data-wiz-step="' + i + '" title="' + PIIGuard.escapeHtml(WIZ_TITLES[i - 1]) + '" aria-label="跳转至' + PIIGuard.escapeHtml(WIZ_TITLES[i - 1]) + '"' + (isCurrent ? ' aria-current="step"' : '') + ' class="inline-flex h-6 items-center justify-center rounded-full border font-mono text-[11px] font-semibold tabular-nums transition-all ' + dotCls + '">' + (isDone ? '✓' : i) + '</button>';
    }
    document.getElementById('bsWizardDots').innerHTML = dots;
    document.getElementById('bsWizPrev').disabled = bsWizStep === 1;
    document.getElementById('bsWizNext').textContent = bsWizStep === 5 ? '重新填写' : '下一步 →';
  }

  document.getElementById('bsWizardDots').addEventListener('click', function (e) {
    var btn = e.target.closest('[data-wiz-step]');
    if (!btn) return;
    var step = Number(btn.dataset.wizStep);
    if (step >= 1 && step <= 5) { bsWizStep = step; renderWizardStep(); }
  });

  document.getElementById('bsWizPrev').addEventListener('click', function () { if (bsWizStep > 1) { bsWizStep -= 1; renderWizardStep(); } });
  document.getElementById('bsWizNext').addEventListener('click', function () { bsWizStep = bsWizStep < 5 ? bsWizStep + 1 : 1; renderWizardStep(); });
  document.querySelectorAll('.wiz-liq').forEach(function (inp) {
    inp.addEventListener('input', function () {
      if (!store.balanceSheet.details) store.balanceSheet.details = splitBalanceDetails(store.balanceSheet);
      var wc = Math.max(0, Number(document.getElementById('wWechat').value) || 0);
      var ali = Math.max(0, Number(document.getElementById('wAlipay').value) || 0);
      var bk = Math.max(0, Number(document.getElementById('wBank').value) || 0);
      store.balanceSheet.details.wechat = wc;
      store.balanceSheet.details.alipay = ali;
      store.balanceSheet.details.bank = bk;
      store.balanceSheet.liquidAssets = wc + ali + bk;
      saveStore(); renderBalanceModule();
    });
  });
  document.querySelectorAll('.wiz-real').forEach(function (inp) {
    inp.addEventListener('input', function () {
      if (!store.balanceSheet.details) store.balanceSheet.details = splitBalanceDetails(store.balanceSheet);
      var dev = Math.max(0, Number(document.getElementById('wDevice').value) || 0);
      var bks = Math.max(0, Number(document.getElementById('wBooks').value) || 0);
      store.balanceSheet.details.device = dev;
      store.balanceSheet.details.books = bks;
      store.balanceSheet.realizableAssets = dev + bks;
      saveStore(); renderBalanceModule();
    });
  });
  document.querySelectorAll('.wiz-short').forEach(function (inp) {
    inp.addEventListener('input', function () {
      if (!store.balanceSheet.details) store.balanceSheet.details = splitBalanceDetails(store.balanceSheet);
      var hb = Math.max(0, Number(document.getElementById('wHuabei').value) || 0);
      var bt = Math.max(0, Number(document.getElementById('wBaitiao').value) || 0);
      store.balanceSheet.details.huabei = hb;
      store.balanceSheet.details.baitiao = bt;
      store.balanceSheet.shortTermDebt = hb + bt;
      saveStore(); renderBalanceModule();
    });
  });
  document.getElementById('wStudentLoan').addEventListener('input', function (e) { store.balanceSheet.longTermStudentLoan = Math.max(0, Number(e.target.value) || 0); saveStore(); renderBalanceModule(); });

  document.getElementById('bsModeWizardBtn').addEventListener('click', function () {
    document.getElementById('bsWizardPanel').classList.remove('hidden'); document.getElementById('bsQuickPanel').classList.add('hidden');
    this.className = 'rounded-full bg-surface px-3.5 py-1.5 font-semibold text-ink shadow-sm'; this.setAttribute('aria-selected', 'true');
    var qBtn = document.getElementById('bsModeQuickBtn');
    qBtn.className = 'rounded-full px-3.5 py-1.5 text-ink-muted hover:text-ink'; qBtn.setAttribute('aria-selected', 'false');
    syncWizardFromStore(false);
  });
  document.getElementById('bsModeQuickBtn').addEventListener('click', function () {
    document.getElementById('bsWizardPanel').classList.add('hidden'); document.getElementById('bsQuickPanel').classList.remove('hidden');
    this.className = 'rounded-full bg-surface px-3.5 py-1.5 font-semibold text-ink shadow-sm'; this.setAttribute('aria-selected', 'true');
    var wBtn = document.getElementById('bsModeWizardBtn');
    wBtn.className = 'rounded-full px-3.5 py-1.5 text-ink-muted hover:text-ink'; wBtn.setAttribute('aria-selected', 'false');
  });

  var balanceAiTimer = null;
  var balanceAiSeq = 0;

  function renderBalanceModule() {
    var bs = store.balanceSheet;
    document.getElementById('bsLiquidInput').value = bs.liquidAssets;
    document.getElementById('bsRealizableInput').value = bs.realizableAssets;
    document.getElementById('bsShortDebtInput').value = bs.shortTermDebt;
    document.getElementById('bsLongDebtInput').value = bs.longTermStudentLoan;

    var summary = Engines.evaluateBalanceSheet(bs, store.budget.monthlyLimit);
    document.getElementById('bsTotalAssets').textContent = '¥' + summary.totalAssets.toLocaleString();
    document.getElementById('bsTotalDebt').textContent = '¥' + summary.totalDebt.toLocaleString();
    var nwEl = document.getElementById('bsNetWorthOut');
    nwEl.textContent = summary.netWorth >= 0 ? '¥' + summary.netWorth.toLocaleString() : '-¥' + Math.abs(summary.netWorth).toLocaleString();
    nwEl.className = 'mt-2.5 truncate whitespace-nowrap font-mono text-xl font-bold tracking-tight tabular-nums xl:text-2xl ' + (summary.netWorth >= 0 ? 'text-forest' : 'text-brick');

    var lrEl = document.getElementById('bsLiqRatioOut');
    lrEl.textContent = summary.liquidityRatio === Infinity ? '∞' : summary.liquidityRatio.toFixed(2);
    lrEl.className = 'mt-2.5 truncate whitespace-nowrap font-mono text-xl font-bold tracking-tight tabular-nums xl:text-2xl ' + (summary.liquidityAlert ? 'text-brick' : 'text-forest');

    function runBalanceAi() {
      var seq = ++balanceAiSeq;
      API.diagnoseBalanceSheet({ balanceSheet: bs, summary: summary, monthlyBudget: store.budget.monthlyLimit }).then(function (res) {
        if (seq !== balanceAiSeq || !res.ok) return;
        var d = res.data, diag = document.getElementById('bsDiagBox');
        if (summary.liquidityAlert) {
          diag.className = 'mt-6 rounded-2xl border border-brick-line bg-brick-soft p-5 sm:p-6 text-[13px] leading-relaxed text-ink';
          diag.innerHTML =
            '<p class="flex items-center gap-2 font-editorial text-base font-semibold text-brick">' + window.CampusIcons.iconSvg('alertOctagon', 'h-4 w-4 shrink-0 text-brick') + '<span>' + PIIGuard.escapeHtml(d.headline) + '</span></p>' +
            '<p class="mt-2">' + PIIGuard.escapeHtml(d.analysis) + '</p>' +
            '<p class="mt-1.5"><strong class="text-ink">风险控制研判：</strong>' + PIIGuard.escapeHtml(d.distinction) + '</p>' +
            (d.actionPlan ? '<p class="mt-2 font-medium text-brick"><strong>联动方案：</strong>' + PIIGuard.escapeHtml(d.actionPlan) + '</p>' : '') +
            (summary.repaymentPlan
              ? '<button id="applyRepaymentPlanBtn" type="button" class="mt-4 inline-flex w-full items-center justify-center rounded-2xl bg-brick px-4 py-2.5 text-center text-xs leading-snug font-semibold text-white transition hover:opacity-90 sm:w-auto sm:rounded-full"><span>一键联动模块 2：应用清偿压缩预算（调至 <span class="font-mono tabular-nums">¥' + summary.repaymentPlan.adjustedMonthlyLimit + '</span>）</span></button>'
              : '');
          var linkBtn = document.getElementById('applyRepaymentPlanBtn');
          if (linkBtn) {
            linkBtn.addEventListener('click', function () {
              var plan = summary.repaymentPlan;
              store.budget.monthlyLimit = plan.adjustedMonthlyLimit;
              saveStore();
              dirtyViews.budget = true;
              var notice = document.getElementById('budgetLinkageNotice');
              notice.innerHTML = '<span class="flex items-start gap-2">' + window.CampusIcons.iconSvg('link', 'mt-0.5 h-3.5 w-3.5 shrink-0 text-clay') + '<span>已应用模块 4 清偿压缩方案：本月预算上限已调整为 <span class="font-mono font-semibold tabular-nums">¥' + plan.adjustedMonthlyLimit + '</span>，预计 <span class="font-mono font-semibold tabular-nums">' + plan.monthsToClear + '</span> 个月可填平 <span class="font-mono font-semibold tabular-nums">¥' + plan.gap + '</span> 短期消费负债缺口！</span></span>';
              notice.classList.remove('hidden');
              triggerResultPulse(notice);
              enterWorkspace('budget', 'monitor');
              showToast('已联动调整月度预算至 ¥' + plan.adjustedMonthlyLimit);
            });
          }
        } else {
          diag.className = 'mt-6 rounded-2xl border border-forest-line bg-forest-soft p-5 sm:p-6 text-[13px] leading-relaxed text-ink';
          diag.innerHTML = '<p class="flex items-center gap-2 font-editorial text-base font-semibold text-forest">' + window.CampusIcons.iconSvg('checkCircle', 'h-4 w-4 shrink-0 text-forest') + '<span>' + PIIGuard.escapeHtml(d.headline) + '</span></p><p class="mt-2">' + PIIGuard.escapeHtml(d.analysis) + '</p><p class="mt-1.5 text-ink-muted">' + PIIGuard.escapeHtml(d.distinction) + '</p>';
        }
      });
    }
    clearTimeout(balanceAiTimer);
    if (API.loadConfig().mode === 'mock') runBalanceAi();
    else balanceAiTimer = setTimeout(runBalanceAi, 550);

    var ct = getChartThemeColors();
    var bsSeries = [bs.liquidAssets, bs.realizableAssets, bs.shortTermDebt, bs.longTermStudentLoan];
    var isReportVisible = !workspaceViewEl.classList.contains('hidden') && activeWorkspaceModule === 'balance' && activeSubViews.balance === 'report';
    if (typeof Chart !== 'undefined') {
      if (isReportVisible) {
        document.getElementById('balanceChartBox').classList.remove('hidden');
        document.getElementById('balanceFallbackBox').classList.add('hidden');
        var ctx = document.getElementById('balanceChart');
        if (balanceChartInst) {
          balanceChartInst.data.datasets[0].data = bsSeries;
          balanceChartInst.data.datasets[0].backgroundColor = ct.balanceBars;
          balanceChartInst.options.scales.x.ticks.color = ct.tickText;
          if (balanceChartInst.options.scales.x.ticks.font) {
            balanceChartInst.options.scales.x.ticks.font.size = window.innerWidth < 640 ? 10 : 12;
          }
          balanceChartInst.options.scales.y.grid.color = ct.gridColor;
          balanceChartInst.options.scales.y.ticks.color = ct.tickMuted;
          Object.assign(balanceChartInst.options.plugins.tooltip, ct.tooltip);
          balanceChartInst.update('none');
        } else {
          balanceChartInst = new Chart(ctx, {
            type: 'bar',
            data: {
              labels: ['流动资产', '可变现资产', '短期消费负债', '国家助学贷款'],
              datasets: [{
                label: '金额 (元)',
                data: bsSeries,
                backgroundColor: ct.balanceBars,
                borderRadius: 10,
                maxBarThickness: 42,
                categoryPercentage: 0.6,
              }],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              layout: { padding: { top: 14, right: 12, bottom: 4, left: 4 } },
              plugins: {
                legend: { display: false },
                tooltip: Object.assign({}, ct.tooltip, {
                  callbacks: {
                    label: function (tooltipCtx) {
                      return ' ' + tooltipCtx.label + ': ¥' + (Number(tooltipCtx.parsed.y) || 0).toLocaleString();
                    },
                  },
                }),
              },
              scales: {
                x: {
                  border: { display: false },
                  grid: { display: false },
                  ticks: {
                    color: ct.tickText,
                    padding: 8,
                    autoSkip: false,
                    maxRotation: 0,
                    minRotation: 0,
                    font: { family: ct.sansFont, size: window.innerWidth < 640 ? 11 : 12 },
                    callback: function (value) {
                      var l = this.getLabelForValue(value);
                      if (window.innerWidth < 640 && typeof l === 'string') {
                        var mobileLabels = {
                          '流动资产': ['流动', '资产'],
                          '可变现资产': ['可变现', '资产'],
                          '短期消费负债': ['短期消费', '负债'],
                          '国家助学贷款': ['国家助学', '贷款'],
                        };
                        if (mobileLabels[l]) return mobileLabels[l];
                      }
                      return l;
                    },
                  },
                },
                y: {
                  beginAtZero: true,
                  border: { display: false },
                  grid: { color: ct.gridColor },
                  ticks: {
                    color: ct.tickMuted,
                    padding: 10,
                    font: { family: ct.monoFont, size: 11 },
                    callback: function (v) { return '¥' + Number(v).toLocaleString(); },
                  },
                },
              },
            },
          });
        }
      }
    } else {
      document.getElementById('balanceChartBox').classList.add('hidden');
      var bfb = document.getElementById('balanceFallbackBox');
      bfb.classList.remove('hidden'); bfb.classList.add('grid');
      bfb.innerHTML = [['流动资产', bs.liquidAssets], ['可变现资产', bs.realizableAssets], ['短期消费负债', bs.shortTermDebt], ['国家助学贷款', bs.longTermStudentLoan]]
        .map(function (row) { return '<div class="flex items-center justify-between rounded-xl bg-tonal px-4 py-3 text-ink-muted"><span>' + row[0] + '</span><span class="font-mono font-semibold text-ink tabular-nums">¥' + row[1].toLocaleString() + '</span></div>'; }).join('');
    }
    updateWorkspaceSummaryBar();
  }

  ['bsLiquidInput', 'bsRealizableInput', 'bsShortDebtInput', 'bsLongDebtInput'].forEach(function (id, idx) {
    document.getElementById(id).addEventListener('input', function (e) {
      var val = Math.max(0, Number(e.target.value) || 0);
      var fields = ['liquidAssets', 'realizableAssets', 'shortTermDebt', 'longTermStudentLoan'];
      store.balanceSheet[fields[idx]] = val;
      store.balanceSheet.updatedAt = formatLocalYMD();
      saveStore(); syncWizardFromStore(true); renderBalanceModule();
    });
  });

  // ---------- 模块 5：生活金融测算与模拟工具 ----------
  var syncReceivedWithNominal = true;

  function renderCalcIRR() {
    var r = Engines.analyzeLoanIRR({
      nominal: document.getElementById('calcNominal').value,
      received: document.getElementById('calcReceived').value,
      periods: document.getElementById('calcPeriods').value,
      payment: document.getElementById('calcPayment').value,
      lpr: document.getElementById('calcLpr').value,
    });
    var irrEl = document.getElementById('calcIrrAnnual'), card = document.getElementById('calcIrrCard'), msg = document.getElementById('calcIrrMsg');
    irrEl.textContent = r.aprIrr.toFixed(2) + '%';
    document.getElementById('calcIrrEff').textContent = r.effIrr.toFixed(2) + '%';
    document.getElementById('calcRedlineOut').textContent = r.redline.toFixed(2) + '%';

    var syncBtn = document.getElementById('syncReceivedBtn');
    syncBtn.textContent = syncReceivedWithNominal ? '已同步' : '同步本金';
    syncBtn.className = 'text-[11px] font-medium ' + (syncReceivedWithNominal ? 'text-ink-subtle' : 'text-clay hover:text-clay-hover');

    var cutTip = r.feeCut > 0 ? '（识别到砍头息 ¥' + r.feeCut.toFixed(0) + '，真实本息成本 ¥' + r.totalCost.toFixed(0) + '）' : '（总利息费用 ¥' + r.totalCost.toFixed(0) + '）';
    if (r.status === 'over') {
      irrEl.className = 'mt-1 font-mono text-3xl font-bold text-brick tabular-nums transition-colors sm:text-4xl';
      card.className = 'mt-6 rounded-2xl border border-brick-line bg-surface p-5 shadow-ambient transition-colors sm:p-6';
      msg.className = 'mt-3 flex items-center gap-1.5 text-[13px] font-medium text-brick';
      msg.innerHTML = window.CampusIcons.iconSvg('alertTriangle', 'h-4 w-4 shrink-0 text-brick') + '<span>真实年化成本达 <span class="font-mono font-semibold tabular-nums">' + r.aprIrr.toFixed(2) + '%</span>' + cutTip + '，已超过 4 倍 LPR 司法保护红线（<span class="font-mono tabular-nums">' + r.redline.toFixed(2) + '%</span>）！</span>';
    } else if (r.status === 'ok') {
      irrEl.className = 'mt-1 font-mono text-3xl font-bold text-forest tabular-nums transition-colors sm:text-4xl';
      card.className = 'mt-6 rounded-2xl border border-forest-line bg-surface p-5 shadow-ambient transition-colors sm:p-6';
      msg.className = 'mt-3 flex items-center gap-1.5 text-[13px] font-medium text-forest';
      msg.innerHTML = window.CampusIcons.iconSvg('checkCircle', 'h-4 w-4 shrink-0 text-forest') + '<span>真实年化成本为 <span class="font-mono font-semibold tabular-nums">' + r.aprIrr.toFixed(2) + '%</span>' + cutTip + '，位于 4 倍 LPR 合理区间内。</span>';
    } else {
      irrEl.className = 'mt-1 font-mono text-3xl font-bold text-ink-subtle tabular-nums transition-colors sm:text-4xl';
      card.className = 'mt-6 rounded-2xl border border-line bg-surface p-5 shadow-ambient transition-colors sm:p-6';
      msg.className = 'mt-3 text-[13px] font-medium text-ink-muted';
      msg.textContent = '请输入总还款额大于实际到手金额的方案。';
    }
    triggerResultPulse(card);
  }
  document.getElementById('calcNominal').addEventListener('input', function (e) {
    if (syncReceivedWithNominal) document.getElementById('calcReceived').value = e.target.value;
    renderCalcIRR();
  });
  document.getElementById('calcReceived').addEventListener('input', function (e) {
    syncReceivedWithNominal = e.target.value === document.getElementById('calcNominal').value;
    renderCalcIRR();
  });
  document.getElementById('syncReceivedBtn').addEventListener('click', function () {
    syncReceivedWithNominal = true;
    document.getElementById('calcReceived').value = document.getElementById('calcNominal').value;
    renderCalcIRR();
  });
  ['calcPeriods', 'calcPayment', 'calcLpr'].forEach(function (id) { document.getElementById(id).addEventListener('input', renderCalcIRR); });

  function renderMortgageCompare() {
    var res = Engines.compareMortgageMethods({
      principal: document.getElementById('mtgPrincipal').value,
      annualRate: document.getElementById('mtgRate').value,
      months: document.getElementById('mtgMonths').value,
    });
    document.getElementById('mtgCompareOut').innerHTML =
      '<div class="rounded-2xl border border-line bg-surface p-5 shadow-ambient"><p class="font-semibold text-ink">等额本息（月供固定）</p><p class="mt-2.5 text-ink-muted">每月还款：<strong class="font-mono text-ink tabular-nums">¥' + res.equalInstallment.monthlyPayment.toFixed(2) + '</strong></p><p class="mt-1.5 text-ink-muted">累计利息：<strong class="font-mono text-ink tabular-nums">¥' + res.equalInstallment.totalInterest.toFixed(0) + '</strong></p></div>' +
      '<div class="rounded-2xl border border-forest-line bg-surface p-5 shadow-ambient"><p class="font-semibold text-forest">等额本金（逐月递减）</p><p class="mt-2.5 text-ink-muted">首月 <span class="font-mono font-semibold text-ink tabular-nums">¥' + res.equalPrincipal.firstMonthPayment.toFixed(0) + '</span> → 末月 <span class="font-mono font-semibold text-ink tabular-nums">¥' + res.equalPrincipal.lastMonthPayment.toFixed(0) + '</span></p><p class="mt-1.5 text-ink-muted">累计利息：<strong class="font-mono text-forest tabular-nums">¥' + res.equalPrincipal.totalInterest.toFixed(0) + '</strong>（省息 <span class="font-mono font-semibold text-forest tabular-nums">¥' + res.interestSaved.toFixed(0) + '</span>）</p></div>';
  }
  ['mtgPrincipal', 'mtgRate', 'mtgMonths'].forEach(function (id) { document.getElementById(id).addEventListener('input', renderMortgageCompare); });

  function renderCalcTax() {
    var r = Engines.calculateInternshipTaxRefund({
      monthlyWage: document.getElementById('cTaxMonthly').value,
      months: document.getElementById('cTaxMonths').value,
      otherIncome: document.getElementById('cTaxOther').value,
      deductions: document.getElementById('cTaxDeductions').value,
    });
    document.getElementById('cTaxWithheld').textContent = '¥' + r.totalWithheld.toFixed(0);
    document.getElementById('cTaxFinal').textContent = '¥' + r.finalTax.toFixed(0);
    var titleEl = document.getElementById('cTaxResultTitle'), refundEl = document.getElementById('cTaxRefund');
    if (r.extraPay > 0) {
      titleEl.textContent = '次年汇算需补税';
      refundEl.className = 'mt-1 truncate whitespace-nowrap font-mono text-lg font-bold text-brick tabular-nums sm:text-xl';
      refundEl.textContent = '¥' + r.extraPay.toFixed(0);
    } else {
      titleEl.textContent = '次年可申请退税';
      refundEl.className = 'mt-1 truncate whitespace-nowrap font-mono text-lg font-bold text-forest tabular-nums sm:text-xl';
      refundEl.textContent = '¥' + r.refund.toFixed(0);
    }
    document.getElementById('cTaxBreakdown').textContent =
      '明细：实习总收入 ¥' + r.grossInternship.toLocaleString() + '（打八折计入综合所得 ¥' + r.annualIncluded.toLocaleString() + '），减除 60,000 元免征额与专项扣除后，全年应纳税所得额为 ¥' + r.taxableY.toLocaleString() + '。';
  }
  ['cTaxMonthly', 'cTaxMonths', 'cTaxOther', 'cTaxDeductions'].forEach(function (id) { document.getElementById(id).addEventListener('input', renderCalcTax); });

  function renderInstallmentCompare() {
    var r = Engines.analyzeInterestFreeInstallment({
      originalPrice: document.getElementById('instPrice').value,
      periods: document.getElementById('instPeriods').value,
      fullDiscount: document.getElementById('instDiscount').value,
      investYieldPct: document.getElementById('instYield').value,
    });
    var instWin = r.fullDiscount <= 0 || r.recommendation !== 'full';
    document.getElementById('instCompareCards').innerHTML =
      '<div class="rounded-2xl border ' + (instWin ? 'border-forest-line' : 'border-line') + ' bg-surface p-5 shadow-ambient">' +
        '<p class="font-semibold text-ink">方案 A：免息分期（' + r.periods + ' 期）</p>' +
        '<p class="mt-2.5 text-ink-muted">每期还款：<strong class="font-mono text-ink tabular-nums">¥' + r.monthlyPay.toFixed(2) + '</strong></p>' +
        '<p class="mt-1.5 text-ink-muted">累计总付：<strong class="font-mono text-ink tabular-nums">¥' + r.originalPrice.toFixed(0) + '</strong></p>' +
        '<p class="mt-1.5 text-ink-muted">按闲钱理财折现现值：<strong class="font-mono text-ink tabular-nums">¥' + r.pvInstallments.toFixed(0) + '</strong></p>' +
      '</div>' +
      '<div class="rounded-2xl border ' + (!instWin ? 'border-clay-line' : 'border-line') + ' bg-surface p-5 shadow-ambient">' +
        '<p class="font-semibold text-ink">方案 B：全款立减直付</p>' +
        '<p class="mt-2.5 text-ink-muted">立省优惠：<strong class="font-mono text-forest tabular-nums">¥' + r.fullDiscount.toFixed(0) + '</strong></p>' +
        '<p class="mt-1.5 text-ink-muted">今日一次实付：<strong class="font-mono text-ink tabular-nums">¥' + r.fullPay.toFixed(0) + '</strong></p>' +
        '<p class="mt-1.5 text-ink-muted">放弃立减的隐含资金年化：<strong class="font-mono text-brick tabular-nums">' + r.impliedAprIrr.toFixed(2) + '%</strong></p>' +
      '</div>';

    var box = document.getElementById('instVerdictBox');
    if (r.fullDiscount <= 0) {
      box.className = 'mt-4 rounded-2xl border border-forest-line bg-surface p-5 text-[13px] leading-relaxed text-ink shadow-ambient';
      box.innerHTML = '<strong class="inline-flex items-center gap-1.5 text-forest">' + window.CampusIcons.iconSvg('checkCircle', 'h-4 w-4 text-forest') + '建议选择【免息分期】：</strong>全款没有任何优惠立减，真免息分期相当于零成本保留现金流，<span class="font-mono tabular-nums">' + r.periods + '</span> 期按 <span class="font-mono tabular-nums">' + r.investYieldPct.toFixed(1) + '%</span> 理财收益可白赚时间价值约 <strong class="font-mono text-forest tabular-nums">¥' + r.installmentNetAdvantage.toFixed(1) + '</strong>。';
    } else if (r.recommendation === 'full') {
      box.className = 'mt-4 rounded-2xl border border-clay-line bg-surface p-5 text-[13px] leading-relaxed text-ink shadow-ambient';
      box.innerHTML = '<strong class="inline-flex items-center gap-1.5 text-clay">' + window.CampusIcons.iconSvg('lightbulb', 'h-4 w-4 text-clay') + '建议选择【全款立减】：</strong>若选免息分期而放弃 <span class="font-mono tabular-nums">¥' + r.fullDiscount.toFixed(0) + '</span> 优惠，相当于这笔钱的隐含资金年化成本高达 <strong class="font-mono text-brick tabular-nums">' + r.impliedAprIrr.toFixed(2) + '%</strong>（明显高于你闲钱理财年化 <span class="font-mono tabular-nums">' + r.investYieldPct.toFixed(1) + '%</span>），现金充足下全款支付现值净省约 <strong class="font-mono text-clay tabular-nums">¥' + r.fullNetAdvantage.toFixed(1) + '</strong>。';
    } else {
      box.className = 'mt-4 rounded-2xl border border-forest-line bg-surface p-5 text-[13px] leading-relaxed text-ink shadow-ambient';
      box.innerHTML = '<strong class="inline-flex items-center gap-1.5 text-forest">' + window.CampusIcons.iconSvg('checkCircle', 'h-4 w-4 text-forest') + '建议选择【免息分期】：</strong>放弃全款优惠的隐含年化成本仅 <strong class="font-mono text-forest tabular-nums">' + r.impliedAprIrr.toFixed(2) + '%</strong>，低于你自身的闲钱收益率（<span class="font-mono tabular-nums">' + r.investYieldPct.toFixed(1) + '%</span>），分期保留本金更划算（现值净赚约 <strong class="font-mono text-forest tabular-nums">¥' + r.installmentNetAdvantage.toFixed(1) + '</strong>）。';
    }
    triggerResultPulse(box);
  }
  ['instPrice', 'instPeriods', 'instDiscount', 'instYield'].forEach(function (id) { document.getElementById(id).addEventListener('input', renderInstallmentCompare); });

  function renderTaxDiffCompare() {
    var r = Engines.compareIncomeTaxModes({
      monthlyIncome: document.getElementById('tdMonthly').value,
      months: document.getElementById('tdMonths').value,
      socialInsuranceMonthly: document.getElementById('tdSocial').value,
      otherAnnualIncome: document.getElementById('tdOther').value,
      specialDeductions: document.getElementById('tdSpecDed').value,
    });
    document.getElementById('tdCompareGrid').innerHTML =
      '<div class="rounded-2xl border border-line bg-surface p-5 shadow-ambient">' +
        '<span class="inline-block rounded-full bg-tonal px-2.5 py-0.5 text-[11px] font-medium text-ink-muted">签劳动合同 / 毕业全职</span>' +
        '<p class="mt-2.5 font-semibold text-ink">1. 工资薪金</p>' +
        '<p class="mt-2.5 text-ink-muted">月均实发：<strong class="font-mono text-ink tabular-nums">¥' + r.salary.monthlyTakeHomeAvg.toFixed(0) + '</strong></p>' +
        '<p class="mt-1 text-ink-muted">平时累计预扣税：<strong class="font-mono text-ink tabular-nums">¥' + r.salary.totalWithheld.toFixed(0) + '</strong></p>' +
        '<p class="mt-1 text-ink-muted">年度最终个税：<strong class="font-mono text-ink tabular-nums">¥' + r.salary.finalTax.toFixed(0) + '</strong></p>' +
        '<p class="mt-3 border-t border-line pt-2.5 font-semibold text-ink">汇算后实际净得：<span class="font-mono text-clay tabular-nums">¥' + r.salary.netTotal.toFixed(0) + '</span></p>' +
      '</div>' +
      '<div class="rounded-2xl border border-ochre-line bg-surface p-5 shadow-ambient">' +
        '<span class="inline-block rounded-full bg-ochre-soft px-2.5 py-0.5 text-[11px] font-medium text-ochre">大多数实习 / 校外兼职</span>' +
        '<p class="mt-2.5 font-semibold text-ink">2. 劳务报酬</p>' +
        '<p class="mt-2.5 text-ink-muted">当月实发：<strong class="font-mono text-ink tabular-nums">¥' + r.labor.monthlyTakeHome.toFixed(0) + '</strong></p>' +
        '<p class="mt-1 text-ink-muted">当期共被预扣：<strong class="font-mono text-brick tabular-nums">¥' + r.labor.totalWithheld.toFixed(0) + '</strong></p>' +
        '<p class="mt-1 text-ink-muted">次年可退税：<strong class="font-mono text-forest tabular-nums">¥' + r.labor.refund.toFixed(0) + '</strong></p>' +
        '<p class="mt-3 border-t border-line pt-2.5 font-semibold text-ink">汇算后实际净得：<span class="font-mono text-ink tabular-nums">¥' + r.labor.netTotal.toFixed(0) + '</span></p>' +
      '</div>' +
      '<div class="rounded-2xl border border-forest-line bg-surface p-5 shadow-ambient">' +
        '<span class="inline-block rounded-full bg-forest-soft px-2.5 py-0.5 text-[11px] font-medium text-forest">校内勤工 / 国家或学校奖学金</span>' +
        '<p class="mt-2.5 font-semibold text-forest">3. 依法免税收入</p>' +
        '<p class="mt-2.5 text-ink-muted">当月实发：<strong class="font-mono text-forest tabular-nums">¥' + r.exempt.monthlyTakeHome.toFixed(0) + '</strong></p>' +
        '<p class="mt-1 text-ink-muted">当期预扣个税：<strong class="font-mono text-forest tabular-nums">¥0</strong></p>' +
        '<p class="mt-1 text-ink-muted">年度汇算缴税：<strong class="font-mono text-forest tabular-nums">¥0</strong></p>' +
        '<p class="mt-3 border-t border-line pt-2.5 font-semibold text-forest">最终实际净得：<span class="font-mono text-forest tabular-nums">¥' + r.exempt.netTotal.toFixed(0) + '</span></p>' +
      '</div>';

    document.getElementById('tdSummaryTip').innerHTML =
      '<strong>差异核心提示（<span class="font-mono tabular-nums">' + r.months + '</span> 个月共 <span class="font-mono tabular-nums">¥' + r.grossTotal.toLocaleString() + '</span>）：</strong>' +
      '「劳务报酬」超过 <span class="font-mono tabular-nums">¥800</span> 即按 <span class="font-mono tabular-nums">20%</span> 预扣，当期每月现金流少拿 <span class="font-mono tabular-nums">¥' + r.labor.monthlyWithheld.toFixed(0) + '</span>（共预扣 <span class="font-mono tabular-nums">¥' + r.labor.totalWithheld.toFixed(0) + '</span>），务必在次年 3–6 月个人所得税 App 申请汇算退回多扣税款；而签正式劳动合同的「工资薪金」享有每月 <span class="font-mono tabular-nums">¥5,000</span> 免税起征额，当月现金流压力更小。';
  }
  ['tdMonthly', 'tdMonths', 'tdSocial', 'tdOther', 'tdSpecDed'].forEach(function (id) { document.getElementById(id).addEventListener('input', renderTaxDiffCompare); });

  var latestStructuredCopyText = {
    mealSplitResult: '',
    utilSplitResult: '',
    tripSplitResult: '',
    fx: '',
  };
  STRUCTURED_COPY_PROVIDERS['mealSplitResult'] = function () { return latestStructuredCopyText.mealSplitResult; };
  STRUCTURED_COPY_PROVIDERS['utilSplitResult'] = function () { return latestStructuredCopyText.utilSplitResult; };
  STRUCTURED_COPY_PROVIDERS['tripSplitResult'] = function () { return latestStructuredCopyText.tripSplitResult; };
  STRUCTURED_COPY_PROVIDERS['fxRecommendationBanner,fxComparisonCards'] = function () { return latestStructuredCopyText.fx; };

  // ---------- 5G：宿舍 / 社团 AA 与阶梯分摊器 ----------
  var mealMembers = [
    { id: 'mm_1', name: '成员 A', weight: 1, drankAlcohol: true },
    { id: 'mm_2', name: '成员 B', weight: 1, drankAlcohol: true },
    { id: 'mm_3', name: '成员 C', weight: 1, drankAlcohol: false },
    { id: 'mm_4', name: '成员 D', weight: 0.8, drankAlcohol: false },
  ];
  var utilMembers = [
    { id: 'um_1', name: '室友 A', stayDays: 30, acKwh: 85 },
    { id: 'um_2', name: '室友 B', stayDays: 30, acKwh: 60 },
    { id: 'um_3', name: '室友 C', stayDays: 20, acKwh: 25 },
    { id: 'um_4', name: '室友 D', stayDays: 30, acKwh: 90 },
  ];
  function addDaysISO(baseIso, offsetDays) {
    var d = new Date(Date.parse(baseIso + 'T00:00:00Z') + (offsetDays || 0) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  var tripBaseDate = formatLocalYMD();
  var tripMembers = [
    { id: 'tm_1', name: '成员 A', joinDate: tripBaseDate, leaveDate: addDaysISO(tripBaseDate, 2) },
    { id: 'tm_2', name: '成员 B', joinDate: tripBaseDate, leaveDate: addDaysISO(tripBaseDate, 2) },
    { id: 'tm_3', name: '成员 C', joinDate: addDaysISO(tripBaseDate, 1), leaveDate: addDaysISO(tripBaseDate, 2) },
    { id: 'tm_4', name: '成员 D', joinDate: tripBaseDate, leaveDate: addDaysISO(tripBaseDate, 1) },
  ];
  var tripExpenses = [
    { id: 'te_1', title: '民宿住宿两晚', amount: 600, payerId: 'tm_1', mode: 'nights' },
    { id: 'te_2', title: '集体餐饮', amount: 300, payerId: 'tm_2', mode: 'days' },
    { id: 'te_3', title: '集体包车费用', amount: 240, payerId: 'tm_1', mode: 'equal' },
  ];

  function setSplitTab(tab) {
    var map = {
      meal: { btn: 'splitTabMeal', panel: 'splitPanelMeal' },
      utility: { btn: 'splitTabUtility', panel: 'splitPanelUtility' },
      trip: { btn: 'splitTabTrip', panel: 'splitPanelTrip' },
    };
    Object.keys(map).forEach(function (k) {
      var isAct = k === tab;
      var btn = document.getElementById(map[k].btn);
      document.getElementById(map[k].panel).classList.toggle('hidden', !isAct);
      btn.className = (isAct ? 'is-active bg-pill font-semibold text-ink' : 'text-ink-muted hover:text-ink') + ' inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5';
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      var svg = btn.querySelector('svg');
      if (svg) svg.setAttribute('class', 'h-3.5 w-3.5 ' + (isAct ? 'text-clay' : ''));
    });
  }
  document.getElementById('splitTabMeal').addEventListener('click', function () { setSplitTab('meal'); });
  document.getElementById('splitTabUtility').addEventListener('click', function () { setSplitTab('utility'); });
  document.getElementById('splitTabTrip').addEventListener('click', function () { setSplitTab('trip'); });

  function renderMealSplit() {
    var wrap = document.getElementById('mealMembersWrap');
    wrap.innerHTML = mealMembers.map(function (m, idx) {
      return '<div class="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-canvas/85 p-3.5 text-xs">' +
        '<div class="min-w-[120px] flex-1">' +
          '<label class="block text-[11px] font-medium text-ink-muted">成员称呼</label>' +
          '<input data-mm-name="' + idx + '" aria-label="成员称呼 ' + (idx + 1) + '" type="text" value="' + PIIGuard.escapeHtml(m.name) + '" class="mt-1 h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-base font-medium text-ink sm:h-9 sm:text-xs" />' +
        '</div>' +
        '<div class="w-28">' +
          '<label class="block text-[11px] font-medium text-ink-muted">餐食权重</label>' +
          '<input data-mm-weight="' + idx + '" aria-label="餐食权重 ' + (idx + 1) + '" type="number" min="0" step="0.1" value="' + m.weight + '" class="mt-1 h-11 w-full rounded-xl border border-line-strong bg-surface px-3 font-mono text-base font-semibold text-ink tabular-nums sm:h-9 sm:text-xs" />' +
        '</div>' +
        '<label class="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs text-ink sm:h-9">' +
          '<input data-mm-alc="' + idx + '" type="checkbox" ' + (m.drankAlcohol ? 'checked' : '') + ' class="rounded" />' +
          '<span>饮酒/专享</span>' +
        '</label>' +
        (mealMembers.length > 2 ? '<button type="button" data-mm-del="' + idx + '" class="inline-flex h-11 items-center px-2.5 text-xs text-ink-subtle transition hover:text-brick sm:h-9 sm:px-2">删除</button>' : '') +
      '</div>';
    }).join('');

    wrap.querySelectorAll('[data-mm-name]').forEach(function (inp) {
      inp.addEventListener('input', function () { mealMembers[Number(inp.dataset.mmName)].name = inp.value; updateMealSplitOutput(); });
    });
    wrap.querySelectorAll('[data-mm-weight]').forEach(function (inp) {
      inp.addEventListener('input', function () { mealMembers[Number(inp.dataset.mmWeight)].weight = Math.max(0, Number(inp.value) || 0); updateMealSplitOutput(); });
    });
    wrap.querySelectorAll('[data-mm-alc]').forEach(function (inp) {
      inp.addEventListener('change', function () { mealMembers[Number(inp.dataset.mmAlc)].drankAlcohol = inp.checked; updateMealSplitOutput(); });
    });
    wrap.querySelectorAll('[data-mm-del]').forEach(function (btn) {
      btn.addEventListener('click', function () { mealMembers.splice(Number(btn.dataset.mmDel), 1); renderMealSplit(); });
    });
    applyNumericInputModes(wrap);
    updateMealSplitOutput();
  }

  function updateMealSplitOutput() {
    var r = Engines.calculateMealSplit({
      mealCost: document.getElementById('mealFoodCost').value,
      alcoholCost: document.getElementById('mealAlcCost').value,
      discount: 0,
      members: mealMembers,
    });
    var rowsHtml = r.items.map(function (it) {
      return '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2.5 last:border-0">' +
        '<div><strong class="text-ink">' + PIIGuard.escapeHtml(it.name) + '</strong> <span class="text-ink-muted">（餐费 <span class="font-mono tabular-nums">¥' + it.mealShare.toFixed(2) + '</span>' + (it.drankAlcohol ? ' + 酒水 <span class="font-mono tabular-nums">¥' + it.alcoholShare.toFixed(2) + '</span>' : ' · 未饮酒') + '）</span></div>' +
        '<span class="font-mono text-sm font-bold text-clay tabular-nums">应付 ¥' + it.finalPay.toFixed(2) + '</span>' +
      '</div>';
    }).join('');
    var mealOutEl = document.getElementById('mealSplitResult');
    mealOutEl.innerHTML =
      '<div class="border-b border-line pb-3 text-ink-muted">' +
        '<span>消费总计：<strong class="font-mono text-ink tabular-nums">¥' + r.netTotal.toFixed(2) + '</strong> · 饮酒 <strong class="font-mono text-ink tabular-nums">' + r.drinkerCount + '</strong> 人（人均酒水 <span class="font-mono tabular-nums">¥' + r.alcoholPerDrinker.toFixed(2) + '</span>）</span>' +
      '</div>' +
      (r.warning ? '<p class="my-2.5 flex items-center gap-1.5 rounded-xl border border-ochre-line bg-ochre-soft px-3 py-2 text-xs text-ochre">' + window.CampusIcons.iconSvg('alertTriangle', 'h-3.5 w-3.5 shrink-0 text-ochre') + '<span>' + PIIGuard.escapeHtml(r.warning) + '</span></p>' : '') +
      '<div class="pt-1">' + rowsHtml + '</div>';
    triggerResultPulse(mealOutEl);
    latestStructuredCopyText.mealSplitResult =
      '【宿舍/社团聚餐 AA 账单】\n' +
      '总计：¥' + r.netTotal.toFixed(2) + '（饮酒 ' + r.drinkerCount + ' 人，人均酒水 ¥' + r.alcoholPerDrinker.toFixed(2) + '）\n' +
      r.items.map(function (it) {
        return '- ' + it.name + '：应付 ¥' + it.finalPay.toFixed(2) + '（餐费 ¥' + it.mealShare.toFixed(2) + (it.drankAlcohol ? ' + 酒水 ¥' + it.alcoholShare.toFixed(2) : ' · 未饮酒') + '）';
      }).join('\n') +
      '\n—— 由「校园财智通」生成';
  }
  document.getElementById('mealEqualWeightBtn').addEventListener('click', function () {
    mealMembers.forEach(function (m) { m.weight = 1; });
    renderMealSplit();
    showToast('已将全部成员餐食权重设为 1（等权重）');
  });
  document.getElementById('addMealMemberBtn').addEventListener('click', function () {
    mealMembers.push({ id: 'mm_' + Date.now(), name: '成员 ' + (mealMembers.length + 1), weight: 1, drankAlcohol: false });
    renderMealSplit();
  });
  ['mealFoodCost', 'mealAlcCost'].forEach(function (id) { document.getElementById(id).addEventListener('input', updateMealSplitOutput); });

  function syncUtilityControlStates() {
    var showPublic = document.getElementById('utilShowPublicFeeToggle').checked;
    var singleTier = document.getElementById('utilSingleTierToggle').checked;
    document.getElementById('utilWaterGasWrap').classList.toggle('hidden', !showPublic);
    var t1Val = document.getElementById('utilT1Price').value;
    var t2Input = document.getElementById('utilT2Price');
    var t3Input = document.getElementById('utilT3Price');
    t2Input.disabled = singleTier;
    t3Input.disabled = singleTier;
    if (singleTier) {
      t2Input.value = t1Val;
      t3Input.value = t1Val;
    }
  }

  function renderUtilSplit() {
    syncUtilityControlStates();
    var showSubMeter = document.getElementById('utilShowSubMeterToggle').checked;
    var wrap = document.getElementById('utilMembersWrap');
    wrap.innerHTML = utilMembers.map(function (m, idx) {
      return '<div class="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-canvas/85 p-3.5 text-xs">' +
        '<div class="min-w-[120px] flex-1">' +
          '<label class="block text-[11px] font-medium text-ink-muted">室友称呼</label>' +
          '<input data-um-name="' + idx + '" aria-label="室友称呼 ' + (idx + 1) + '" type="text" value="' + PIIGuard.escapeHtml(m.name) + '" class="mt-1 h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-base font-medium text-ink sm:h-9 sm:text-xs" />' +
        '</div>' +
        '<div class="w-28">' +
          '<label class="block text-[11px] font-medium text-ink-muted">在住天数 (0–31)</label>' +
          '<input data-um-days="' + idx + '" aria-label="在住天数 ' + (idx + 1) + '" type="number" min="0" max="31" value="' + m.stayDays + '" class="mt-1 h-11 w-full rounded-xl border border-line-strong bg-surface px-3 font-mono text-base font-semibold text-ink tabular-nums sm:h-9 sm:text-xs" />' +
        '</div>' +
        (showSubMeter
          ? '<div class="w-32">' +
              '<label class="block text-[11px] font-medium text-ink-muted">分度表度数 (度)</label>' +
              '<input data-um-ackwh="' + idx + '" aria-label="分度表度数 ' + (idx + 1) + '" type="number" min="0" step="any" value="' + m.acKwh + '" class="mt-1 h-11 w-full rounded-xl border border-line-strong bg-surface px-3 font-mono text-base font-semibold text-ink tabular-nums sm:h-9 sm:text-xs" />' +
            '</div>'
          : '') +
        (utilMembers.length > 2 ? '<button type="button" data-um-del="' + idx + '" class="inline-flex h-11 items-center px-2.5 text-xs text-ink-subtle transition hover:text-brick sm:h-9 sm:px-2">删除</button>' : '') +
      '</div>';
    }).join('');
    wrap.querySelectorAll('[data-um-name]').forEach(function (inp) { inp.addEventListener('input', function () { utilMembers[Number(inp.dataset.umName)].name = inp.value; updateUtilSplitOutput(); }); });
    wrap.querySelectorAll('[data-um-days]').forEach(function (inp) { inp.addEventListener('input', function () { utilMembers[Number(inp.dataset.umDays)].stayDays = Math.max(0, Math.min(31, Number(inp.value) || 0)); updateUtilSplitOutput(); }); });
    wrap.querySelectorAll('[data-um-ackwh]').forEach(function (inp) { inp.addEventListener('input', function () { utilMembers[Number(inp.dataset.umAckwh)].acKwh = Math.max(0, Number(inp.value) || 0); updateUtilSplitOutput(); }); });
    wrap.querySelectorAll('[data-um-del]').forEach(function (btn) { btn.addEventListener('click', function () { utilMembers.splice(Number(btn.dataset.umDel), 1); renderUtilSplit(); }); });
    applyNumericInputModes(wrap);
    updateUtilSplitOutput();
  }

  function updateUtilSplitOutput() {
    syncUtilityControlStates();
    var showPublic = document.getElementById('utilShowPublicFeeToggle').checked;
    var showSubMeter = document.getElementById('utilShowSubMeterToggle').checked;
    var singleTier = document.getElementById('utilSingleTierToggle').checked;
    var t1Price = document.getElementById('utilT1Price').value;

    var calcMembers = utilMembers.map(function (m) {
      return { id: m.id, name: m.name, stayDays: m.stayDays, acKwh: showSubMeter ? m.acKwh : 0 };
    });

    var r = Engines.calculateTieredUtilitySplit({
      totalKwh: document.getElementById('utilTotalKwh').value,
      waterGasFee: showPublic ? document.getElementById('utilWaterGas').value : 0,
      tier1Price: t1Price,
      tier2Price: singleTier ? t1Price : document.getElementById('utilT2Price').value,
      tier3Price: singleTier ? t1Price : document.getElementById('utilT3Price').value,
      members: calcMembers,
    });
    var tierLine = singleTier
      ? '单一电价模式：' + r.effectiveKwh + '度 × ¥' + (Number(t1Price) || 0).toFixed(2) + '/度 = ¥' + r.elecTotal.toFixed(2)
      : (r.tiers.filter(function (t) { return t.kwh > 0; }).map(function (t) {
          return t.name + '：' + t.kwh + '度 × ¥' + t.price.toFixed(2) + ' = ¥' + t.amount.toFixed(2);
        }).join(' ｜ ') || '暂无用电量');

    var rowsHtml = r.items.map(function (it) {
      var parts = ['在住 ' + it.stayDays + ' 天'];
      if (showSubMeter) parts.push('独表 ¥' + it.acBill.toFixed(2));
      parts.push('公摊电 ¥' + it.publicElecBill.toFixed(2));
      if (showPublic) parts.push('水燃公摊 ¥' + it.waterGasBill.toFixed(2));
      return '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2.5 last:border-0">' +
        '<div><strong class="text-ink">' + PIIGuard.escapeHtml(it.name) + '</strong> <span class="text-ink-muted">（' + parts.join(' · ') + '）</span></div>' +
        '<span class="font-mono text-sm font-bold text-forest tabular-nums">应缴 ¥' + it.finalPay.toFixed(2) + '</span>' +
      '</div>';
    }).join('');
    var utilOutEl = document.getElementById('utilSplitResult');
    utilOutEl.innerHTML =
      '<div class="pb-2.5 text-ink-muted">' +
        '<span>水电总账单：<strong class="font-mono text-ink tabular-nums">¥' + r.grandTotal.toFixed(2) + '</strong>（总电费 <span class="font-mono tabular-nums">¥' + r.elecTotal.toFixed(2) + '</span>，均价 <span class="font-mono tabular-nums">¥' + r.avgPrice.toFixed(3) + '</span>/度' + (showSubMeter ? ' · 公共 <span class="font-mono tabular-nums">' + r.publicKwh + '</span>度' : '') + '）</span>' +
      '</div>' +
      '<p class="mb-2 rounded-xl border border-line bg-canvas px-3.5 py-2 font-mono text-xs text-ink-muted tabular-nums">' + tierLine + '</p>' +
      '<div>' + rowsHtml + '</div>';
    triggerResultPulse(utilOutEl);
    latestStructuredCopyText.utilSplitResult =
      '【合租阶梯水电分摊账单】\n' +
      '总计：¥' + r.grandTotal.toFixed(2) + '（电费 ¥' + r.elecTotal.toFixed(2) + '，均价 ¥' + r.avgPrice.toFixed(3) + '/度）\n' +
      tierLine + '\n' +
      r.items.map(function (it) {
        return '- ' + it.name + '（在住' + it.stayDays + '天）：应缴 ¥' + it.finalPay.toFixed(2);
      }).join('\n') +
      '\n—— 由「校园财智通」生成';
  }
  document.getElementById('utilShowPublicFeeToggle').addEventListener('change', updateUtilSplitOutput);
  document.getElementById('utilShowSubMeterToggle').addEventListener('change', renderUtilSplit);
  document.getElementById('utilSingleTierToggle').addEventListener('change', updateUtilSplitOutput);
  document.getElementById('addUtilMemberBtn').addEventListener('click', function () {
    utilMembers.push({ id: 'um_' + Date.now(), name: '室友 ' + (utilMembers.length + 1), stayDays: 30, acKwh: 0 });
    renderUtilSplit();
  });
  ['utilTotalKwh', 'utilWaterGas', 'utilT1Price', 'utilT2Price', 'utilT3Price'].forEach(function (id) { document.getElementById(id).addEventListener('input', updateUtilSplitOutput); });

  function syncTripDatesFromFirst() {
    var locked = document.getElementById('tripLockFirstDateToggle').checked;
    if (!locked || !tripMembers.length) return;
    var first = tripMembers[0];
    for (var i = 1; i < tripMembers.length; i++) {
      tripMembers[i].joinDate = first.joinDate;
      tripMembers[i].leaveDate = first.leaveDate;
    }
  }

  function renderTripSplit() {
    syncTripDatesFromFirst();
    var locked = document.getElementById('tripLockFirstDateToggle').checked;
    var wrap = document.getElementById('tripMembersWrap');
    wrap.innerHTML = tripMembers.map(function (m, idx) {
      var isFollowerLocked = locked && idx > 0;
      if (m.leaveDate < m.joinDate) m.leaveDate = m.joinDate;
      var diffNights = Math.max(0, Math.round((Date.parse(m.leaveDate + 'T00:00:00Z') - Date.parse(m.joinDate + 'T00:00:00Z')) / 86400000));
      var activeDays = diffNights + 1;
      return '<div class="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-canvas/85 p-3.5 text-xs">' +
        '<div class="min-w-[120px] flex-1">' +
          '<label class="block text-[11px] font-medium text-ink-muted">成员称呼' + (idx === 0 ? ' (第1人)' : '') + '</label>' +
          '<input data-tm-name="' + idx + '" aria-label="成员称呼 ' + (idx + 1) + '" type="text" value="' + PIIGuard.escapeHtml(m.name) + '" class="mt-1 h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-base font-medium text-ink sm:h-9 sm:text-xs" />' +
        '</div>' +
        '<div class="min-w-[140px] flex-1 sm:w-36 sm:flex-none">' +
          '<label class="block text-[11px] font-medium text-ink-muted">加入日期</label>' +
          '<input data-tm-jdate="' + idx + '" aria-label="加入日期 ' + (idx + 1) + '" type="date" value="' + PIIGuard.escapeHtml(m.joinDate) + '" ' + (isFollowerLocked ? 'disabled' : '') + ' class="mt-1 h-11 w-full rounded-xl border border-line-strong bg-surface px-3 font-mono text-base text-ink disabled:bg-tonal disabled:text-ink-subtle sm:h-9 sm:text-xs" />' +
        '</div>' +
        '<div class="min-w-[140px] flex-1 sm:w-36 sm:flex-none">' +
          '<label class="block text-[11px] font-medium text-ink-muted">离开日期</label>' +
          '<input data-tm-ldate="' + idx + '" aria-label="离开日期 ' + (idx + 1) + '" type="date" value="' + PIIGuard.escapeHtml(m.leaveDate) + '" min="' + PIIGuard.escapeHtml(m.joinDate) + '" ' + (isFollowerLocked ? 'disabled' : '') + ' class="mt-1 h-11 w-full rounded-xl border border-line-strong bg-surface px-3 font-mono text-base text-ink disabled:bg-tonal disabled:text-ink-subtle sm:h-9 sm:text-xs" />' +
        '</div>' +
        '<span class="flex h-11 items-center rounded-full border border-line bg-tonal px-3.5 font-mono text-[11px] font-semibold text-ink tabular-nums sm:h-9">' + activeDays + '天 · ' + diffNights + '晚</span>' +
        (tripMembers.length > 2 ? '<button type="button" data-tm-del="' + idx + '" class="inline-flex h-11 items-center px-2.5 text-xs text-ink-subtle transition hover:text-brick sm:h-9 sm:px-2">删除</button>' : '') +
      '</div>';
    }).join('');

    wrap.querySelectorAll('[data-tm-name]').forEach(function (inp) { inp.addEventListener('input', function () { tripMembers[Number(inp.dataset.tmName)].name = inp.value; renderTripPayersAndExpenses(); updateTripSplitOutput(); }); });
    wrap.querySelectorAll('[data-tm-jdate]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var idx = Number(inp.dataset.tmJdate);
        if (inp.value) {
          tripMembers[idx].joinDate = inp.value;
          if (tripMembers[idx].leaveDate < inp.value) tripMembers[idx].leaveDate = inp.value;
          renderTripSplit();
        }
      });
    });
    wrap.querySelectorAll('[data-tm-ldate]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var idx = Number(inp.dataset.tmLdate);
        if (inp.value) {
          tripMembers[idx].leaveDate = inp.value < tripMembers[idx].joinDate ? tripMembers[idx].joinDate : inp.value;
          renderTripSplit();
        }
      });
    });
    wrap.querySelectorAll('[data-tm-del]').forEach(function (btn) { btn.addEventListener('click', function () { tripMembers.splice(Number(btn.dataset.tmDel), 1); renderTripSplit(); }); });
    renderTripPayersAndExpenses();
    updateTripSplitOutput();
  }

  function renderTripPayersAndExpenses() {
    var payerSel = document.getElementById('tripExpPayer');
    var prevPayer = payerSel.value;
    payerSel.innerHTML = tripMembers.map(function (m) {
      return '<option value="' + PIIGuard.escapeHtml(m.id) + '">垫付：' + PIIGuard.escapeHtml(m.name) + '</option>';
    }).join('');
    if (prevPayer && tripMembers.some(function (m) { return m.id === prevPayer; })) payerSel.value = prevPayer;

    var modeLabels = { nights: '住宿逐晚分摊', days: '餐饮逐天分摊', equal: '全员均摊' };
    var expWrap = document.getElementById('tripExpensesWrap');
    var nameById = {};
    tripMembers.forEach(function (m) { nameById[m.id] = m.name; });
    expWrap.innerHTML = tripExpenses.map(function (ex, idx) {
      var spanText = ex.startDate ? (' · ' + ex.startDate.slice(5) + (ex.endDate ? '～' + ex.endDate.slice(5) : '')) : '';
      return '<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas/85 px-3.5 py-2.5 text-xs">' +
        '<div><span class="font-semibold text-ink">' + PIIGuard.escapeHtml(ex.title) + '</span> <span class="text-ink-muted">(' + PIIGuard.escapeHtml(nameById[ex.payerId] || '垫付') + ' · ' + (modeLabels[ex.mode] || '按天数') + spanText + ')</span></div>' +
        '<div class="flex items-center gap-3"><span class="font-mono font-bold text-ink tabular-nums">¥' + Number(ex.amount).toFixed(2) + '</span>' +
        '<button type="button" data-te-del="' + idx + '" class="text-ink-subtle transition hover:text-brick">删除</button></div>' +
      '</div>';
    }).join('') || '<p class="text-xs text-ink-subtle">暂无开销项目，可在上方表单添加</p>';
    expWrap.querySelectorAll('[data-te-del]').forEach(function (btn) {
      btn.addEventListener('click', function () { tripExpenses.splice(Number(btn.dataset.teDel), 1); renderTripPayersAndExpenses(); updateTripSplitOutput(); });
    });
  }

  function updateTripSplitOutput() {
    var r = Engines.calculateDynamicTripSplit({
      members: tripMembers,
      expenses: tripExpenses,
    });
    var memHtml = r.memberSummary.map(function (m) {
      var badge = m.netBalance > 0.01 ? '<span class="text-forest">应收 +¥' + m.netBalance.toFixed(2) + '</span>' : (m.netBalance < -0.01 ? '<span class="text-brick">应付 -¥' + Math.abs(m.netBalance).toFixed(2) + '</span>' : '<span class="text-ink-subtle">已结清</span>');
      var dateRange = (m.joinDate && m.leaveDate) ? (m.joinDate.slice(5) + '～' + m.leaveDate.slice(5)) : ('D' + m.joinDay + '–D' + m.leaveDay);
      return '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2.5 last:border-0">' +
        '<span><strong class="text-ink">' + PIIGuard.escapeHtml(m.name) + '</strong> <span class="text-ink-muted">(' + dateRange + ' · ' + m.activeDays + '天/' + m.activeNights + '晚 · 已垫 <span class="font-mono tabular-nums">¥' + m.totalPaid.toFixed(0) + '</span> / 应摊 <span class="font-mono tabular-nums">¥' + m.totalShare.toFixed(2) + '</span>)</span></span>' +
        '<span class="font-mono font-bold tabular-nums">' + badge + '</span>' +
      '</div>';
    }).join('');
    var nightHtml = (r.nightDetails && r.nightDetails.length)
      ? '<div class="mt-3 rounded-xl border border-line bg-canvas p-3.5 text-xs text-ink-muted">' +
          '<p class="mb-1.5 flex items-center gap-1.5 font-semibold text-ink">' + window.CampusIcons.iconSvg('bed', 'h-3.5 w-3.5 text-clay') + '<span>住宿逐晚核对（没住的人当晚 ¥0）：</span></p>' +
          r.nightDetails.map(function (nd) {
            return '<div class="py-0.5">' + PIIGuard.escapeHtml(nd.dateLabel) + '（' + PIIGuard.escapeHtml(nd.title) + ' <span class="font-mono tabular-nums">¥' + nd.nightCost.toFixed(2) + '</span>）：当晚入住 <strong class="text-ink">' + nd.guests.map(PIIGuard.escapeHtml).join('、') + '</strong>（' + nd.guests.length + '人，每人 <span class="font-mono tabular-nums">¥' + nd.perGuestCost.toFixed(2) + '</span>）</div>';
          }).join('') +
        '</div>'
      : '';
    var transferHtml = r.transfers.length
      ? r.transfers.map(function (t) {
          return '<span class="inline-flex items-center gap-1.5 rounded-full border border-clay-line bg-pill-warm px-3 py-1 text-xs font-medium text-ink"><strong>' + PIIGuard.escapeHtml(t.fromName) + '</strong> → <strong>' + PIIGuard.escapeHtml(t.toName) + '</strong> <strong class="font-mono font-semibold text-clay tabular-nums">¥' + t.amount.toFixed(2) + '</strong></span>';
        }).join(' ')
      : '<span class="text-ink-subtle">全部成员已两两结清，无需转账。</span>';

    var tripOutEl = document.getElementById('tripSplitResult');
    tripOutEl.innerHTML =
      '<div class="border-b border-line pb-3 text-ink-muted">' +
        '<span>出游总开销：<strong class="font-mono text-ink tabular-nums">¥' + r.grandTotal.toFixed(2) + '</strong>（总计 <span class="font-mono tabular-nums">' + r.totalPersonDays + '</span> 人天 · <span class="font-mono tabular-nums">' + r.totalPersonNights + '</span> 人晚）</span>' +
      '</div>' +
      (r.warning ? '<p class="my-2.5 flex items-center gap-1.5 rounded-xl border border-ochre-line bg-ochre-soft px-3 py-2 text-xs text-ochre">' + window.CampusIcons.iconSvg('alertTriangle', 'h-3.5 w-3.5 shrink-0 text-ochre') + '<span>' + PIIGuard.escapeHtml(r.warning) + '</span></p>' : '') +
      '<div class="pt-1">' + memHtml + '</div>' +
      nightHtml +
      '<div class="mt-3.5 border-t border-line pt-3"><p class="mb-2 flex items-center gap-1.5 font-semibold text-ink">' + window.CampusIcons.iconSvg('lightbulb', 'h-3.5 w-3.5 text-clay') + '<span>最简转账结算路径（最少转账次数）：</span></p><div class="flex flex-wrap gap-2">' + transferHtml + '</div></div>';
    triggerResultPulse(tripOutEl);
    latestStructuredCopyText.tripSplitResult =
      '【集体出游动态结算单】\n' +
      '总开销：¥' + r.grandTotal.toFixed(2) + '（' + r.totalPersonDays + ' 人天 · ' + r.totalPersonNights + ' 人晚）\n' +
      '成员分摊：\n' +
      r.memberSummary.map(function (m) {
        var st = m.netBalance > 0.01 ? ('应收 +¥' + m.netBalance.toFixed(2)) : (m.netBalance < -0.01 ? ('应付 -¥' + Math.abs(m.netBalance).toFixed(2)) : '已结清');
        return '- ' + m.name + '（' + m.activeDays + '天/' + m.activeNights + '晚，垫¥' + m.totalPaid.toFixed(0) + '，应摊¥' + m.totalShare.toFixed(2) + '）：' + st;
      }).join('\n') +
      '\n最简转账：\n' +
      (r.transfers.length ? r.transfers.map(function (t) { return '- ' + t.fromName + ' → ' + t.toName + ' ¥' + t.amount.toFixed(2); }).join('\n') : '- 已全部结清') +
      '\n—— 由「校园财智通」生成';
  }

  document.getElementById('tripLockFirstDateToggle').addEventListener('change', function () {
    renderTripSplit();
    if (this.checked) showToast('已锁定全员跟随第 1 人的加入与离开日期');
  });
  document.getElementById('addTripMemberBtn').addEventListener('click', function () {
    var first = tripMembers[0] || { joinDate: tripBaseDate, leaveDate: addDaysISO(tripBaseDate, 2) };
    tripMembers.push({ id: 'tm_' + Date.now(), name: '成员 ' + (tripMembers.length + 1), joinDate: first.joinDate, leaveDate: first.leaveDate });
    renderTripSplit();
  });
  document.getElementById('addTripExpForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var title = document.getElementById('tripExpTitle').value.trim() || '集体支出';
    var amt = parseFloat(document.getElementById('tripExpAmt').value);
    if (!(amt > 0)) { showToast('请输入有效费用金额'); return; }
    tripExpenses.push({
      id: 'te_' + Date.now(), title: title, amount: amt,
      payerId: document.getElementById('tripExpPayer').value, mode: document.getElementById('tripExpMode').value,
      startDate: document.getElementById('tripExpStart').value || '',
      endDate: document.getElementById('tripExpEnd').value || '',
    });
    document.getElementById('tripExpTitle').value = '';
    document.getElementById('tripExpAmt').value = '';
    document.getElementById('tripExpStart').value = '';
    document.getElementById('tripExpEnd').value = '';
    renderTripPayersAndExpenses();
    updateTripSplitOutput();
    showToast('已添加开销「' + title + '」¥' + amt.toFixed(2));
  });

  function renderSplitModule() {
    renderMealSplit();
    renderUtilSplit();
    renderTripSplit();
  }

  // ---------- 5H：跨境交换 / 留学汇率换算与手续费损耗器 ----------
  var FX_CACHE_KEY = 'campus_fintech_fx_cache_v1';
  var FX_CURRENCIES = [
    { code: 'CNY', name: '人民币', symbol: '¥' },
    { code: 'USD', name: '美元', symbol: '$' },
    { code: 'EUR', name: '欧元', symbol: '€' },
    { code: 'GBP', name: '英镑', symbol: '£' },
    { code: 'HKD', name: '港元', symbol: 'HK$' },
    { code: 'JPY', name: '日元', symbol: '¥' },
    { code: 'AUD', name: '澳元', symbol: 'A$' },
    { code: 'CAD', name: '加元', symbol: 'C$' },
    { code: 'SGD', name: '新加坡元', symbol: 'S$' },
    { code: 'KRW', name: '韩元', symbol: '₩' },
    { code: 'CHF', name: '瑞士法郎', symbol: 'CHF' },
    { code: 'MOP', name: '澳门元', symbol: 'MOP$' },
  ];
  var fxRatesState = {
    rates: {
      CNY: 1, USD: 0.1494, EUR: 0.1362, GBP: 0.1140, HKD: 1.1722,
      JPY: 23.88, AUD: 0.2240, CAD: 0.2141, SGD: 0.1928, KRW: 199.27, CHF: 0.1264, MOP: 1.207,
    },
    source: '参考基准汇率（离线初始值）',
    updatedAt: '',
    isLive: false,
  };
  var fxMidRateManualLock = false;

  (function loadCachedFxRates() {
    try {
      var raw = localStorage.getItem(FX_CACHE_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.rates && parsed.rates.USD > 0) {
        fxRatesState.rates = Object.assign({}, fxRatesState.rates, parsed.rates, { CNY: 1 });
        fxRatesState.source = parsed.source || '本地缓存公开汇率';
        fxRatesState.updatedAt = parsed.updatedAt || '';
        fxRatesState.isLive = !!parsed.isLive;
      }
    } catch (e) {}
  })();

  function getFxCnyPerUnit(code) {
    if (code === 'CNY') return 1;
    var perCny = Number(fxRatesState.rates[code]);
    return perCny > 0 ? (1 / perCny) : 1;
  }

  function formatRatePrecision(val) {
    if (!(val > 0)) return '0';
    if (val < 0.1) return val.toFixed(5);
    if (val < 20) return val.toFixed(4);
    return val.toFixed(2);
  }

  function initFxSelects() {
    var optsAll = FX_CURRENCIES.map(function (c) {
      return '<option value="' + c.code + '">' + c.code + ' · ' + c.name + '</option>';
    }).join('');
    var optsForeign = FX_CURRENCIES.filter(function (c) { return c.code !== 'CNY'; }).map(function (c) {
      return '<option value="' + c.code + '">' + c.code + ' · ' + c.name + '</option>';
    }).join('');

    var fromEl = document.getElementById('fxConvFrom');
    var toEl = document.getElementById('fxConvTo');
    var compCurEl = document.getElementById('fxCompCurrency');
    if (!fromEl.options.length) {
      fromEl.innerHTML = optsAll;
      toEl.innerHTML = optsAll;
      fromEl.value = 'USD';
      toEl.value = 'CNY';
    }
    if (!compCurEl.options.length) {
      compCurEl.innerHTML = optsForeign;
      compCurEl.value = 'USD';
      document.getElementById('fxCompMidRate').value = formatRatePrecision(getFxCnyPerUnit('USD'));
    }
  }

  function updateFxStatusBadge() {
    var badge = document.getElementById('fxRateStatusBadge');
    if (fxRatesState.isLive) {
      badge.className = 'inline-flex items-center gap-1.5 rounded-full border border-forest-line bg-forest-soft px-3 py-1 text-xs font-semibold text-forest';
      badge.innerHTML = window.CampusIcons.dotHtml('bg-forest') + '<span>' + PIIGuard.escapeHtml(fxRatesState.source + (fxRatesState.updatedAt ? ' · ' + fxRatesState.updatedAt : '')) + '</span>';
    } else {
      badge.className = 'rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-muted';
      badge.textContent = fxRatesState.source + '（可点击查询实时数据）';
    }
  }

  function renderFxQuickChips() {
    var hotCodes = ['USD', 'GBP', 'EUR', 'HKD', 'JPY', 'AUD', 'CAD', 'SGD', 'KRW'];
    var compCur = document.getElementById('fxCompCurrency').value;
    document.getElementById('fxQuickCurrencyChips').innerHTML = hotCodes.map(function (code) {
      var meta = FX_CURRENCIES.find(function (c) { return c.code === code; }) || { name: code };
      var cnyPerUnit = getFxCnyPerUnit(code);
      var labelRate = code === 'JPY' || code === 'KRW'
        ? ('100' + code + '≈¥' + (cnyPerUnit * 100).toFixed(2))
        : ('1' + code + '≈¥' + cnyPerUnit.toFixed(3));
      var isAct = compCur === code;
      return '<button type="button" aria-pressed="' + (isAct ? 'true' : 'false') + '" data-fx-chip="' + code + '" class="rounded-full border px-3 py-1 text-xs transition ' +
        (isAct ? 'border-clay-line bg-pill-warm font-semibold text-clay' : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink') + '">' +
        meta.name + ' <span class="font-mono tabular-nums">' + labelRate + '</span></button>';
    }).join('');

    document.querySelectorAll('[data-fx-chip]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = btn.getAttribute('data-fx-chip');
        document.getElementById('fxConvFrom').value = code;
        document.getElementById('fxConvTo').value = 'CNY';
        document.getElementById('fxCompCurrency').value = code;
        fxMidRateManualLock = false;
        syncCompCurrencyDefaults(code);
        renderFxModule();
      });
    });
  }

  function syncCompCurrencyDefaults(code) {
    if (!fxMidRateManualLock) {
      document.getElementById('fxCompMidRate').value = formatRatePrecision(getFxCnyPerUnit(code));
    }
    var usdRate = Number(fxRatesState.rates.USD) || 0.1494;
    var curRate = Number(fxRatesState.rates[code]) || usdRate;
    var approx25Usd = 25 * (curRate / usdRate);
    var defaultIntermediary = approx25Usd >= 1000
      ? Math.round(approx25Usd / 100) * 100
      : (approx25Usd >= 100 ? Math.round(approx25Usd / 10) * 10 : 25);
    document.getElementById('fxWireIntermediaryFee').value = defaultIntermediary;
  }

  function renderFxConverter() {
    var amount = Number(document.getElementById('fxConvAmount').value) || 0;
    var from = document.getElementById('fxConvFrom').value;
    var to = document.getElementById('fxConvTo').value;
    var res = Engines.convertCurrencyAmount({
      amount: amount, from: from, to: to, rates: fxRatesState.rates,
    });
    document.getElementById('fxConvResultValue').textContent =
      res.converted.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + to;
    document.getElementById('fxConvRateDetail').textContent =
      '参考中间价：1 ' + from + ' = ' + formatRatePrecision(res.unitRate) + ' ' + to +
      ' · 1 ' + to + ' = ' + formatRatePrecision(res.inverseRate) + ' ' + from;
  }

  function renderFxComparison() {
    var currency = document.getElementById('fxCompCurrency').value || 'USD';
    var r = Engines.analyzeCrossBorderFX({
      currency: currency,
      foreignAmount: document.getElementById('fxCompAmount').value,
      midRate: document.getElementById('fxCompMidRate').value,
      wireSpreadPct: document.getElementById('fxWireSpread').value,
      wireDomesticFeeCny: document.getElementById('fxWireDomesticFee').value,
      wireIntermediaryFeeForeign: document.getElementById('fxWireIntermediaryFee').value,
      cardSpreadPct: document.getElementById('fxCardSpread').value,
      cardFxFeePct: document.getElementById('fxCardFxFee').value,
      cardCashbackPct: document.getElementById('fxCardCashback').value,
      tpSpreadPct: document.getElementById('fxTpSpread').value,
      tpServiceFeePct: document.getElementById('fxTpServiceFee').value,
      tpFixedFeeCny: document.getElementById('fxTpFixedFee').value,
    });

    var curEsc = PIIGuard.escapeHtml(currency);
    var banner = document.getElementById('fxRecommendationBanner');
    banner.className = 'rounded-2xl border border-forest-line bg-surface p-5 text-[13px] leading-relaxed text-ink shadow-ambient';
    var breakEvenHtml = r.wireVsCardBreakEvenForeign
      ? '<p class="mt-2 flex items-start gap-1.5 text-xs text-ink-muted">' + window.CampusIcons.iconSvg('scale', 'mt-0.5 h-3.5 w-3.5 shrink-0 text-forest') + '<span><strong class="text-ink">电汇 vs 当前信用卡平衡点：</strong>约在 <strong class="font-mono text-forest tabular-nums">' + PIIGuard.escapeHtml(r.wireVsCardBreakEvenForeign.toLocaleString()) + ' ' + curEsc + '</strong> 以上时，电汇摊薄固定费后开始比当前设定信用卡更省钱；另外线下 POS 刷卡请务必拒绝人民币结算（避开 3%~5% <strong>DCC 动态货币转换</strong>坑）。</span></p>'
      : '<p class="mt-2 flex items-start gap-1.5 text-xs text-ink-muted">' + window.CampusIcons.iconSvg('shield', 'mt-0.5 h-3.5 w-3.5 shrink-0 text-forest') + '<span><strong class="text-ink">防坑提醒：</strong>境外线下/网站付款若弹出“按人民币(CNY)锁价结算”，往往暗含 3%~5% <strong>DCC 动态货币转换费</strong>，建议始终选择按当地外币计价扣款。</span></p>';

    banner.innerHTML =
      '<div class="flex flex-wrap items-center justify-between gap-2">' +
        '<span class="inline-flex items-center gap-1.5 font-semibold text-forest">' + window.CampusIcons.iconSvg('trophy', 'h-4 w-4 text-forest') + '<span>最佳换汇/支付建议：' + PIIGuard.escapeHtml(r.bestChannel.name) + '（实付 <span class="font-mono tabular-nums">¥' + PIIGuard.escapeHtml(r.bestChannel.totalCny.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + '</span>）</span></span>' +
        '<span class="rounded-full bg-forest px-3 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">比最贵方案立省 ¥' + PIIGuard.escapeHtml(r.savingsVsWorstCny.toFixed(2)) + '</span>' +
      '</div>' +
      '<p class="mt-2 text-ink">' + PIIGuard.escapeHtml(r.advice) + '</p>' +
      '<p class="mt-1.5 font-mono text-xs text-ink-muted tabular-nums">零损耗中间价理想基准：' + PIIGuard.escapeHtml(r.foreignAmount.toLocaleString()) + ' ' + curEsc + ' = ¥' + PIIGuard.escapeHtml(r.midBenchmarkCny.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + '（1 ' + curEsc + ' = ' + PIIGuard.escapeHtml(formatRatePrecision(r.midRate)) + ' CNY）</p>' +
      breakEvenHtml;

    document.getElementById('fxComparisonCards').innerHTML = r.channels.map(function (ch) {
      var isBest = ch.id === r.bestChannelId;
      var isWorst = ch.id === r.worstChannel.id && r.savingsVsWorstCny > 0.01;
      var cardCls = isBest
        ? 'rounded-2xl border border-forest ring-1 ring-forest/20 bg-surface p-5 text-xs shadow-ambient'
        : (isWorst ? 'rounded-2xl border border-brick-line bg-surface p-5 text-xs shadow-ambient' : 'rounded-2xl border border-line bg-surface p-5 text-xs shadow-ambient');
      var badgeHtml = isBest
        ? '<span class="inline-flex items-center gap-1 rounded-full bg-forest px-2.5 py-0.5 text-[11px] font-semibold text-white">' + window.CampusIcons.iconSvg('trophy', 'h-3 w-3') + '最省选择</span>'
        : (isWorst ? '<span class="rounded-full bg-brick-soft px-2.5 py-0.5 text-[11px] font-semibold text-brick">损耗最高</span>'
          : '<span class="rounded-full bg-tonal px-2.5 py-0.5 text-[11px] font-medium text-ink-muted">' + PIIGuard.escapeHtml(ch.shortTag) + '</span>');

      var diffBest = ch.totalCny - r.bestChannel.totalCny;
      var spreadPctBar = ch.totalCny > 0 ? Math.max(0, Math.min(100, (Math.max(0, ch.exchangeSpreadLossCny) / ch.totalCny) * 100 * 6)) : 0;
      var barColorCls = isBest ? 'bg-forest' : (isWorst ? 'bg-brick' : 'bg-ochre');
      return '<div class="' + cardCls + '">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<p class="text-[13px] font-semibold text-ink">' + PIIGuard.escapeHtml(ch.name) + '</p>' + badgeHtml +
        '</div>' +
        '<p class="mt-3 text-xs text-ink-subtle">真实人民币总成本</p>' +
        '<p class="mt-0.5 font-mono text-2xl font-bold tabular-nums ' + (isBest ? 'text-forest' : 'text-ink') + '">¥' + PIIGuard.escapeHtml(ch.totalCny.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + '</p>' +
        '<div class="mt-3 space-y-1.5 border-t border-line pt-2.5 text-xs">' +
          '<div class="flex justify-between"><span class="text-ink-muted">含费综合汇率</span><span class="font-mono font-semibold text-ink tabular-nums">1 ' + curEsc + ' = ' + PIIGuard.escapeHtml(formatRatePrecision(ch.allInRate)) + ' CNY</span></div>' +
          '<div class="flex justify-between"><span class="text-ink-muted">相比中间价多花</span><span class="font-mono font-semibold tabular-nums ' + (ch.extraLossCny > 0 ? 'text-brick' : 'text-forest') + '">+¥' + ch.extraLossCny.toFixed(2) + ' (' + ch.lossPct.toFixed(2) + '%)</span></div>' +
          '<div class="flex justify-between"><span class="text-ink-muted">较最优多支成本</span><span class="font-mono text-ink-muted tabular-nums">' + (isBest ? '基准最优 (¥0)' : '+¥' + diffBest.toFixed(2)) + '</span></div>' +
        '</div>' +
        '<div class="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-tonal">' +
          '<div class="h-full rounded-full ' + barColorCls + '" style="width:' + Math.min(100, Math.max(4, ch.lossPct * 10 + spreadPctBar * 0.2)).toFixed(0) + '%"></div>' +
        '</div>' +
        '<p class="mt-2.5 text-xs leading-relaxed text-ink-subtle">' + PIIGuard.escapeHtml(ch.breakdownNote) + '</p>' +
      '</div>';
    }).join('');

    triggerResultPulse(banner);

    latestStructuredCopyText.fx =
      '【跨境换汇总成本对比 · ' + r.foreignAmount.toLocaleString() + ' ' + currency + '】\n' +
      '参考中间价：1 ' + currency + ' = ' + formatRatePrecision(r.midRate) + ' CNY（基准 ¥' + r.midBenchmarkCny.toFixed(2) + '）\n' +
      '最佳通道：' + r.bestChannel.name + '（实付 ¥' + r.bestChannel.totalCny.toFixed(2) + '，比最贵省 ¥' + r.savingsVsWorstCny.toFixed(2) + '）\n' +
      r.channels.map(function (ch) {
        return '- ' + ch.name + '：实付 ¥' + ch.totalCny.toFixed(2) + '（损耗 +' + ch.lossPct.toFixed(2) + '%｜' + ch.breakdownNote + '）';
      }).join('\n') +
      '\n—— 由「校园财智通」生成';
  }

  function renderFxModule() {
    initFxSelects();
    updateFxStatusBadge();
    renderFxQuickChips();
    renderFxConverter();
    renderFxComparison();
  }

  async function fetchJsonWithTimeout(url, timeoutMs) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 8000) : null;
    try {
      var res = await fetch(url, { signal: controller ? controller.signal : undefined });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchPublicExchangeRates() {
    var btn = document.getElementById('fxRefreshRatesBtn');
    var origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = window.CampusIcons.iconSvg('refresh', 'h-3.5 w-3.5 animate-spin text-clay') + '<span>查询公开汇率中...</span>';
    try {
      var nextRates = null;
      var sourceLabel = '';
      var updatedText = '';
      try {
        var d1 = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/CNY', 8000);
        if (!d1 || !d1.rates || !(d1.rates.USD > 0)) throw new Error('er-api invalid');
        nextRates = d1.rates;
        sourceLabel = 'open.er-api.com 公开汇率';
        updatedText = d1.time_last_update_utc ? String(d1.time_last_update_utc).slice(0, 16) : new Date().toLocaleDateString();
      } catch (err1) {
        var d2 = await fetchJsonWithTimeout('https://api.frankfurter.dev/v1/latest?base=CNY', 8000);
        if (!d2 || !d2.rates || !(d2.rates.USD > 0)) throw new Error('frankfurter invalid');
        nextRates = d2.rates;
        sourceLabel = 'frankfurter.dev 央行参考汇率';
        updatedText = d2.date || new Date().toLocaleDateString();
      }

      var whitelistedRates = Object.assign({}, fxRatesState.rates);
      FX_CURRENCIES.forEach(function (c) {
        if (c.code === 'CNY') { whitelistedRates.CNY = 1; return; }
        var val = Number(nextRates[c.code]);
        if (isFinite(val) && val > 0) whitelistedRates[c.code] = val;
      });
      fxRatesState.rates = whitelistedRates;
      fxRatesState.source = sourceLabel;
      fxRatesState.updatedAt = updatedText;
      fxRatesState.isLive = true;
      try { localStorage.setItem(FX_CACHE_KEY, JSON.stringify(fxRatesState)); } catch (e) {}

      if (!fxMidRateManualLock) {
        var cur = document.getElementById('fxCompCurrency').value || 'USD';
        document.getElementById('fxCompMidRate').value = formatRatePrecision(getFxCnyPerUnit(cur));
      }
      renderFxModule();
      showToast('已成功从 ' + sourceLabel + ' 更新实时汇率');
    } catch (err) {
      showToast('公开汇率请求受限，当前继续使用本地参考汇率（也可手动填入中间价）');
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }

  document.getElementById('fxRefreshRatesBtn').addEventListener('click', fetchPublicExchangeRates);
  document.getElementById('fxConvSwapBtn').addEventListener('click', function () {
    var f = document.getElementById('fxConvFrom');
    var t = document.getElementById('fxConvTo');
    var tmp = f.value;
    f.value = t.value;
    t.value = tmp;
    renderFxConverter();
  });
  document.getElementById('fxSyncToCompareBtn').addEventListener('click', function () {
    var amount = Number(document.getElementById('fxConvAmount').value) || 0;
    var from = document.getElementById('fxConvFrom').value;
    var to = document.getElementById('fxConvTo').value;
    var targetCur = from !== 'CNY' ? from : (to !== 'CNY' ? to : 'USD');
    var targetAmt = from !== 'CNY'
      ? amount
      : Engines.convertCurrencyAmount({ amount: amount, from: from, to: targetCur, rates: fxRatesState.rates }).converted;
    document.getElementById('fxCompCurrency').value = targetCur;
    document.getElementById('fxCompAmount').value = Math.max(0.01, targetAmt || 1000).toFixed(2);
    fxMidRateManualLock = false;
    syncCompCurrencyDefaults(targetCur);
    renderFxModule();
    showToast('已同步 ' + targetAmt.toFixed(2) + ' ' + targetCur + ' 到通道损耗对比');
  });
  ['fxConvAmount', 'fxConvFrom', 'fxConvTo'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', renderFxConverter);
    document.getElementById(id).addEventListener('change', renderFxConverter);
  });
  document.getElementById('fxCompCurrency').addEventListener('change', function () {
    fxMidRateManualLock = false;
    syncCompCurrencyDefaults(this.value);
    renderFxModule();
  });
  document.getElementById('fxCompMidRate').addEventListener('input', function () {
    fxMidRateManualLock = true;
    renderFxComparison();
  });
  document.getElementById('fxUsePublicRateBtn').addEventListener('click', function () {
    fxMidRateManualLock = false;
    var cur = document.getElementById('fxCompCurrency').value || 'USD';
    document.getElementById('fxCompMidRate').value = formatRatePrecision(getFxCnyPerUnit(cur));
    renderFxComparison();
    showToast('已恢复为公开基准中间价');
  });
  document.querySelectorAll('.fx-cardfee-chip').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.getElementById('fxCardFxFee').value = btn.getAttribute('data-card-fxfee');
      renderFxComparison();
    });
  });
  document.getElementById('fxPresetTuitionBtn').addEventListener('click', function () {
    document.getElementById('fxCompAmount').value = 10000;
    document.getElementById('fxCardFxFee').value = 1.75;
    document.getElementById('fxWireDomesticFee').value = 150;
    syncCompCurrencyDefaults(document.getElementById('fxCompCurrency').value);
    renderFxComparison();
  });
  document.getElementById('fxPresetLivingBtn').addEventListener('click', function () {
    document.getElementById('fxCompAmount').value = 3000;
    document.getElementById('fxCardFxFee').value = 1.5;
    document.getElementById('fxWireDomesticFee').value = 100;
    syncCompCurrencyDefaults(document.getElementById('fxCompCurrency').value);
    renderFxComparison();
  });
  document.getElementById('fxPresetDailyBtn').addEventListener('click', function () {
    document.getElementById('fxCompAmount').value = 500;
    document.getElementById('fxCardFxFee').value = 1.5;
    document.getElementById('fxWireDomesticFee').value = 150;
    syncCompCurrencyDefaults(document.getElementById('fxCompCurrency').value);
    renderFxComparison();
  });
  [
    'fxCompAmount', 'fxWireSpread', 'fxWireDomesticFee', 'fxWireIntermediaryFee',
    'fxCardSpread', 'fxCardFxFee', 'fxCardCashback',
    'fxTpSpread', 'fxTpServiceFee', 'fxTpFixedFee',
  ].forEach(function (id) {
    document.getElementById(id).addEventListener('input', renderFxComparison);
  });

  function renderCompoundChart() {
    var sim = Engines.simulateCompoundInflation({
      principal: document.getElementById('cmpPrincipal').value,
      monthlyDeposit: document.getElementById('cmpMonthly').value,
      nominalRate: document.getElementById('cmpRate').value,
      inflationRate: document.getElementById('cmpInflation').value,
      years: document.getElementById('cmpYears').value,
    });
    document.getElementById('cmpYearsLabel').textContent = sim.labels.length - 1;
    document.getElementById('cmpFisherOut').textContent = sim.fisherRealRate.toFixed(2) + '%';
    document.getElementById('cmpNominalOut').textContent = '¥' + sim.finalNominal.toLocaleString();
    document.getElementById('cmpRealOut').textContent = '¥' + sim.finalReal.toLocaleString();
    document.getElementById('cmpSummaryLine').textContent =
      '累计本金投入 ¥' + sim.totalPrincipal.toLocaleString() + '，名义复利收益 ¥' + sim.nominalGain.toLocaleString() +
      '；受通胀影响，购买力相当于今日 ¥' + sim.finalReal.toLocaleString() + '（缩水 ¥' + sim.inflationErosion.toLocaleString() + '）。';

    var ct = getChartThemeColors();
    var isCmpVisible = !workspaceViewEl.classList.contains('hidden') && activeWorkspaceModule === 'calculator' && activeSubViews.calculator === 'compound';
    if (typeof Chart !== 'undefined') {
      if (isCmpVisible) {
        document.getElementById('compoundChartBox').classList.remove('hidden');
        document.getElementById('compoundFallbackTable').classList.add('hidden');
        var ctx = document.getElementById('compoundChart');
        if (compoundChartInst) {
          compoundChartInst.data.labels = sim.labels;
          compoundChartInst.data.datasets[0].data = sim.nomSeries;
          compoundChartInst.data.datasets[0].borderColor = ct.lineNom;
          compoundChartInst.data.datasets[0].backgroundColor = ct.lineNomBg;
          compoundChartInst.data.datasets[1].data = sim.realSeries;
          compoundChartInst.data.datasets[1].borderColor = ct.lineReal;
          compoundChartInst.data.datasets[2].data = sim.principalSeries;
          compoundChartInst.data.datasets[2].borderColor = ct.linePrincipal;
          compoundChartInst.options.plugins.legend.labels.color = ct.tickText;
          compoundChartInst.options.scales.x.ticks.color = ct.tickText;
          compoundChartInst.options.scales.y.grid.color = ct.gridColor;
          compoundChartInst.options.scales.y.ticks.color = ct.tickMuted;
          Object.assign(compoundChartInst.options.plugins.tooltip, ct.tooltip);
          compoundChartInst.update('none');
        } else {
          compoundChartInst = new Chart(ctx, {
            type: 'line',
            data: {
              labels: sim.labels,
              datasets: [
                { label: '名义资产总额', data: sim.nomSeries, borderColor: ct.lineNom, backgroundColor: ct.lineNomBg, borderWidth: 2, fill: true, tension: 0.28, pointRadius: 2, pointHoverRadius: 5 },
                { label: '扣除通胀实际购买力', data: sim.realSeries, borderColor: ct.lineReal, borderWidth: 2, borderDash: [5, 4], tension: 0.28, pointRadius: 2, pointHoverRadius: 5 },
                { label: '累计投入本金', data: sim.principalSeries, borderColor: ct.linePrincipal, borderWidth: 1.5, borderDash: [2, 3], tension: 0.1, pointRadius: 1, pointHoverRadius: 4 },
              ],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              layout: { padding: { top: 8, right: 10, bottom: 2, left: 2 } },
              interaction: { mode: 'index', intersect: false },
              plugins: {
                legend: { position: 'top', labels: { color: ct.tickText, boxWidth: 10, font: { family: ct.sansFont, size: 11 } } },
                tooltip: Object.assign({}, ct.tooltip, {
                  callbacks: {
                    label: function (tooltipCtx) {
                      return ' ' + tooltipCtx.dataset.label + ': ¥' + Math.round(Number(tooltipCtx.parsed.y) || 0).toLocaleString();
                    },
                  },
                }),
              },
              scales: {
                x: {
                  border: { display: false },
                  grid: { display: false },
                  ticks: { color: ct.tickText, font: { family: ct.sansFont, size: 11 } },
                },
                y: {
                  beginAtZero: true,
                  border: { display: false },
                  grid: { color: ct.gridColor },
                  ticks: {
                    color: ct.tickMuted,
                    font: { family: ct.monoFont, size: 11 },
                    callback: function (v) {
                      var n = Number(v) || 0;
                      return n >= 10000 ? ('¥' + (n / 10000).toFixed(1) + '万') : ('¥' + n.toLocaleString());
                    },
                  },
                },
              },
            },
          });
        }
      }
    } else {
      document.getElementById('compoundChartBox').classList.add('hidden');
      var tbl = document.getElementById('compoundFallbackTable');
      tbl.classList.remove('hidden');
      tbl.innerHTML = '<table class="min-w-full divide-y divide-line text-left"><thead class="text-ink-subtle"><tr><th class="py-2">年份</th><th class="py-2">累计本金</th><th class="py-2">名义总额</th><th class="py-2">实际购买力</th></tr></thead><tbody class="divide-y divide-line font-mono tabular-nums">' +
        sim.labels.map(function (lb, idx) {
          return '<tr><td class="py-1.5 font-sans text-ink-muted">' + lb + '</td><td class="text-ink">¥' + sim.principalSeries[idx].toLocaleString() + '</td><td class="text-clay">¥' + sim.nomSeries[idx].toLocaleString() + '</td><td class="text-forest">¥' + sim.realSeries[idx].toLocaleString() + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
  }
  ['cmpPrincipal', 'cmpMonthly', 'cmpRate', 'cmpInflation', 'cmpYears'].forEach(function (id) { document.getElementById(id).addEventListener('input', renderCompoundChart); });

  // ---------- 备份导入导出与重置 ----------
  function renderAllWorkspace() {
    markAllModulesDirty();
    updateApiStatusBadge();
    updateWorkspaceSummaryBar();
    updateOnboardingBanner();
    if (!workspaceViewEl.classList.contains('hidden')) {
      renderActiveWorkspaceView(true);
    }
  }

  document.getElementById('exportJsonBtn').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'campus_fintech_backup_' + formatLocalYMD() + '.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出 JSON 本地备份');
  });

  document.getElementById('importJsonInput').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('备份文件超过 2MB 上限，请确认导入的是校园财智通 JSON 备份');
      e.target.value = '';
      return;
    }
    var reader = new FileReader();
    reader.onload = function (ev) {
      try {
        var parsed = JSON.parse(String(ev.target.result));
        if (!parsed || typeof parsed !== 'object' || !parsed.budget || !Array.isArray(parsed.transactions)) throw new Error('Invalid format');
        store = normalizeStore(parsed); saveStore(); renderAllWorkspace();
        showToast('已成功从 JSON 恢复账本与打卡数据');
      } catch (err) { showToast('导入失败：JSON 格式不符合规范'); }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  function loadCampusSampleStore() {
    var today = new Date();
    var ym = formatLocalYM(today);
    var mkDay = function (d) {
      var clamped = Math.max(1, Math.min(28, d));
      return ym + '-' + (clamped < 10 ? '0' + clamped : String(clamped));
    };
    var base = getDefaultStore();
    base.budget.monthlyLimit = 1600;
    base.budget.currentMonth = ym;
    base.budget.subscriptions = [
      { id: 'sub_sample_1', name: '校园宽带月租', amount: 30, billingDay: 5, category: '交通', active: true },
      { id: 'sub_sample_2', name: '云盘与学习工具', amount: 18, billingDay: 12, category: '学习', active: true },
    ];
    base.incomes = [
      { id: 'inc_sample_1', date: mkDay(1), source: '生活费', amount: 1600, note: ym + ' 家庭生活费' },
      { id: 'inc_sample_2', date: mkDay(10), source: '兼职实习', amount: 480, note: '院系助管补贴' },
    ];
    base.transactions = [
      { id: 'tx_sample_1', date: mkDay(2), amount: 268, category: '餐饮', type: 'rigid', isLatteFactor: false, note: '食堂日常餐卡充值' },
      { id: 'tx_sample_2', date: mkDay(3), amount: 64, category: '学习', type: 'rigid', isLatteFactor: false, note: '专业课讲义与四六级真题' },
      { id: 'tx_sample_3', date: mkDay(5), amount: 19, category: '饮品零食', type: 'elastic', isLatteFactor: true, note: '图书馆瑞幸冰美式' },
      { id: 'tx_sample_4', date: mkDay(7), amount: 145, category: '娱乐', type: 'elastic', isLatteFactor: false, note: '宿舍周末聚餐 AA' },
      { id: 'tx_sample_5', date: mkDay(9), amount: 28, category: '交通', type: 'rigid', isLatteFactor: false, note: '校际地铁通勤与话费' },
      { id: 'tx_sample_6', date: mkDay(12), amount: 34, category: '饮品零食', type: 'elastic', isLatteFactor: true, note: '夜宵与气泡水奶茶' },
      { id: 'tx_sample_7', date: mkDay(15), amount: 186, category: '购物', type: 'elastic', isLatteFactor: false, note: '宿舍生活日用补货' },
    ];
    base.savingGoals[0].goalName = '毕业旅行 / 备考备用金';
    base.savingGoals[0].checkedPeriods = [1, 2, 3, 4, 5, 6, 7, 8];
    base.balanceSheet = {
      updatedAt: formatLocalYMD(today),
      liquidAssets: 3650,
      realizableAssets: 1900,
      shortTermDebt: 620,
      longTermStudentLoan: 8000,
      details: { wechat: 950, alipay: 1400, bank: 1300, device: 1500, books: 400, huabei: 420, baitiao: 200 },
    };
    store = normalizeStore(base);
    saveStore();
    lastAlertLevel = null;
    lastMilestonePct = 0;
    if (dataMenuEl) dataMenuEl.open = false;
    renderAllWorkspace();
    showToast('已载入校园典型收支、存钱与资产样板账本');
  }
  document.getElementById('loadSampleDataBtn').addEventListener('click', loadCampusSampleStore);
  document.getElementById('emptyLoadSampleBtn').addEventListener('click', loadCampusSampleStore);
  var onboardingSampleBtn = document.getElementById('onboardingLoadSampleBtn');
  if (onboardingSampleBtn) onboardingSampleBtn.addEventListener('click', loadCampusSampleStore);

  var resizeLegendTimer = null;
  window.addEventListener('resize', function () {
    if (!expenseChartInst) return;
    clearTimeout(resizeLegendTimer);
    resizeLegendTimer = setTimeout(function () {
      var nextPos = window.innerWidth < 640 ? 'bottom' : 'right';
      if (expenseChartInst.options.plugins.legend.position !== nextPos) {
        expenseChartInst.options.plugins.legend.position = nextPos;
        expenseChartInst.update('none');
      }
    }, 120);
  });

  document.getElementById('resetStoreBtn').addEventListener('click', function () {
    if (!confirmArm(this, '再点一次确认清空')) return;
    dataMenuEl.open = false;
    store = getDefaultStore(); saveStore();
    lastAlertLevel = null; lastMilestonePct = 0;
    document.getElementById('monthDayInput').value = new Date().getDate();
    document.getElementById('budgetLinkageNotice').classList.add('hidden');
    try { sessionStorage.removeItem('campus_onboarding_dismissed'); } catch (e) {}
    renderAllWorkspace();
    showToast('已重置为初始默认账本');
  });

  // 首屏轻量初始化：仅激活当前可见视图，工作台各模块按需懒渲染
  document.getElementById('monthDayInput').value = new Date().getDate();
  updateThemeToggleButtons();
  updateApiStatusBadge();
  updateHomeIRR(false);
  renderQaWelcome();
  applyRouteFromLocation();
})();
