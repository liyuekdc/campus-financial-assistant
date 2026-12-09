(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CampusPIIGuard = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * 端侧隐私脱敏（PII Redaction）
   * 在任何文本发往本地或远程 AI 接口前执行，自动屏蔽姓名、身份证号、手机号、学号与银行卡号。
   */
  function redactPII(text) {
    if (!text) return { cleaned: '', count: 0, types: [] };
    var cleaned = String(text);
    var count = 0;
    var typeSet = {};

    var rules = [
      {
        type: '姓名',
        regex: /(姓名|户名|持卡人|联系人)([：:\s]*)([\u4e00-\u9fa5]{2,4})/g,
        replacer: function (_, label, sep) {
          count += 1;
          typeSet['姓名'] = true;
          return label + sep + '[已脱敏]';
        },
      },
      {
        type: '学号',
        regex: /(学号)([：:\s]*)([A-Za-z0-9]{6,16})/g,
        replacer: function (_, label, sep) {
          count += 1;
          typeSet['学号'] = true;
          return label + sep + '[学号已脱敏]';
        },
      },
      {
        type: '身份证号',
        regex: /(^|[^\d])([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])(?!\d)/g,
        replacer: function (_, prefix) {
          count += 1;
          typeSet['身份证号'] = true;
          return prefix + '[身份证号已脱敏]';
        },
      },
      {
        type: '身份证号',
        regex: /(^|[^\d])([1-9]\d{7}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3})(?!\d)/g,
        replacer: function (_, prefix) {
          count += 1;
          typeSet['身份证号'] = true;
          return prefix + '[身份证号已脱敏]';
        },
      },
      {
        type: '手机号',
        regex: /(^|[^\d])(1[3-9]\d{9})(?!\d)/g,
        replacer: function (_, prefix) {
          count += 1;
          typeSet['手机号'] = true;
          return prefix + '[手机号已脱敏]';
        },
      },
      {
        type: '银行卡号',
        regex: /(^|[^\d])((?:\d[ -]?){15,18}\d)(?!\d)/g,
        replacer: function (_, prefix) {
          count += 1;
          typeSet['银行卡号'] = true;
          return prefix + '[银行卡号已脱敏]';
        },
      },
      {
        type: '社交账号',
        regex: /(微信号|微信|QQ号|QQ)([：:\s]*)([A-Za-z0-9_-]{5,20})/gi,
        replacer: function (_, label, sep) {
          count += 1;
          typeSet['社交账号'] = true;
          return label + sep + '[社交账号已脱敏]';
        },
      },
      {
        type: '邮箱',
        regex: /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g,
        replacer: function () {
          count += 1;
          typeSet['邮箱'] = true;
          return '[邮箱已脱敏]';
        },
      },
    ];

    for (var i = 0; i < rules.length; i++) {
      cleaned = cleaned.replace(rules[i].regex, rules[i].replacer);
    }

    return {
      cleaned: cleaned,
      count: count,
      types: Object.keys(typeSet),
    };
  }

  /**
   * 金融合规护栏：拦截具体个股预测、买卖点位与非法荐股请求
   */
  function checkStockAdviceGuardrail(text) {
    if (!text) return { blocked: false, reason: '' };
    var normalized = String(text).trim();

    var codePattern = /(?:^|[^\d])(?:60\d{4}|00\d{4}|30\d{4}|688\d{3}|8\d{5})(?!\d)/;
    var advicePattern = /(买哪只|买哪支|买什么股|推荐几只|能买吗|值得买吗|会涨吗|会跌吗|涨还是跌|明天涨|后市走势|目标价|止损位|买卖点|建仓|抄底|清仓|满仓|全仓|梭哈|抄作业|翻倍股|涨停板预测|推荐股票|推荐基金|推荐代码|推荐etf|开多|开空|做多哪个|做空哪个|买涨|买跌|开合约|高倍合约|带单|稳赚|内部消息|内幕消息)/i;
    var famousStocks = /(茅台|宁德时代|比亚迪|腾讯控股|五粮液|中石油|英伟达|阿里巴巴|拼多多|特斯拉|东方财富|招商银行|中芯国际)/;

    if (codePattern.test(normalized)) {
      return {
        blocked: true,
        reason: '检测到具体证券代码，金融助手和风险控制官严禁分析具体股票代码走势或给出买卖操作建议。',
      };
    }
    if (advicePattern.test(normalized)) {
      return {
        blocked: true,
        reason: '检测到个股/基金买卖预测或推荐请求，金融助手和风险控制官仅提供金融概念科普与风险控制解读。',
      };
    }
    if (famousStocks.test(normalized) && /(买|卖|涨|跌|投资|持有|估值建议)/.test(normalized)) {
      return {
        blocked: true,
        reason: '检测到具体上市公司投资操作咨询，已触发严禁非法荐股合规护栏。',
      };
    }

    return { blocked: false, reason: '' };
  }

  return {
    escapeHtml: escapeHtml,
    redactPII: redactPII,
    checkStockAdviceGuardrail: checkStockAdviceGuardrail,
  };
});
