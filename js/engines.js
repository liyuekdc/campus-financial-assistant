(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CampusEngines = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_LPR = 3.1;

  function formatLocalYMD(d) {
    var dt = d instanceof Date ? d : new Date();
    var y = dt.getFullYear();
    var m = String(dt.getMonth() + 1).padStart(2, '0');
    var day = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  /**
   * 1. 牛顿-拉夫逊迭代法求解分期月度内部收益率 (Monthly IRR)
   */
  function solveMonthlyIRR(received, periods, payment) {
    if (!(received > 0) || !(periods > 0) || !(payment > 0)) return 0;
    if (payment * periods <= received) return 0;

    function npv(r) {
      var val = received;
      for (var t = 1; t <= periods; t++) {
        val -= payment / Math.pow(1 + r, t);
      }
      return val;
    }

    var guess = Math.min(2.0, Math.max(0.002, ((payment * periods) / received - 1) / Math.max(1, periods * 0.5)));
    var r = guess;
    for (var iter = 0; iter < 80; iter++) {
      var f = received;
      var df = 0;
      for (var t = 1; t <= periods; t++) {
        var factor = Math.pow(1 + r, t);
        f -= payment / factor;
        df += (t * payment) / (factor * (1 + r));
      }
      if (Math.abs(f) < 1e-10) return r;
      if (Math.abs(df) < 1e-12) break;
      var nextR = r - f / df;
      if (!isFinite(nextR) || nextR <= -0.99 || nextR > 10) break;
      if (Math.abs(nextR - r) < 1e-10) return nextR;
      r = nextR;
    }

    // 二分法兜底确保必定收敛
    var low = 0;
    var high = 5.0;
    for (var b = 0; b < 80; b++) {
      var mid = (low + high) / 2;
      if (npv(mid) < 0) low = mid;
      else high = mid;
    }
    return (low + high) / 2;
  }

  function analyzeLoanIRR(opts) {
    var nominal = Number(opts && opts.nominal) || 0;
    var received = Number(opts && opts.received) || 0;
    var periods = Math.floor(Number(opts && opts.periods) || 0);
    var payment = Number(opts && opts.payment) || 0;
    var rawLpr = (opts && opts.lpr !== undefined && opts.lpr !== null && String(opts.lpr).trim() !== '')
      ? Number(opts.lpr)
      : NaN;
    var lpr = (isFinite(rawLpr) && rawLpr > 0) ? rawLpr : DEFAULT_LPR;
    var redline = lpr * 4;
    var totalPayment = payment * periods;

    if (!(received > 0) || !(periods > 0) || !(payment > 0) || totalPayment <= received) {
      return {
        status: 'invalid',
        monthlyRate: 0,
        aprIrr: 0,
        effIrr: 0,
        totalPayment: totalPayment,
        totalCost: Math.max(0, totalPayment - received),
        feeCut: Math.max(0, nominal - received),
        surfaceRate: 0,
        lpr: lpr,
        redline: redline,
      };
    }

    var mRate = solveMonthlyIRR(received, periods, payment);
    var aprIrr = mRate * 12 * 100;
    var effIrr = (Math.pow(1 + mRate, 12) - 1) * 100;
    var feeCut = Math.max(0, nominal - received);
    var totalCost = totalPayment - received;
    var surfaceRate = nominal > 0 ? ((totalPayment - nominal) / nominal) * (12 / periods) * 100 : 0;

    return {
      status: aprIrr > redline ? 'over' : 'ok',
      monthlyRate: mRate,
      aprIrr: aprIrr,
      effIrr: effIrr,
      totalPayment: totalPayment,
      totalCost: totalCost,
      feeCut: feeCut,
      surfaceRate: surfaceRate,
      lpr: lpr,
      redline: redline,
    };
  }

  /**
   * 等额本息 vs 等额本金还款对比
   */
  function compareMortgageMethods(opts) {
    var principal = Math.max(0, Number(opts && opts.principal) || 0);
    var annualRate = Math.max(0, Number(opts && opts.annualRate) || 0);
    var months = Math.max(1, Math.floor(Number(opts && opts.months) || 12));
    var mRate = annualRate / 100 / 12;

    var eqMonthly = 0;
    var eqTotal = principal;
    var eqInterest = 0;
    if (mRate === 0) {
      eqMonthly = principal / months;
    } else {
      var factor = Math.pow(1 + mRate, months);
      eqMonthly = (principal * mRate * factor) / (factor - 1);
      eqTotal = eqMonthly * months;
      eqInterest = eqTotal - principal;
    }

    var pPerMonth = principal / months;
    var firstMonth = pPerMonth + principal * mRate;
    var lastMonth = pPerMonth + pPerMonth * mRate;
    var monthlyDecrease = pPerMonth * mRate;
    var epInterest = ((months + 1) * principal * mRate) / 2;
    var epTotal = principal + epInterest;

    return {
      equalInstallment: {
        monthlyPayment: eqMonthly,
        totalInterest: eqInterest,
        totalPayment: eqTotal,
      },
      equalPrincipal: {
        firstMonthPayment: firstMonth,
        lastMonthPayment: lastMonth,
        monthlyDecrease: monthlyDecrease,
        totalInterest: epInterest,
        totalPayment: epTotal,
      },
      interestSaved: eqInterest - epInterest,
    };
  }

  /**
   * 2. 大学生实习劳务报酬预扣与年度综合所得汇算退税测算
   */
  function calculateInternshipTaxRefund(opts) {
    var monthlyWage = Math.max(0, Number(opts && opts.monthlyWage) || 0);
    var months = Math.min(12, Math.max(0, Math.floor(Number(opts && opts.months) || 0)));
    var otherIncome = Math.max(0, Number(opts && opts.otherIncome) || 0);
    var deductions = Math.max(0, Number(opts && opts.deductions) || 0);

    var mWithheld = 0;
    if (monthlyWage > 800 && monthlyWage <= 4000) {
      mWithheld = (monthlyWage - 800) * 0.2;
    } else if (monthlyWage > 4000) {
      var taxableM = monthlyWage * 0.8;
      if (taxableM <= 20000) mWithheld = taxableM * 0.2;
      else if (taxableM <= 50000) mWithheld = taxableM * 0.3 - 2000;
      else mWithheld = taxableM * 0.4 - 7000;
    }

    var totalWithheld = mWithheld * months;
    var grossInternship = monthlyWage * months;
    var annualIncluded = grossInternship * 0.8 + otherIncome;
    var taxableY = Math.max(0, annualIncluded - 60000 - deductions);

    var finalTax = 0;
    if (taxableY > 0) {
      if (taxableY <= 36000) finalTax = taxableY * 0.03;
      else if (taxableY <= 144000) finalTax = taxableY * 0.10 - 2520;
      else if (taxableY <= 300000) finalTax = taxableY * 0.20 - 16920;
      else if (taxableY <= 420000) finalTax = taxableY * 0.25 - 31920;
      else if (taxableY <= 660000) finalTax = taxableY * 0.30 - 52920;
      else if (taxableY <= 960000) finalTax = taxableY * 0.35 - 85920;
      else finalTax = taxableY * 0.45 - 181920;
      finalTax = Math.max(0, finalTax);
    }

    var refund = Math.max(0, totalWithheld - finalTax);
    var extraPay = Math.max(0, finalTax - totalWithheld);

    return {
      monthlyWithheld: mWithheld,
      totalWithheld: totalWithheld,
      grossInternship: grossInternship,
      annualIncluded: annualIncluded,
      taxableY: taxableY,
      finalTax: finalTax,
      refund: refund,
      extraPay: extraPay,
    };
  }

  /**
   * 2.1 免息分期 vs 全款立减对比测算
   */
  function analyzeInterestFreeInstallment(opts) {
    var originalPrice = Math.max(0, Number(opts && opts.originalPrice) || 0);
    var periods = Math.max(1, Math.min(60, Math.floor(Number(opts && opts.periods) || 12)));
    var fullDiscount = Math.max(0, Math.min(originalPrice * 0.99, Number(opts && opts.fullDiscount) || 0));
    var investYieldPct = Math.max(0, Number(opts && opts.investYieldPct) || 2.5);

    var fullPay = Math.max(0, originalPrice - fullDiscount);
    var monthlyPay = originalPrice > 0 ? originalPrice / periods : 0;
    var mYield = investYieldPct / 100 / 12;

    var pvInstallments = 0;
    for (var t = 1; t <= periods; t++) {
      pvInstallments += monthlyPay / Math.pow(1 + mYield, t);
    }

    var impliedMonthlyIrr = fullDiscount > 0 && fullPay > 0 ? solveMonthlyIRR(fullPay, periods, monthlyPay) : 0;
    var impliedAprIrr = impliedMonthlyIrr * 12 * 100;
    var impliedEffIrr = (Math.pow(1 + impliedMonthlyIrr, 12) - 1) * 100;
    var installmentNetAdvantage = fullPay - pvInstallments; // >0 表示分期更省（现值视角），<0 表示全款更省

    var recommendation = 'installment';
    if (fullDiscount > 0 && impliedAprIrr > investYieldPct) {
      recommendation = 'full';
    }

    return {
      originalPrice: originalPrice,
      periods: periods,
      fullDiscount: fullDiscount,
      fullPay: fullPay,
      monthlyPay: monthlyPay,
      investYieldPct: investYieldPct,
      impliedAprIrr: impliedAprIrr,
      impliedEffIrr: impliedEffIrr,
      pvInstallments: pvInstallments,
      installmentNetAdvantage: installmentNetAdvantage,
      fullNetAdvantage: -installmentNetAdvantage,
      recommendation: recommendation,
    };
  }

  /**
   * 2.2 大学生实习/兼职/奖学金税费差异对比
   */
  function calcProgressiveTax(taxableY) {
    if (!(taxableY > 0)) return 0;
    var tax = 0;
    if (taxableY <= 36000) tax = taxableY * 0.03;
    else if (taxableY <= 144000) tax = taxableY * 0.10 - 2520;
    else if (taxableY <= 300000) tax = taxableY * 0.20 - 16920;
    else if (taxableY <= 420000) tax = taxableY * 0.25 - 31920;
    else if (taxableY <= 660000) tax = taxableY * 0.30 - 52920;
    else if (taxableY <= 960000) tax = taxableY * 0.35 - 85920;
    else tax = taxableY * 0.45 - 181920;
    return Math.max(0, tax);
  }

  function compareIncomeTaxModes(opts) {
    var monthlyIncome = Math.max(0, Number(opts && opts.monthlyIncome) || 0);
    var months = Math.min(12, Math.max(1, Math.floor(Number(opts && opts.months) || 4)));
    var socialMonthly = Math.max(0, Number(opts && opts.socialInsuranceMonthly) || 0);
    var otherAnnual = Math.max(0, Number(opts && opts.otherAnnualIncome) || 0);
    var specialDed = Math.max(0, Number(opts && opts.specialDeductions) || 0);

    var grossTotal = monthlyIncome * months;
    var socialTotal = socialMonthly * months;

    // 1) 工资薪金（累计预扣法：每月减除5000+个人五险一金）
    var salaryWithheld = 0;
    var prevCumTax = 0;
    for (var m = 1; m <= months; m++) {
      var cumTaxable = Math.max(0, (monthlyIncome - 5000 - socialMonthly) * m);
      var cumTax = calcProgressiveTax(cumTaxable);
      salaryWithheld += Math.max(0, cumTax - prevCumTax);
      prevCumTax = cumTax;
    }
    var salaryAnnualTaxable = Math.max(0, grossTotal + otherAnnual - 60000 - socialTotal - specialDed);
    var salaryFinalTax = calcProgressiveTax(salaryAnnualTaxable);
    var salaryRefund = Math.max(0, salaryWithheld - salaryFinalTax);
    var salaryExtra = Math.max(0, salaryFinalTax - salaryWithheld);
    var salaryNetTotal = Math.max(0, grossTotal - socialTotal - salaryFinalTax);

    // 2) 劳务报酬（普通实习/校外兼职）
    var labor = calculateInternshipTaxRefund({
      monthlyWage: monthlyIncome,
      months: months,
      otherIncome: otherAnnual,
      deductions: specialDed,
    });
    var laborNetTotal = Math.max(0, grossTotal - labor.finalTax);
    var laborMonthlyTakeHome = Math.max(0, monthlyIncome - labor.monthlyWithheld);

    // 3) 校内勤工助学 / 国家或学校奖学金（依法免征个税）
    var exemptNetTotal = grossTotal;

    return {
      monthlyIncome: monthlyIncome,
      months: months,
      grossTotal: grossTotal,
      salary: {
        monthlyWithheldAvg: salaryWithheld / months,
        monthlyTakeHomeAvg: Math.max(0, monthlyIncome - socialMonthly - salaryWithheld / months),
        totalWithheld: salaryWithheld,
        finalTax: salaryFinalTax,
        refund: salaryRefund,
        extraPay: salaryExtra,
        netTotal: salaryNetTotal,
      },
      labor: {
        monthlyWithheld: labor.monthlyWithheld,
        monthlyTakeHome: laborMonthlyTakeHome,
        totalWithheld: labor.totalWithheld,
        finalTax: labor.finalTax,
        refund: labor.refund,
        extraPay: labor.extraPay,
        netTotal: laborNetTotal,
      },
      exempt: {
        monthlyTakeHome: monthlyIncome,
        totalWithheld: 0,
        finalTax: 0,
        netTotal: exemptNetTotal,
      },
    };
  }

  /**
   * 3. 存款复利与通胀购买力模拟器（精确费雪方程）
   */
  function simulateCompoundInflation(opts) {
    var principal = Math.max(0, Number(opts && opts.principal) || 0);
    var monthlyDeposit = Math.max(0, Number(opts && opts.monthlyDeposit) || 0);
    var nominalRate = Math.max(0, Number(opts && opts.nominalRate) || 0);
    var inflationRate = Math.max(0, Number(opts && opts.inflationRate) || 0);
    var years = Math.min(50, Math.max(1, Math.floor(Number(opts && opts.years) || 10)));

    var rNom = nominalRate / 100;
    var pi = inflationRate / 100;
    var fisherRealRate = ((1 + rNom) / (1 + pi) - 1) * 100;

    var labels = [];
    var nomSeries = [];
    var realSeries = [];
    var principalSeries = [];
    var nomBal = principal;
    var mNomRate = rNom / 12;

    for (var y = 0; y <= years; y++) {
      labels.push('第' + y + '年');
      nomSeries.push(Math.round(nomBal));
      realSeries.push(Math.round(nomBal / Math.pow(1 + pi, y)));
      principalSeries.push(Math.round(principal + monthlyDeposit * 12 * y));
      for (var m = 0; m < 12; m++) {
        nomBal = nomBal * (1 + mNomRate) + monthlyDeposit;
      }
    }

    var finalNominal = nomSeries[years];
    var finalReal = realSeries[years];
    var totalPrincipal = principalSeries[years];

    return {
      labels: labels,
      nomSeries: nomSeries,
      realSeries: realSeries,
      principalSeries: principalSeries,
      fisherRealRate: fisherRealRate,
      finalNominal: finalNominal,
      finalReal: finalReal,
      totalPrincipal: totalPrincipal,
      nominalGain: finalNominal - totalPrincipal,
      inflationErosion: Math.max(0, finalNominal - finalReal),
    };
  }

  /**
   * 4. 自然语言一句话记账解析器
   */
  function classifyTransaction(note) {
    var category = '购物';
    var type = 'elastic';
    var isLatteFactor = false;

    if (/食堂|午饭|午餐|晚饭|晚餐|早餐|夜宵|麻辣烫|麻辣拌|米饭|盖饭|盒饭|饺子|包子|煎饼|粉|面|外卖|餐饮|水果|快餐|汉堡|肯德基|麦当劳|火锅|烤肉|烧烤/.test(note)) {
      category = '餐饮';
      type = 'rigid';
    } else if (/奶茶|咖啡|拿铁|美式|瑞幸|库迪|喜茶|霸王茶姬|蜜雪|星巴克|一点点|茶百道|零食|冰淇淋|雪糕|饮料|甜品|面包|蛋糕|气泡水/.test(note)) {
      category = '饮品零食';
      type = 'elastic';
      isLatteFactor = true;
    } else if (/教材|书|打印|复印|扫描|真题|网课|文具|学习|报名费|四六级|考研|考公|教资|雅思|托福|资料|论文/.test(note)) {
      category = '学习';
      type = 'rigid';
    } else if (/地铁|公交|打车|滴滴|网约车|火车|高铁|动车|机票|车票|单车|哈啰|电瓶车|交通|话费|网费|校园网|流量/.test(note)) {
      category = '交通';
      type = 'rigid';
    } else if (/电影|游戏|皮肤|聚餐|ktv|娱乐|旅游|剧本杀|密室|桌游|球馆|充值|演唱会|会员|视频/i.test(note)) {
      category = '娱乐';
      type = 'elastic';
    }

    return { category: category, type: type, isLatteFactor: isLatteFactor };
  }

  function parseNaturalLanguageTransactions(sentence, dateStr) {
    if (!sentence) return [];
    var today = dateStr || formatLocalYMD();
    var segments = String(sentence).split(/[，,；;。\n]+/);
    var results = [];
    var baseTs = Date.now();

    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i].trim();
      if (!seg) continue;

      // 支持单句内多笔空格分隔的消费，如 "食堂麻辣烫18元 咖啡15块"
      var multiRegex = /([^\d￥¥]*?)(\d+(?:\.\d+)?)\s*(?:元|块|rmb|RMB|¥|￥)?(?=\s|$)/g;
      var matches = [];
      var m;
      while ((m = multiRegex.exec(seg)) !== null) {
        if (m[2]) matches.push(m);
      }

      if (matches.length > 1 && /[元块¥￥]/.test(seg)) {
        for (var j = 0; j < matches.length; j++) {
          var amtM = parseFloat(matches[j][2]);
          if (!(amtM > 0)) continue;
          var noteM = (matches[j][1] || '').replace(/^(?:以及|还有|和|买了|花了)/, '').trim() || '日常消费';
          var clsM = classifyTransaction(noteM);
          results.push({
            id: 'tx_' + baseTs + '_' + i + '_' + j,
            date: today,
            amount: amtM,
            category: clsM.category,
            type: clsM.type,
            isLatteFactor: clsM.isLatteFactor,
            note: noteM,
          });
        }
      } else {
        var single = seg.match(/(?:¥|￥)?\s*(\d+(?:\.\d+)?)\s*(?:元|块)?/);
        if (!single) continue;
        var amount = parseFloat(single[1]);
        if (!(amount > 0)) continue;
        var note = seg.replace(/(?:¥|￥)?\s*\d+(?:\.\d+)?\s*(?:元|块)?/, '').trim() || '日常消费';
        var cls = classifyTransaction(note);
        results.push({
          id: 'tx_' + baseTs + '_' + i + '_0',
          date: today,
          amount: amount,
          category: cls.category,
          type: cls.type,
          isLatteFactor: cls.isLatteFactor,
          note: note,
        });
      }
    }

    return results;
  }

  /**
   * 5. 月度预算三级监控器（Budget Watcher）与多维消费结构诊断
   */
  function evaluateBudgetWatcher(opts) {
    var limit = Math.max(100, Number(opts && opts.limit) || 1500);
    var monthFilter = opts && opts.month && /^\d{4}-\d{2}$/.test(String(opts.month)) ? String(opts.month) : '';
    var rawTransactions = Array.isArray(opts && opts.transactions) ? opts.transactions : [];
    var rawIncomes = Array.isArray(opts && opts.incomes) ? opts.incomes : [];
    var transactions = monthFilter
      ? rawTransactions.filter(function (tx) { return String((tx && tx.date) || '').indexOf(monthFilter) === 0; })
      : rawTransactions;
    var incomes = monthFilter
      ? rawIncomes.filter(function (inc) { return String((inc && inc.date) || '').indexOf(monthFilter) === 0; })
      : rawIncomes;
    var subscriptions = Array.isArray(opts && opts.subscriptions) ? opts.subscriptions : [];
    var daysInMonth = 30;
    if (monthFilter) {
      var ymParts = monthFilter.split('-');
      var yr = Number(ymParts[0]);
      var mo = Number(ymParts[1]);
      if (yr > 0 && mo >= 1 && mo <= 12) {
        daysInMonth = new Date(yr, mo, 0).getDate();
      }
    }
    var monthDay = Math.min(daysInMonth, Math.max(1, Math.floor(Number(opts && opts.monthDay) || Math.min(25, daysInMonth))));
    var remainDays = Math.max(1, daysInMonth - monthDay + 1);

    var spent = 0;
    var totalIncome = 0;
    var subscriptionMonthly = 0;
    var activeSubscriptionsCount = 0;
    var categoryTotals = {};
    var foodSpend = 0;
    var rigidSpend = 0;
    var elasticSpend = 0;
    var latteMonth = 0;
    var elasticItems = [];

    for (var i = 0; i < transactions.length; i++) {
      var tx = transactions[i];
      var amt = Number(tx.amount) || 0;
      spent += amt;
      var cat = tx.category || '购物';
      categoryTotals[cat] = (categoryTotals[cat] || 0) + amt;
      if (cat === '餐饮' || cat === '饮品零食') foodSpend += amt;
      if (tx.type === 'rigid') rigidSpend += amt;
      else {
        elasticSpend += amt;
        elasticItems.push(tx);
      }
      if (tx.isLatteFactor) latteMonth += amt;
    }

    for (var m = 0; m < incomes.length; m++) {
      totalIncome += Number(incomes[m].amount) || 0;
    }
    for (var s = 0; s < subscriptions.length; s++) {
      if (subscriptions[s] && subscriptions[s].active !== false) {
        subscriptionMonthly += Number(subscriptions[s].amount) || 0;
        activeSubscriptionsCount += 1;
      }
    }

    var netBalance = totalIncome - spent;
    var subscriptionRatio = limit > 0 ? (subscriptionMonthly / limit) * 100 : 0;

    var ratio = spent / limit;
    var pct = ratio * 100;
    var remain = limit - spent;
    var dailySafe = Math.max(0, remain / remainDays);
    var timeProgress = monthDay / daysInMonth;
    var burnRateAlert = timeProgress < 0.2 && ratio >= 0.4;

    var level = 'green';
    if (ratio >= 1.0) level = 'red';
    else if (ratio >= 0.9) level = 'orange';
    else if (ratio >= 0.7) level = 'yellow';

    var engel = spent > 0 ? (foodSpend / spent) * 100 : 0;
    var rigidPct = spent > 0 ? (rigidSpend / spent) * 100 : 0;
    var elasticPct = spent > 0 ? 100 - rigidPct : 0;
    var latteYear = latteMonth * 12;

    var overspendReport = null;
    if (level === 'red') {
      var elasticCatMap = {};
      for (var j = 0; j < elasticItems.length; j++) {
        var eCat = elasticItems[j].category || '购物';
        elasticCatMap[eCat] = (elasticCatMap[eCat] || 0) + (Number(elasticItems[j].amount) || 0);
      }
      var topElasticCategory = '弹性消费';
      var topElasticAmt = 0;
      var eKeys = Object.keys(elasticCatMap);
      for (var k = 0; k < eKeys.length; k++) {
        if (elasticCatMap[eKeys[k]] > topElasticAmt) {
          topElasticAmt = elasticCatMap[eKeys[k]];
          topElasticCategory = eKeys[k];
        }
      }
      var topItems = elasticItems
        .slice()
        .sort(function (a, b) { return (Number(b.amount) || 0) - (Number(a.amount) || 0); })
        .slice(0, 3);

      overspendReport = {
        overspendAmount: Math.max(0, spent - limit),
        elasticSpend: elasticSpend,
        topElasticCategory: topElasticCategory,
        topElasticAmt: topElasticAmt,
        topItems: topItems,
        freezeSuggestion: '已锁定奶茶零食、娱乐聚餐与非必需购物推荐；剩余 ' + remainDays + ' 天建议仅保留食堂刚性餐饮与学习交通支出。',
      };
    }

    return {
      limit: limit,
      daysInMonth: daysInMonth,
      monthDay: monthDay,
      remainDays: remainDays,
      timeProgress: timeProgress,
      spent: spent,
      ratio: ratio,
      pct: pct,
      remain: remain,
      dailySafe: dailySafe,
      afterTeaDailySafe: Math.max(0, (remain - 25) / remainDays),
      level: level,
      burnRateAlert: burnRateAlert,
      categoryTotals: categoryTotals,
      engel: engel,
      rigidPct: rigidPct,
      elasticPct: elasticPct,
      latteMonth: latteMonth,
      latteYear: latteYear,
      totalIncome: totalIncome,
      netBalance: netBalance,
      subscriptionMonthly: subscriptionMonthly,
      activeSubscriptionsCount: activeSubscriptionsCount,
      subscriptionRatio: subscriptionRatio,
      overspendReport: overspendReport,
    };
  }

  /**
   * 6. 多目标存钱挑战引擎（支持按天 / 按周 / 按月 + 自定义模式）
   */
  function getWeekAmount(mode, week, customUnit) {
    var unit = Math.max(1, Number(customUnit) || 50);
    if (mode === 'classic_10') return week * 10;
    if (mode === 'decreasing') return (53 - week) * 5;
    if (mode === 'free') return unit;
    return week * 5; // campus_light_5
  }

  function getPeriodAmount(goal, periodIdx) {
    var mode = (goal && goal.mode) || 'campus_light_5';
    var unitType = (goal && goal.unitType) || 'week';
    var defaultPeriods = unitType === 'day' ? 30 : unitType === 'month' ? 12 : 52;
    var periods = Math.max(1, Math.min(365, Math.floor(Number(goal && goal.periods) || defaultPeriods)));

    if (mode === 'custom') {
      var start = Math.max(1, Number(goal && (goal.customStart !== undefined ? goal.customStart : goal.customUnit)) || 10);
      var step = Number(goal && goal.customStep);
      if (!isFinite(step)) step = 0;
      return Math.max(1, Math.round((start + (periodIdx - 1) * step) * 100) / 100);
    }
    if (mode === 'free') {
      return Math.max(1, Number(goal && (goal.customStart !== undefined ? goal.customStart : goal.customUnit)) || 50);
    }
    if (mode === 'classic_10') return periodIdx * 10;
    if (mode === 'decreasing') return Math.max(5, (periods + 1 - periodIdx) * 5);
    return periodIdx * 5; // campus_light_5
  }

  function evaluateSavingsChallenge(sc) {
    var goal = sc || {};
    var mode = goal.mode || 'campus_light_5';
    var unitType = goal.unitType || 'week';
    var defaultPeriods = unitType === 'day' ? 30 : unitType === 'month' ? 12 : 52;
    var periods = Math.max(1, Math.min(365, Math.floor(Number(goal.periods) || defaultPeriods)));
    var unitLabel = unitType === 'day' ? '天' : unitType === 'month' ? '月' : '周';
    var shortPrefix = unitType === 'day' ? 'D' : unitType === 'month' ? 'M' : 'W';

    var rawChecked = Array.isArray(goal.checkedPeriods)
      ? goal.checkedPeriods
      : Array.isArray(goal.checkedWeeks)
        ? goal.checkedWeeks
        : [];
    var checkedSet = {};
    for (var i = 0; i < rawChecked.length; i++) {
      var pNum = Math.floor(Number(rawChecked[i]));
      if (pNum >= 1 && pNum <= periods) checkedSet[pNum] = true;
    }

    var currentTotal = 0;
    var targetTotal = 0;
    var items = [];
    var currentStreak = 0;
    var longestStreak = 0;

    for (var p = 1; p <= periods; p++) {
      var amt = getPeriodAmount(goal, p);
      targetTotal += amt;
      var checked = !!checkedSet[p];
      if (checked) {
        currentTotal += amt;
        currentStreak += 1;
        if (currentStreak > longestStreak) longestStreak = currentStreak;
      } else {
        currentStreak = 0;
      }
      items.push({ index: p, week: p, amount: amt, checked: checked });
    }

    var checkedCount = Object.keys(checkedSet).length;
    var pct = targetTotal > 0 ? Math.min(100, (currentTotal / targetTotal) * 100) : 0;
    var remainAmount = Math.max(0, targetTotal - currentTotal);
    var remainPeriods = Math.max(1, periods - checkedCount);
    var perPeriodNeeded = checkedCount >= periods ? 0 : remainAmount / remainPeriods;
    var dailyNeeded = unitType === 'day' ? perPeriodNeeded : unitType === 'month' ? perPeriodNeeded / 30 : perPeriodNeeded / 7;

    var milestones = [
      { pct: 25, label: '起步者 25%', unlocked: pct >= 25 },
      { pct: 50, label: '半程达人 50%', unlocked: pct >= 50 },
      { pct: 75, label: '冲刺先锋 75%', unlocked: pct >= 75 },
      { pct: 100, label: '满贯大师 100%', unlocked: pct >= 100 },
    ];

    return {
      id: goal.id || 'goal_default',
      mode: mode,
      unitType: unitType,
      unitLabel: unitLabel,
      shortPrefix: shortPrefix,
      periods: periods,
      goalName: goal.goalName || '心愿储蓄基金',
      items: items,
      weeks: items,
      checkedCount: checkedCount,
      longestStreak: longestStreak,
      currentTotal: currentTotal,
      targetTotal: targetTotal,
      pct: pct,
      remainAmount: remainAmount,
      perPeriodNeeded: perPeriodNeeded,
      weeklyNeeded: perPeriodNeeded,
      dailyNeeded: dailyNeeded,
      milestones: milestones,
    };
  }

  /**
   * 7. 问卷式资产负债体检引擎
   */
  function evaluateBalanceSheet(bs, monthlyLimit) {
    var liquidAssets = Math.max(0, Number(bs && bs.liquidAssets) || 0);
    var realizableAssets = Math.max(0, Number(bs && bs.realizableAssets) || 0);
    var shortTermDebt = Math.max(0, Number(bs && bs.shortTermDebt) || 0);
    var longTermStudentLoan = Math.max(0, Number(bs && bs.longTermStudentLoan) || 0);
    var budgetLimit = Math.max(100, Number(monthlyLimit) || 1500);

    var totalAssets = liquidAssets + realizableAssets;
    var totalDebt = shortTermDebt + longTermStudentLoan;
    var netWorth = totalAssets - totalDebt;
    var liquidityRatio = shortTermDebt > 0 ? liquidAssets / shortTermDebt : Infinity;
    var liquidityAlert = liquidityRatio < 1;
    var gap = Math.max(0, shortTermDebt - liquidAssets);

    var repaymentPlan = null;
    if (gap > 0) {
      var monthsToClear = gap <= 600 ? 1 : gap <= 1500 ? 2 : 3;
      var monthlyPayoff = Math.ceil(gap / monthsToClear);
      var suggestedBudgetCut = Math.min(monthlyPayoff, Math.round(budgetLimit * 0.35));
      var adjustedMonthlyLimit = Math.max(500, budgetLimit - suggestedBudgetCut);
      repaymentPlan = {
        gap: gap,
        monthsToClear: monthsToClear,
        monthlyPayoff: monthlyPayoff,
        suggestedBudgetCut: suggestedBudgetCut,
        adjustedMonthlyLimit: adjustedMonthlyLimit,
      };
    }

    return {
      liquidAssets: liquidAssets,
      realizableAssets: realizableAssets,
      shortTermDebt: shortTermDebt,
      longTermStudentLoan: longTermStudentLoan,
      totalAssets: totalAssets,
      totalDebt: totalDebt,
      netWorth: netWorth,
      liquidityRatio: liquidityRatio,
      liquidityAlert: liquidityAlert,
      gap: gap,
      repaymentPlan: repaymentPlan,
    };
  }

  /**
   * 8. 宿舍/社团 AA 与多权重阶梯分摊计算器
   */
  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  // 8.1 聚餐多权重 AA（主食权重 + 饮酒专项均摊 + 优惠按比例扣减）
  function calculateMealSplit(opts) {
    var mealCost = Math.max(0, Number(opts && opts.mealCost) || 0);
    var alcoholCost = Math.max(0, Number(opts && opts.alcoholCost) || 0);
    var discount = Math.max(0, Number(opts && opts.discount) || 0);
    var rawMembers = Array.isArray(opts && opts.members) ? opts.members : [];

    var members = rawMembers.map(function (m, idx) {
      return {
        id: m.id || ('m_' + (idx + 1)),
        name: String(m.name || ('成员 ' + (idx + 1))).trim(),
        weight: Math.max(0, Number(m.weight) || 0),
        drankAlcohol: !!m.drankAlcohol,
      };
    });

    var totalMealWeight = 0;
    var drinkerCount = 0;
    for (var i = 0; i < members.length; i++) {
      totalMealWeight += members[i].weight;
      if (members[i].drankAlcohol) drinkerCount += 1;
    }

    var warning = '';
    var effectiveAlcohol = alcoholCost;
    if (alcoholCost > 0 && drinkerCount === 0) {
      warning = '已输入酒水费，但尚未勾选任何“饮酒成员”，酒水部分暂未计入分摊。';
      effectiveAlcohol = 0;
    }
    var effectiveMeal = totalMealWeight > 0 ? mealCost : 0;
    if (mealCost > 0 && totalMealWeight === 0) {
      warning = '所有成员餐食权重均为 0，请至少为 1 位成员设置大于 0 的权重。';
    }

    var grossTotal = effectiveMeal + effectiveAlcohol;
    var appliedDiscount = Math.min(grossTotal, discount);
    var netTotal = Math.max(0, grossTotal - appliedDiscount);
    var scale = grossTotal > 0 ? netTotal / grossTotal : 0;

    var items = [];
    var runningSum = 0;
    var activeIndices = [];
    for (var j = 0; j < members.length; j++) {
      var mem = members[j];
      var mealRaw = totalMealWeight > 0 ? effectiveMeal * (mem.weight / totalMealWeight) : 0;
      var alcRaw = (mem.drankAlcohol && drinkerCount > 0) ? effectiveAlcohol / drinkerCount : 0;
      var rawTotal = mealRaw + alcRaw;
      var finalPay = round2(rawTotal * scale);
      if (rawTotal > 0) activeIndices.push(j);
      runningSum = round2(runningSum + finalPay);
      items.push({
        id: mem.id,
        name: mem.name,
        weight: mem.weight,
        drankAlcohol: mem.drankAlcohol,
        mealShare: round2(mealRaw * scale),
        alcoholShare: round2(alcRaw * scale),
        discountShare: round2(rawTotal * (1 - scale)),
        finalPay: finalPay,
      });
    }

    // 分厘尾差归入最后一位参与付款成员，确保总和严格等于净总额
    if (activeIndices.length > 0) {
      var diff = round2(netTotal - runningSum);
      if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.1) {
        var lastIdx = activeIndices[activeIndices.length - 1];
        items[lastIdx].finalPay = round2(items[lastIdx].finalPay + diff);
      }
    }

    return {
      grossTotal: round2(grossTotal),
      discountApplied: round2(appliedDiscount),
      netTotal: round2(netTotal),
      totalMealWeight: round2(totalMealWeight),
      drinkerCount: drinkerCount,
      mealUnit: totalMealWeight > 0 ? round2((effectiveMeal * scale) / totalMealWeight) : 0,
      alcoholPerDrinker: drinkerCount > 0 ? round2((effectiveAlcohol * scale) / drinkerCount) : 0,
      items: items,
      warning: warning,
    };
  }

  // 8.2 合租水电阶梯电价分摊（独立分表度数 + 公共部分按在住天数分摊）
  function calculateTieredUtilitySplit(opts) {
    var totalKwhInput = Math.max(0, Number(opts && opts.totalKwh) || 0);
    var waterGasFee = Math.max(0, Number(opts && opts.waterGasFee) || 0);
    var t1 = Math.max(1, Number(opts && opts.tier1Limit) || 200);
    var p1 = Math.max(0, Number(opts && opts.tier1Price) || 0.52);
    var t2 = Math.max(t1 + 1, Number(opts && opts.tier2Limit) || 400);
    var p2 = Math.max(0, Number(opts && opts.tier2Price) || 0.57);
    var p3 = Math.max(0, Number(opts && opts.tier3Price) || 0.82);
    var rawMembers = Array.isArray(opts && opts.members) ? opts.members : [];

    var members = rawMembers.map(function (m, idx) {
      return {
        id: m.id || ('r_' + (idx + 1)),
        name: String(m.name || ('室友 ' + (idx + 1))).trim(),
        stayDays: Math.max(0, Math.min(31, Number(m.stayDays) || 0)),
        acKwh: Math.max(0, Number(m.acKwh) || 0),
      };
    });

    var sumAcKwh = 0;
    var sumStayDays = 0;
    for (var i = 0; i < members.length; i++) {
      sumAcKwh += members[i].acKwh;
      sumStayDays += members[i].stayDays;
    }

    var effectiveKwh = Math.max(totalKwhInput, sumAcKwh);
    var k1 = Math.min(effectiveKwh, t1);
    var k2 = Math.min(Math.max(0, effectiveKwh - t1), Math.max(0, t2 - t1));
    var k3 = Math.max(0, effectiveKwh - t2);

    var tier1Bill = round2(k1 * p1);
    var tier2Bill = round2(k2 * p2);
    var tier3Bill = round2(k3 * p3);
    var elecTotal = round2(tier1Bill + tier2Bill + tier3Bill);
    var avgPrice = effectiveKwh > 0 ? elecTotal / effectiveKwh : p1;

    var publicKwh = Math.max(0, effectiveKwh - sumAcKwh);
    var publicElecTotal = round2(elecTotal - round2(sumAcKwh * avgPrice));
    var grandTotal = round2(elecTotal + waterGasFee);

    var items = [];
    var runningSum = 0;
    var activeIndices = [];
    for (var j = 0; j < members.length; j++) {
      var r = members[j];
      var acBill = round2(r.acKwh * avgPrice);
      var dayRatio = sumStayDays > 0 ? r.stayDays / sumStayDays : 0;
      var pubElec = round2(publicElecTotal * dayRatio);
      var wgBill = round2(waterGasFee * dayRatio);
      var finalPay = round2(acBill + pubElec + wgBill);
      if (r.stayDays > 0 || r.acKwh > 0) activeIndices.push(j);
      runningSum = round2(runningSum + finalPay);
      items.push({
        id: r.id,
        name: r.name,
        stayDays: r.stayDays,
        acKwh: r.acKwh,
        acBill: acBill,
        publicElecBill: pubElec,
        waterGasBill: wgBill,
        finalPay: finalPay,
      });
    }

    if (activeIndices.length > 0 && sumStayDays > 0) {
      var diff = round2(grandTotal - runningSum);
      if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.2) {
        var lastIdx = activeIndices[activeIndices.length - 1];
        items[lastIdx].finalPay = round2(items[lastIdx].finalPay + diff);
      }
    }

    return {
      effectiveKwh: round2(effectiveKwh),
      sumAcKwh: round2(sumAcKwh),
      publicKwh: round2(publicKwh),
      elecTotal: elecTotal,
      avgPrice: avgPrice,
      waterGasFee: round2(waterGasFee),
      grandTotal: grandTotal,
      sumStayDays: sumStayDays,
      tiers: [
        { name: '第一档 (0–' + t1 + '度)', kwh: round2(k1), price: p1, amount: tier1Bill },
        { name: '第二档 (' + t1 + '–' + t2 + '度)', kwh: round2(k2), price: p2, amount: tier2Bill },
        { name: '第三档 (' + t2 + '度以上)', kwh: round2(k3), price: p3, amount: tier3Bill },
      ],
      items: items,
    };
  }

  // 8.3 集体出游动态行程分摊（按具体日期逐晚/逐天实际在场人数均摊 + 最简转账结算）
  function toEpochDay(dateStr) {
    var ms = Date.parse(String(dateStr || '') + 'T00:00:00Z');
    return isFinite(ms) ? Math.floor(ms / 86400000) : null;
  }

  function epochDayToISO(dayNum) {
    return new Date(dayNum * 86400000).toISOString().slice(0, 10);
  }

  function calculateDynamicTripSplit(opts) {
    var totalDays = Math.max(1, Math.min(30, Math.floor(Number(opts && opts.totalDays) || 3)));
    var rawMembers = Array.isArray(opts && opts.members) ? opts.members : [];
    var rawExpenses = Array.isArray(opts && opts.expenses) ? opts.expenses : [];

    var members = rawMembers.map(function (m, idx) {
      var jDate = m.joinDate || '';
      var lDate = m.leaveDate || '';
      var jNum = jDate ? toEpochDay(jDate) : null;
      var lNum = lDate ? toEpochDay(lDate) : null;
      var usesCalendar = jNum !== null && lNum !== null;

      var startDayNum, endDayNum, activeNights, activeDays, jDay = 1, lDay = totalDays;
      if (usesCalendar) {
        if (lNum < jNum) { lNum = jNum; lDate = jDate; }
        startDayNum = jNum;
        endDayNum = lNum;
        activeNights = Math.max(0, endDayNum - startDayNum);
        activeDays = activeNights + 1;
      } else {
        jDay = Math.max(1, Math.min(totalDays, Math.floor(Number(m.joinDay) || 1)));
        lDay = Math.max(jDay, Math.min(totalDays, Math.floor(Number(m.leaveDay) || totalDays)));
        startDayNum = jDay;
        endDayNum = lDay;
        activeNights = Math.max(0, endDayNum - startDayNum);
        activeDays = activeNights + 1;
      }

      return {
        id: m.id || ('tm_' + (idx + 1)),
        name: String(m.name || ('成员 ' + (idx + 1))).trim(),
        joinDate: jDate,
        leaveDate: lDate,
        joinDay: jDay,
        leaveDay: lDay,
        usesCalendar: usesCalendar,
        startDayNum: startDayNum,
        endDayNum: endDayNum,
        activeDays: activeDays,
        activeNights: activeNights,
        totalShare: 0,
        totalPaid: 0,
        netBalance: 0,
      };
    });

    var memberMap = {};
    var totalPersonDays = 0;
    var totalPersonNights = 0;
    var minStartNum = members.length ? members[0].startDayNum : 0;
    var maxEndNum = members.length ? members[0].endDayNum : 0;
    for (var i = 0; i < members.length; i++) {
      memberMap[members[i].id] = members[i];
      totalPersonDays += members[i].activeDays;
      totalPersonNights += members[i].activeNights;
      if (members[i].startDayNum < minStartNum) minStartNum = members[i].startDayNum;
      if (members[i].endDayNum > maxEndNum) maxEndNum = members[i].endDayNum;
    }

    var grandTotal = 0;
    var warning = '';
    var nightDetails = [];

    for (var e = 0; e < rawExpenses.length; e++) {
      var exp = rawExpenses[e];
      var amt = Math.max(0, Number(exp.amount) || 0);
      if (amt <= 0 || members.length === 0) continue;
      grandTotal = round2(grandTotal + amt);

      if (exp.payerId && memberMap[exp.payerId]) {
        memberMap[exp.payerId].totalPaid = round2(memberMap[exp.payerId].totalPaid + amt);
      }

      var scopeIds = Array.isArray(exp.participantIds) && exp.participantIds.length
        ? exp.participantIds
        : members.map(function (m) { return m.id; });
      var targets = members.filter(function (m) { return scopeIds.indexOf(m.id) !== -1; });
      if (!targets.length) targets = members.slice();

      var mode = exp.mode || 'days';
      var rawAlloc = {};
      for (var r0 = 0; r0 < targets.length; r0++) rawAlloc[targets[r0].id] = 0;

      if (mode === 'nights') {
        var nStart = exp.startDate ? toEpochDay(exp.startDate) : null;
        var nEnd = exp.endDate ? toEpochDay(exp.endDate) : null;
        if (nStart !== null) {
          if (nEnd === null || nEnd <= nStart) nEnd = nStart + 1; // 填单个日期默认算该晚
        } else {
          nStart = minStartNum;
          nEnd = maxEndNum;
        }

        var occupiedNights = [];
        for (var n = nStart; n < nEnd; n++) {
          var staying = [];
          for (var s = 0; s < targets.length; s++) {
            if (targets[s].startDayNum <= n && targets[s].endDayNum > n) staying.push(targets[s]);
          }
          if (staying.length > 0) occupiedNights.push({ dayNum: n, staying: staying });
        }

        if (occupiedNights.length === 0) {
          warning = '住宿项目「' + (exp.title || '住宿') + '」在所选夜段无人过夜，已暂按参与成员均摊。';
          for (var fb = 0; fb < targets.length; fb++) rawAlloc[targets[fb].id] += amt / targets.length;
        } else {
          var perNightAmt = amt / occupiedNights.length;
          for (var ni = 0; ni < occupiedNights.length; ni++) {
            var st = occupiedNights[ni].staying;
            var perGuest = perNightAmt / st.length;
            for (var si = 0; si < st.length; si++) rawAlloc[st[si].id] += perGuest;
            nightDetails.push({
              title: exp.title || '住宿',
              dateLabel: targets[0].usesCalendar ? epochDayToISO(occupiedNights[ni].dayNum) : ('第' + occupiedNights[ni].dayNum + '晚'),
              guests: st.map(function (g) { return g.name; }),
              nightCost: round2(perNightAmt),
              perGuestCost: round2(perGuest),
            });
          }
        }
      } else if (mode === 'days') {
        var dStart = exp.startDate ? toEpochDay(exp.startDate) : null;
        var dEnd = exp.endDate ? toEpochDay(exp.endDate) : null;
        if (dStart !== null) {
          if (dEnd === null || dEnd < dStart) dEnd = dStart;
        } else {
          dStart = minStartNum;
          dEnd = maxEndNum;
        }

        var occupiedDays = [];
        for (var d = dStart; d <= dEnd; d++) {
          var present = [];
          for (var p = 0; p < targets.length; p++) {
            if (targets[p].startDayNum <= d && targets[p].endDayNum >= d) present.push(targets[p]);
          }
          if (present.length > 0) occupiedDays.push({ dayNum: d, present: present });
        }

        if (occupiedDays.length === 0) {
          warning = '餐饮/日耗项目「' + (exp.title || '日耗') + '」在所选日期无人在场，已暂按参与成员均摊。';
          for (var fb2 = 0; fb2 < targets.length; fb2++) rawAlloc[targets[fb2].id] += amt / targets.length;
        } else {
          var perDayAmt = amt / occupiedDays.length;
          for (var di2 = 0; di2 < occupiedDays.length; di2++) {
            var pr = occupiedDays[di2].present;
            var perPerson = perDayAmt / pr.length;
            for (var pi = 0; pi < pr.length; pi++) rawAlloc[pr[pi].id] += perPerson;
          }
        }
      } else {
        for (var eq = 0; eq < targets.length; eq++) rawAlloc[targets[eq].id] += amt / targets.length;
      }

      // 精确配平至分，确保该项分摊总和严格等于 amt
      var allocated = 0;
      var activeTargets = targets.filter(function (m) { return rawAlloc[m.id] > 0; });
      if (!activeTargets.length) activeTargets = targets.slice();
      for (var t2 = 0; t2 < activeTargets.length; t2++) {
        var tm = activeTargets[t2];
        var share = t2 === activeTargets.length - 1
          ? round2(amt - allocated)
          : round2(rawAlloc[tm.id]);
        allocated = round2(allocated + share);
        tm.totalShare = round2(tm.totalShare + share);
      }
    }

    var creditors = [];
    var debtors = [];
    for (var k = 0; k < members.length; k++) {
      members[k].netBalance = round2(members[k].totalPaid - members[k].totalShare);
      if (members[k].netBalance > 0.009) creditors.push({ name: members[k].name, amount: members[k].netBalance });
      else if (members[k].netBalance < -0.009) debtors.push({ name: members[k].name, amount: -members[k].netBalance });
    }

    creditors.sort(function (a, b) { return b.amount - a.amount; });
    debtors.sort(function (a, b) { return b.amount - a.amount; });

    var transfers = [];
    var ci = 0;
    var di = 0;
    while (ci < creditors.length && di < debtors.length) {
      var pay = round2(Math.min(creditors[ci].amount, debtors[di].amount));
      if (pay > 0) {
        transfers.push({ fromName: debtors[di].name, toName: creditors[ci].name, amount: pay });
      }
      creditors[ci].amount = round2(creditors[ci].amount - pay);
      debtors[di].amount = round2(debtors[di].amount - pay);
      if (creditors[ci].amount <= 0.009) ci++;
      if (debtors[di].amount <= 0.009) di++;
    }

    return {
      totalDays: totalDays,
      totalPersonDays: totalPersonDays,
      totalPersonNights: totalPersonNights,
      grandTotal: grandTotal,
      memberSummary: members,
      transfers: transfers,
      nightDetails: nightDetails,
      warning: warning,
    };
  }

  /**
   * 实时汇率双向换算器（统一以 CNY 为基准汇率表：rates[CODE] = 1 CNY 可兑换的 CODE 数量）
   */
  function convertCurrencyAmount(opts) {
    opts = opts || {};
    var amount = Math.max(0, Number(opts.amount) || 0);
    var from = String(opts.from || 'CNY').toUpperCase();
    var to = String(opts.to || 'USD').toUpperCase();
    var rates = opts.rates || {};
    var fromPerCny = from === 'CNY' ? 1 : (Number(rates[from]) || 0);
    var toPerCny = to === 'CNY' ? 1 : (Number(rates[to]) || 0);
    if (!(fromPerCny > 0) || !(toPerCny > 0)) {
      return {
        amount: amount,
        from: from,
        to: to,
        converted: 0,
        unitRate: 0,
        inverseRate: 0,
        cnyEquivalent: 0,
      };
    }
    var unitRate = toPerCny / fromPerCny;
    var inverseRate = fromPerCny / toPerCny;
    var converted = round2(amount * unitRate);
    var cnyEquivalent = round2(amount / fromPerCny);
    return {
      amount: amount,
      from: from,
      to: to,
      converted: converted,
      unitRate: unitRate,
      inverseRate: inverseRate,
      cnyEquivalent: cnyEquivalent,
    };
  }

  /**
   * 跨境交换/留学汇率与手续费损耗对比引擎
   * 对比 银行电汇 vs 双币信用卡 vs 第三方支付 在不同汇率加点与隐性货转费下的真实总成本
   */
  function analyzeCrossBorderFX(opts) {
    opts = opts || {};
    var currency = String(opts.currency || 'USD').toUpperCase();
    var foreignAmount = Math.max(0.01, Number(opts.foreignAmount) || 1000);
    var midRate = Math.max(0.0001, Number(opts.midRate) || 7.15);

    var wireSpreadPct = Math.max(0, Number(opts.wireSpreadPct) || 0);
    var wireDomesticFeeCny = Math.max(0, Number(opts.wireDomesticFeeCny) || 0);
    var wireIntermediaryFeeForeign = Math.max(0, Number(opts.wireIntermediaryFeeForeign) || 0);

    var cardSpreadPct = Math.max(0, Number(opts.cardSpreadPct) || 0);
    var cardFxFeePct = Math.max(0, Number(opts.cardFxFeePct) || 0);
    var cardCashbackPct = Math.max(0, Number(opts.cardCashbackPct) || 0);

    var tpSpreadPct = Math.max(0, Number(opts.tpSpreadPct) || 0);
    var tpServiceFeePct = Math.max(0, Number(opts.tpServiceFeePct) || 0);
    var tpFixedFeeCny = Math.max(0, Number(opts.tpFixedFeeCny) || 0);

    var midBenchmarkCny = round2(foreignAmount * midRate);

    function buildChannel(spec) {
      var extraLossCny = round2(spec.totalCny - midBenchmarkCny);
      var lossPct = midBenchmarkCny > 0 ? round2((extraLossCny / midBenchmarkCny) * 100) : 0;
      var allInRate = spec.totalCny / foreignAmount;
      return {
        id: spec.id,
        name: spec.name,
        shortTag: spec.shortTag,
        effectiveRate: spec.effectiveRate,
        allInRate: allInRate,
        exchangeSpreadLossCny: round2(spec.exchangeSpreadLossCny),
        explicitFeeCny: round2(spec.explicitFeeCny),
        cashbackCny: round2(spec.cashbackCny || 0),
        totalCny: round2(spec.totalCny),
        extraLossCny: extraLossCny,
        lossPct: lossPct,
        breakdownNote: spec.breakdownNote,
      };
    }

    // 1. 银行电汇：购汇汇率加点 + 本端手续费/电报费 + 境外中转行扣费（为保证足额到账）
    var wireRate = midRate * (1 + wireSpreadPct / 100);
    var wirePrincipalCny = foreignAmount * wireRate;
    var wireIntermediaryCny = wireIntermediaryFeeForeign * wireRate;
    var wireSpreadLoss = foreignAmount * (wireRate - midRate);
    var wireFeesCny = wireDomesticFeeCny + wireIntermediaryCny;
    var wireTotalCny = wirePrincipalCny + wireFeesCny;

    var wireChannel = buildChannel({
      id: 'wire',
      name: '银行跨境电汇 (SWIFT)',
      shortTag: '大额学费常用',
      effectiveRate: wireRate,
      exchangeSpreadLossCny: wireSpreadLoss,
      explicitFeeCny: wireFeesCny,
      totalCny: wireTotalCny,
      breakdownNote: '购汇点差 ¥' + round2(wireSpreadLoss).toFixed(2) + ' + 本端手续费/电报费 ¥' + round2(wireDomesticFeeCny).toFixed(2) + ' + 中转行扣费折算 ¥' + round2(wireIntermediaryCny).toFixed(2),
    });

    // 2. 双币/全币种信用卡：卡组织汇率加点 + 隐性货币转换费(1.5%~2%) - 刷卡返现
    var cardRate = midRate * (1 + cardSpreadPct / 100);
    var cardPrincipalCny = foreignAmount * cardRate;
    var cardSpreadLoss = foreignAmount * (cardRate - midRate);
    var cardFxFeeCny = cardPrincipalCny * (cardFxFeePct / 100);
    var cardCashbackCny = cardPrincipalCny * (cardCashbackPct / 100);
    var cardNetFeesCny = cardFxFeeCny - cardCashbackCny;
    var cardTotalCny = cardPrincipalCny + cardNetFeesCny;

    var cardChannel = buildChannel({
      id: 'card',
      name: '双币/全币种信用卡',
      shortTag: cardFxFeePct > 0 ? '含货转费 ' + cardFxFeePct.toFixed(2) + '%' : '免货转费',
      effectiveRate: cardRate,
      exchangeSpreadLossCny: cardSpreadLoss,
      explicitFeeCny: cardNetFeesCny,
      cashbackCny: cardCashbackCny,
      totalCny: cardTotalCny,
      breakdownNote: '清算点差 ¥' + round2(cardSpreadLoss).toFixed(2) + ' + 货币转换费 ¥' + round2(cardFxFeeCny).toFixed(2) + (cardCashbackCny > 0 ? ' - 返现 ¥' + round2(cardCashbackCny).toFixed(2) : ''),
    });

    // 3. 第三方跨境支付/缴费平台：合作汇率加点 + 平台服务费率 + 固定服务费
    var tpRate = midRate * (1 + tpSpreadPct / 100);
    var tpPrincipalCny = foreignAmount * tpRate;
    var tpSpreadLoss = foreignAmount * (tpRate - midRate);
    var tpVarFeeCny = tpPrincipalCny * (tpServiceFeePct / 100);
    var tpTotalFeesCny = tpVarFeeCny + tpFixedFeeCny;
    var tpTotalCny = tpPrincipalCny + tpTotalFeesCny;

    var tpChannel = buildChannel({
      id: 'third_party',
      name: '第三方支付 / 缴费平台',
      shortTag: '扫码 / 线上平台',
      effectiveRate: tpRate,
      exchangeSpreadLossCny: tpSpreadLoss,
      explicitFeeCny: tpTotalFeesCny,
      totalCny: tpTotalCny,
      breakdownNote: '汇率加点 ¥' + round2(tpSpreadLoss).toFixed(2) + ' + 服务费 ¥' + round2(tpVarFeeCny).toFixed(2) + (tpFixedFeeCny > 0 ? ' + 固定费 ¥' + round2(tpFixedFeeCny).toFixed(2) : ''),
    });

    var channels = [wireChannel, cardChannel, tpChannel];
    var ranked = channels.slice().sort(function (a, b) { return a.totalCny - b.totalCny; });
    var best = ranked[0];
    var second = ranked[1];
    var worst = ranked[2];
    var savingsVsWorstCny = round2(worst.totalCny - best.totalCny);
    var savingsVsSecondCny = round2(second.totalCny - best.totalCny);

    // 测算电汇相比信用卡在当前费率下大致的成本盈亏平衡金额（外币）
    var wireRateFactor = (1 + wireSpreadPct / 100);
    var cardRateFactor = (1 + cardSpreadPct / 100) * (1 + cardFxFeePct / 100 - cardCashbackPct / 100);
    var rateAdvPerForeign = (cardRateFactor - wireRateFactor) * midRate;
    var wireFixedTotalCny = wireDomesticFeeCny + wireIntermediaryFeeForeign * wireRate;
    var wireVsCardBreakEvenForeign = rateAdvPerForeign > 0.00001
      ? round2(wireFixedTotalCny / rateAdvPerForeign)
      : null;

    var advice = '';
    if (best.id === 'wire') {
      advice = '当前金额下【银行跨境电汇】最省钱，比最贵渠道省 ¥' + savingsVsWorstCny.toFixed(2) + '。大额付款把电报费与中转费摊薄后，明显优于按比例收 ' + cardFxFeePct.toFixed(2) + '% 货转费的双币卡或高汇率加点的第三方平台。';
    } else if (best.id === 'card') {
      advice = '当前金额下【双币/全币种信用卡】成本最低，比最贵渠道省 ¥' + savingsVsWorstCny.toFixed(2) + '。' +
        (cardFxFeePct <= 0.1
          ? '免货币转换费叠加清算点差优势明显，适合海外日常/线上消费；注意刷卡时拒绝 POS 机按 CNY 结算（避开 DCC 动态货币转换）。'
          : '虽然存在 ' + cardFxFeePct.toFixed(2) + '% 货转费，但在当前金额下仍低于电汇固定手续费（约合 ¥' + round2(wireFixedTotalCny).toFixed(0) + '）；若换成“免货转全币种卡”还可再省 ¥' + round2(cardFxFeeCny).toFixed(2) + '。');
    } else {
      advice = '当前条件下【第三方支付/平台】总成本最低，比最贵渠道省 ¥' + savingsVsWorstCny.toFixed(2) + '。小额支付避免了电汇的高额固定电报费与中转行扣费，到账也更快；大额支付前仍建议核对实时汇率加点幅度。';
    }

    return {
      currency: currency,
      foreignAmount: foreignAmount,
      midRate: midRate,
      midBenchmarkCny: midBenchmarkCny,
      channels: channels,
      ranked: ranked,
      bestChannelId: best.id,
      bestChannel: best,
      worstChannel: worst,
      savingsVsWorstCny: savingsVsWorstCny,
      savingsVsSecondCny: savingsVsSecondCny,
      wireVsCardBreakEvenForeign: wireVsCardBreakEvenForeign,
      advice: advice,
    };
  }

  return {
    DEFAULT_LPR: DEFAULT_LPR,
    solveMonthlyIRR: solveMonthlyIRR,
    analyzeLoanIRR: analyzeLoanIRR,
    compareMortgageMethods: compareMortgageMethods,
    calculateInternshipTaxRefund: calculateInternshipTaxRefund,
    analyzeInterestFreeInstallment: analyzeInterestFreeInstallment,
    compareIncomeTaxModes: compareIncomeTaxModes,
    simulateCompoundInflation: simulateCompoundInflation,
    parseNaturalLanguageTransactions: parseNaturalLanguageTransactions,
    evaluateBudgetWatcher: evaluateBudgetWatcher,
    getWeekAmount: getWeekAmount,
    getPeriodAmount: getPeriodAmount,
    evaluateSavingsChallenge: evaluateSavingsChallenge,
    evaluateBalanceSheet: evaluateBalanceSheet,
    calculateMealSplit: calculateMealSplit,
    calculateTieredUtilitySplit: calculateTieredUtilitySplit,
    calculateDynamicTripSplit: calculateDynamicTripSplit,
    convertCurrencyAmount: convertCurrencyAmount,
    analyzeCrossBorderFX: analyzeCrossBorderFX,
  };
});
