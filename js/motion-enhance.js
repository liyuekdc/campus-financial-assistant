/**
 * 校园财智通 · 流畅交互动效增强脚本 (motion-enhance.js)
 * 特点：零侵入，不修改现有业务逻辑，自动通过 DOM 观察与事件代理为项目注入流畅动效。
 */
(function () {
  'use strict';

  var prefersReduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function triggerClass(el, className) {
    if (!el || prefersReduced) return;
    el.classList.remove(className);
    void el.offsetWidth;
    el.classList.add(className);
  }

  /* 1. 子标签滑动胶囊指示块 (.subtab-rail) 与动态溢出渐隐遮罩 */
  function syncOverflowMask(el) {
    if (!el) return;
    if (window.innerWidth >= 768) {
      el.classList.remove('has-overflow-left', 'has-overflow-right');
      return;
    }
    var maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 4) {
      el.classList.remove('has-overflow-left', 'has-overflow-right');
      return;
    }
    el.classList.toggle('has-overflow-left', el.scrollLeft > 4);
    el.classList.toggle('has-overflow-right', el.scrollLeft < maxScroll - 4);
  }

  function initScrollOverflowMasks() {
    var selector = '.subtab-rail, .scroll-row';
    var targets = Array.prototype.slice.call(document.querySelectorAll(selector));
    if (!targets.length) return;

    function bindTarget(el) {
      if (el._overflowMaskBound) return;
      el._overflowMaskBound = true;
      var ticking = false;
      el.addEventListener('scroll', function () {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(function () {
          ticking = false;
          syncOverflowMask(el);
        });
      }, { passive: true });
      syncOverflowMask(el);
    }

    targets.forEach(bindTarget);

    function refreshAllMasks() {
      document.querySelectorAll(selector).forEach(function (el) {
        bindTarget(el);
        syncOverflowMask(el);
      });
    }

    var workspace = document.getElementById('appWorkspaceView');
    if (workspace && typeof MutationObserver !== 'undefined') {
      var maskTimer = null;
      var maskMo = new MutationObserver(function () {
        clearTimeout(maskTimer);
        maskTimer = setTimeout(refreshAllMasks, 50);
      });
      maskMo.observe(workspace, {
        subtree: true,
        attributes: true,
        attributeFilter: ['class']
      });
    }

    window.addEventListener('resize', function () {
      requestAnimationFrame(refreshAllMasks);
    });
    setTimeout(refreshAllMasks, 90);
  }

  function initSubtabSliders() {
    var rails = document.querySelectorAll('.subtab-rail');
    if (!rails.length) return;

    function positionRail(rail) {
      var activeBtn =
        rail.querySelector('.sub-tab-btn.is-active') ||
        rail.querySelector('.sub-tab-btn[aria-selected="true"]');
      var slider = rail.querySelector(':scope > .subtab-slider');
      if (!activeBtn || !slider) return;
      var w = activeBtn.offsetWidth;
      var h = activeBtn.offsetHeight;
      if (w === 0 || h === 0) return;

      var x = activeBtn.offsetLeft;
      var y = activeBtn.offsetTop - 4;
      var wStr = w + 'px';
      var hStr = h + 'px';
      var tStr = 'translate3d(' + x + 'px, ' + y + 'px, 0)';
      if (slider.style.width !== wStr) slider.style.width = wStr;
      if (slider.style.height !== hStr) slider.style.height = hStr;
      if (slider.style.transform !== tStr) slider.style.transform = tStr;
      syncOverflowMask(rail);
    }

    function scheduleRail(rail) {
      if (rail._rafPending) return;
      rail._rafPending = true;
      requestAnimationFrame(function () {
        rail._rafPending = false;
        positionRail(rail);
      });
    }

    rails.forEach(function (rail) {
      if (rail.querySelector(':scope > .subtab-slider')) return;
      var slider = document.createElement('span');
      slider.className = 'subtab-slider';
      slider.setAttribute('aria-hidden', 'true');
      rail.insertBefore(slider, rail.firstChild);
      rail.classList.add('has-slider');

      var mo = new MutationObserver(function () {
        scheduleRail(rail);
      });
      mo.observe(rail, {
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'aria-selected']
      });

      rail.addEventListener('click', function () {
        scheduleRail(rail);
      });
    });

    function refreshAllRails() {
      rails.forEach(positionRail);
    }

    var workspace = document.getElementById('appWorkspaceView');
    if (workspace) {
      var viewTimer = null;
      function scheduleRefresh() {
        clearTimeout(viewTimer);
        viewTimer = setTimeout(refreshAllRails, 40);
      }
      var viewMo = new MutationObserver(scheduleRefresh);
      viewMo.observe(workspace, {
        subtree: false,
        attributes: true,
        attributeFilter: ['class']
      });
      workspace.querySelectorAll('.view-section').forEach(function (sec) {
        viewMo.observe(sec, {
          subtree: false,
          attributes: true,
          attributeFilter: ['class']
        });
      });
    }

    window.addEventListener('resize', refreshAllRails);
    window.addEventListener('hashchange', function () {
      setTimeout(refreshAllRails, 50);
    });
    setTimeout(refreshAllRails, 80);
  }

  /* 2. 核心金额与利率数字平滑补间 (Count-Up / Number Tween) */
  var NUMERIC_TARGET_IDS = [
    'irrAnnualOut',
    'irrEffectiveOut',
    'calcIrrAnnual',
    'calcIrrEff',
    'bSpent',
    'bRemain',
    'bRatio',
    'bDailySafe',
    'bNetBalance',
    'bMiniSpent',
    'bMiniPct',
    'sumDailySafe',
    'sumNetWorth',
    'saveCurrentTotal',
    'savePctText',
    'bsTotalAssets',
    'bsTotalDebt',
    'bsNetWorthOut',
    'cTaxWithheld',
    'cTaxFinal',
    'cTaxRefund',
    'cmpNominalOut',
    'cmpRealOut',
    'cmpFisherOut'
  ];

  function parseNumericToken(text) {
    var m = String(text || '').match(/^([^0-9-]*)(-?\d[\d,]*(?:\.\d+)?)(.*)$/);
    if (!m) return null;
    var rawNum = m[2].replace(/,/g, '');
    var val = parseFloat(rawNum);
    if (!isFinite(val)) return null;
    var decMatch = rawNum.match(/\.(\d+)/);
    return {
      prefix: m[1],
      value: val,
      suffix: m[3],
      decimals: decMatch ? decMatch[1].length : 0,
      useComma: m[2].indexOf(',') !== -1
    };
  }

  function formatNumericToken(meta, val) {
    var fixed = val.toFixed(meta.decimals);
    if (meta.useComma) {
      var parts = fixed.split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      fixed = parts.join('.');
    }
    return meta.prefix + fixed + meta.suffix;
  }

  function initNumberTweening() {
    if (prefersReduced) return;

    NUMERIC_TARGET_IDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      var targetText = el.textContent.trim();
      var targetParsed = parseNumericToken(targetText);
      var currentVal = targetParsed ? targetParsed.value : null;
      var isInternalMutation = false;

      function setTextSilently(text) {
        isInternalMutation = true;
        el.textContent = text;
        mo.takeRecords();
        isInternalMutation = false;
      }

      var mo = new MutationObserver(function () {
        if (isInternalMutation) return;
        var nextText = el.textContent.trim();
        var nextParsed = parseNumericToken(nextText);
        if (!nextParsed) {
          if (el._motionRaf) {
            cancelAnimationFrame(el._motionRaf);
            el._motionRaf = null;
          }
          currentVal = null;
          targetParsed = null;
          targetText = nextText;
          return;
        }
        if (targetParsed && Math.abs(nextParsed.value - targetParsed.value) < 0.005) {
          targetParsed = nextParsed;
          targetText = nextText;
          if (!el._motionRaf) {
            currentVal = nextParsed.value;
          } else if (currentVal !== null) {
            setTextSilently(formatNumericToken(targetParsed, currentVal));
          }
          return;
        }
        if (currentVal === null) {
          currentVal = nextParsed.value;
          targetParsed = nextParsed;
          targetText = nextText;
          return;
        }

        var fromVal = currentVal;
        var toVal = nextParsed.value;
        targetParsed = nextParsed;
        targetText = nextText;

        if (el._motionRaf) cancelAnimationFrame(el._motionRaf);
        setTextSilently(formatNumericToken(targetParsed, fromVal));

        var duration = 260;
        var startTs = performance.now();

        function step(now) {
          var p = Math.min(1, (now - startTs) / duration);
          var eased = 1 - Math.pow(1 - p, 3);
          var cur = fromVal + (toVal - fromVal) * eased;
          currentVal = p < 1 ? cur : toVal;
          setTextSilently(p < 1 ? formatNumericToken(targetParsed, cur) : targetText);
          if (p < 1) {
            el._motionRaf = requestAnimationFrame(step);
          } else {
            el._motionRaf = null;
          }
        }
        el._motionRaf = requestAnimationFrame(step);
      });

      mo.observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  /* 3. 资产盘点 5 步向导：方向性滑动切换（纯事件驱动，杜绝 MutationObserver 自触发死循环） */
  function initWizardDirection() {
    var prevBtn = document.getElementById('bsWizPrev');
    var nextBtn = document.getElementById('bsWizNext');
    var panel = document.getElementById('bsWizardPanel');
    if (!prevBtn || !nextBtn || !panel) return;

    function animateActivePage(dirClass) {
      if (prefersReduced) return;
      var activePage = panel.querySelector('.bs-wiz-page:not(.hidden)');
      if (!activePage) return;
      activePage.classList.remove('wiz-in-next', 'wiz-in-prev');
      void activePage.offsetWidth;
      activePage.classList.add(dirClass);
    }

    prevBtn.addEventListener('click', function () { animateActivePage('wiz-in-prev'); });
    nextBtn.addEventListener('click', function () { animateActivePage('wiz-in-next'); });
  }

  /* 4. 流水新增高亮、打卡弹跳、勋章解锁、AI 气泡入场与校验微抖 */
  function initListAndFeedbackMotion() {
    ['entryRecentList', 'txTableBody'].forEach(function (id) {
      var wrap = document.getElementById(id);
      if (!wrap) return;
      var initialized = false;
      setTimeout(function () { initialized = true; }, 400);

      var mo = new MutationObserver(function () {
        if (!initialized || prefersReduced) return;
        var first = wrap.firstElementChild;
        if (first && first.tagName !== 'P') {
          triggerClass(first, 'tx-row-enter');
        }
      });
      mo.observe(wrap, { childList: true });
    });

    var savingsGrid = document.getElementById('fullSavingsGrid');
    if (savingsGrid) {
      var lastClickedAriaPrefix = '';
      savingsGrid.addEventListener('click', function (e) {
        var btn = e.target.closest('button');
        if (!btn) return;
        var aria = btn.getAttribute('aria-label') || '';
        lastClickedAriaPrefix = aria.split(' ¥')[0] || '';
      }, true);

      var gridMo = new MutationObserver(function () {
        if (!lastClickedAriaPrefix) return;
        var targetBtn = Array.prototype.find.call(savingsGrid.children, function (child) {
          return (child.getAttribute('aria-label') || '').indexOf(lastClickedAriaPrefix) === 0;
        });
        if (targetBtn) {
          triggerClass(targetBtn, 'tile-pop-anim');
          lastClickedAriaPrefix = '';
        }
      });
      gridMo.observe(savingsGrid, { childList: true });
    }

    var badgeWrap = document.getElementById('milestoneBadges');
    if (badgeWrap) {
      var goalTabsWrap = document.getElementById('savingsGoalTabs');
      var lastGoalId = '';
      var prevUnlocked = 0;
      var badgeMo = new MutationObserver(function () {
        var activeGoalBtn = goalTabsWrap ? goalTabsWrap.querySelector('.bg-ink') : null;
        var curGoalId = activeGoalBtn ? (activeGoalBtn.getAttribute('data-sel-goal') || '') : '';
        var unlockedNodes = badgeWrap.querySelectorAll('.border-forest-line');
        if (curGoalId !== lastGoalId) {
          lastGoalId = curGoalId;
          prevUnlocked = unlockedNodes.length;
          return;
        }
        if (unlockedNodes.length > prevUnlocked && prevUnlocked >= 0) {
          var newest = unlockedNodes[unlockedNodes.length - 1];
          triggerClass(newest, 'badge-unlock-anim');
        }
        prevUnlocked = unlockedNodes.length;
      });
      badgeMo.observe(badgeWrap, { childList: true, subtree: true });
    }

    var chatBox = document.getElementById('qaChatBox');
    if (chatBox) {
      var chatMo = new MutationObserver(function (mutations) {
        mutations.forEach(function (m) {
          m.addedNodes.forEach(function (node) {
            if (node.nodeType !== 1) return;
            var isUser = node.className && node.className.indexOf('ml-auto') !== -1;
            node.classList.add(isUser ? 'chat-bubble-user' : 'chat-bubble-ai');
          });
        });
      });
      chatMo.observe(chatBox, { childList: true });
    }

    var formInputPairs = [
      ['quickLedgerForm', 'qTxAmount'],
      ['manualLedgerForm', 'mTxAmount'],
      ['quickIncomeForm', 'qiAmount'],
      ['nlLedgerForm', 'nlLedgerInput']
    ];
    formInputPairs.forEach(function (pair) {
      var form = document.getElementById(pair[0]);
      var inp = document.getElementById(pair[1]);
      if (!form || !inp) return;
      form.addEventListener('submit', function () {
        var val = inp.value.trim();
        if (!val || (inp.type === 'number' && !(parseFloat(val) > 0))) {
          triggerClass(inp, 'motion-shake');
        }
      }, true);
    });
  }

  /* 5. 首页 Bento 卡片滚动错峰入场 (.reveal-up) */
  function initScrollReveal() {
    var items = document.querySelectorAll('.reveal-up');
    if (!items.length) return;

    if (prefersReduced || !('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('is-revealed'); });
      return;
    }

    function revealEl(el, delayMs) {
      if (el.classList.contains('is-revealed')) return;
      if (delayMs > 0) el.style.transitionDelay = delayMs + 'ms';
      el.classList.add('is-revealed');
      setTimeout(function () {
        el.style.transitionDelay = '';
      }, 520 + (delayMs || 0));
    }

    function revealVisibleInViewport() {
      var vh = window.innerHeight || 900;
      var idx = 0;
      items.forEach(function (el) {
        if (el.classList.contains('is-revealed')) return;
        var rect = el.getBoundingClientRect();
        if (rect.top < vh + 140 && rect.bottom > -40) {
          revealEl(el, idx * 45);
          io.unobserve(el);
          idx += 1;
        }
      });
    }

    var io = new IntersectionObserver(function (entries) {
      var visibleIdx = 0;
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          revealEl(entry.target, visibleIdx * 60);
          io.unobserve(entry.target);
          visibleIdx += 1;
        }
      });
    }, { threshold: 0.04, rootMargin: '0px 0px 80px 0px' });

    items.forEach(function (el) { io.observe(el); });

    var scrollTick = false;
    window.addEventListener('scroll', function () {
      if (scrollTick) return;
      scrollTick = true;
      requestAnimationFrame(function () {
        scrollTick = false;
        revealVisibleInViewport();
      });
    }, { passive: true });
    window.addEventListener('hashchange', function () {
      setTimeout(revealVisibleInViewport, 40);
    });

    var homeView = document.getElementById('appHomeView');
    if (homeView) {
      var homeMo = new MutationObserver(function () {
        if (homeView.classList.contains('hidden')) return;
        setTimeout(revealVisibleInViewport, 50);
      });
      homeMo.observe(homeView, { attributes: true, attributeFilter: ['class'] });
    }
  }

  function boot() {
    initSubtabSliders();
    initScrollOverflowMasks();
    initNumberTweening();
    initWizardDirection();
    initListAndFeedbackMotion();
    initScrollReveal();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
