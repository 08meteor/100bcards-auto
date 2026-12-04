// ==UserScript==
// @name         100bcards 全自动抽卡
// @namespace    https://100bcards.com/
// @version      1.0.0
// @description  「1 in 100 Billion / 1000亿分之一」全自动开包：自动翻卡、开宝箱、领市场免费包、自动填前世名字、可设上限
// @match        https://100bcards.com/*
// @match        https://www.100bcards.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  /* ---------------- 配置（面板里可改） ---------------- */
  const STORE_KEY = 'human-archive-pixel-2'; // 游戏存档在 localStorage 的 key
  const cfg = {
    pollMs: 400,        // 轮询间隔，越小抽得越快（建议 300~600）
    chest: true,        // 没包时自动点宝箱换包
    market: true,       // 没包且没宝箱时，自动去市场领免费包
    marketCheckMs: 2 * 60 * 1000, // 定期巡查市场间隔：免费包5分钟冷却，每2分钟查一次可第一时间领到
    limit: 0,           // 本次最多开多少包，0 = 无限制
    autoName: '旅人',   // 前世/同名卡自动填的名字
  };

  /* ---------------- 运行状态 ---------------- */
  let running = false;
  let timer = null;
  let opened = 0;
  let stopPending = false; // 达到上限后：开完当前包就停
  let lastMarketVisit = 0; // 上次巡查市场的时间戳
  const startedAt = Date.now();
  let lastAction = '';

  const $ = s => document.querySelector(s);
  const screen = () => document.body.dataset.screen || 'home';

  /* ---------------- 面板 UI ---------------- */
  const panel = document.createElement('div');
  panel.id = 'auto-panel';
  panel.innerHTML = `
    <style>
      #auto-panel{position:fixed;top:14px;right:14px;z-index:2147483647;font:12px/1.5 -apple-system,
        "PingFang SC","Microsoft YaHei",sans-serif;color:#eee;background:rgba(20,22,30,.92);
        border:1px solid rgba(255,255,255,.18);border-radius:12px;padding:10px 12px;width:200px;
        backdrop-filter:blur(6px);box-shadow:0 6px 24px rgba(0,0,0,.45);user-select:none}
      #auto-panel .t{font-weight:700;font-size:13px;margin-bottom:6px;display:flex;justify-content:space-between}
      #auto-panel .row{display:flex;align-items:center;gap:6px;margin:4px 0}
      #auto-panel label{flex:1;cursor:pointer}
      #auto-panel input[type=number]{width:52px;background:#000;color:#eee;border:1px solid #555;
        border-radius:6px;padding:2px 4px}
      #auto-panel .stat{color:#9fd28f;min-height:16px;white-space:pre-line}
      #auto-panel button{cursor:pointer;border:0;border-radius:8px;padding:5px 10px;font-weight:700;width:100%}
      #auto-panel .go{background:#3fae5a;color:#fff}
      #auto-panel .exp{background:#2b6cb0;color:#fff;margin-top:6px}
      #auto-panel .halt{background:#c0392b;color:#fff}
      #auto-panel .min{background:transparent;color:#aaa;font-size:14px;padding:0 4px;width:auto}
    </style>
    <div class="t"><span>自动抽卡</span><button class="min" id="ap-min">–</button></div>
    <div id="ap-body">
      <div class="row"><label><input type="checkbox" id="ap-chest" checked> 自动开宝箱</label></div>
      <div class="row"><label><input type="checkbox" id="ap-market" checked> 自动领市场免费包</label></div>
      <div class="row"><label>上限 <input type="number" id="ap-limit" value="0" min="0" step="10"></label><span style="color:#888">包</span></div>
      <button class="go" id="ap-toggle">▶ 开始</button>
      <button class="exp" id="ap-export">⬇ 导出存档</button>
      <div class="stat" id="ap-stat">未运行</div>
    </div>`;
  document.documentElement.appendChild(panel);

  const stat = $('#ap-stat');
  $('#ap-min').onclick = () => {
    const b = $('#ap-body');
    b.style.display = b.style.display === 'none' ? '' : 'none';
    $('#ap-min').textContent = b.style.display === 'none' ? '+' : '–';
  };
  $('#ap-chest').onchange = e => (cfg.chest = e.target.checked);
  $('#ap-market').onchange = e => (cfg.market = e.target.checked);
  $('#ap-limit').onchange = e => (cfg.limit = Math.max(0, +e.target.value || 0));

  function updateStat(extra) {
    const mins = Math.floor((Date.now() - startedAt) / 60000);
    stat.textContent =
      `${running ? '● 运行中' : '■ 已停止'} | 已开 ${opened} 包\n` +
      `${mins} 分钟` + (extra ? `\n${extra}` : '');
  }

  /* ---------------- 工具 ---------------- */
  function packLeft() {
    const chip = $('#pileCount');
    if (!chip || chip.hidden) return null;
    const n = parseInt(chip.textContent.replace(/[^\d]/g, ''), 10);
    return Number.isFinite(n) ? n : null;
  }
  function click(el) { if (el) el.click(); }

  function handleDialogs() {
    // 升级弹窗：直接确认
    const lv = $('#levelDialog');
    if (lv && !lv.hidden) { click($('#levelDialogOk')); return true; }
    // 通用对话框（前世/同名卡命名）
    const d = $('#dialog');
    if (d && d.open) {
      const input = $('#pastInput');
      const btn = d.querySelector('[data-past]');
      if (input) {
        if (!input.value) input.value = cfg.autoName;
        click(btn || d.querySelector('button.claim'));
        return true;
      }
      // 其它对话框（公告等）：有确定按钮就点掉
      const ok = d.querySelector('button');
      if (ok) { click(ok); return true; }
    }
    return false;
  }

  /* ---------------- 市场流程 ---------------- */
  function marketClaims() {
    let got = 0;
    for (const sel of ['#baseOffer .claim:not([disabled])',
                       '.famous-offer .claim[data-free]:not([disabled])',
                       '[data-claim]:not([disabled])']) {
      document.querySelectorAll(sel).forEach(b => { click(b); got++; });
    }
    return got;
  }
  function goMarket() { click($('#marketButton')); }

  /* ---------------- 主循环 ---------------- */
  function tick() {
    if (!running) return;
    try {
      if (handleDialogs()) return next('处理弹窗');

      const s = screen();

      if (s === 'result') {
        // 翻卡 / 回首页（按钮内部有守卫，连点安全）
        click($('#againButton'));
        return next('翻卡中');
      }

      if (s === 'market') {
        if (marketClaims() > 0) return next('市场领取');
        lastMarketVisit = Date.now(); // 本次巡查结束，安排下一次定期巡查
        click($('#homeButton')); // 领完回首页
        return next('返回首页');
      }

      if (s === 'home') {
        const left = packLeft();
        const pouch = $('#pouch');

        // 卡包动画进行中，等它
        if (pouch && pouch.getAttribute('aria-busy') === 'true') return next('开包动画');

        // 基础包连抽（官方新版功能，等级≥20解锁）：游戏会自动连抽连放，比逐包快得多
        const bb = $('#baseBatchButton');
        if (bb && !bb.hidden && !bb.disabled) {
          click(bb);
          return next('基础包连抽');
        }

        // 定期巡查市场：即使还有包，也要按时去领免费包（基础免费包每5分钟刷新）
        if (cfg.market && Date.now() - lastMarketVisit >= cfg.marketCheckMs) {
          goMarket();
          return next('定期巡查市场');
        }

        const hasPack = left === null ? true : left > 0;
        if (hasPack && pouch) {
          if (stopPending) { stop('已达上限'); return; }
          click(pouch);
          opened++;
          if (cfg.limit && opened >= cfg.limit) stopPending = true;
          return next(`开第 ${opened} 包`);
        }

        // 没包了：宝箱有货先开宝箱；否则等下一次市场巡查（免费包刷新后自动去领）
        if (cfg.chest && $('#levelChest')?.classList.contains('has')) {
          click($('#levelChest'));
          return next('开宝箱');
        }
        if (!cfg.market) stop('没有可开的卡包了');
        return next('等待免费包刷新');
      }

      // 兜底：卡在其它界面（图鉴/成就/关于等）时，自动返回首页
      if ($('#homeButton')) {
        click($('#homeButton'));
        return next('返回首页');
      }
    } catch (e) {
      console.warn('[auto]', e);
    }
    next();
  }

  function next(tag) {
    if (tag && tag !== lastAction) { lastAction = tag; updateStat(tag); }
    else if (!tag) updateStat();
    timer = setTimeout(tick, cfg.pollMs);
  }

  /* ---------------- 启停 ---------------- */
  const btn = $('#ap-toggle');
  function start() {
    if (running) return;
    running = true; stopPending = false;
    btn.textContent = '■ 停止'; btn.className = 'halt';
    tick();
  }
  function stop(reason) {
    running = false;
    clearTimeout(timer);
    btn.textContent = '▶ 开始'; btn.className = 'go';
    updateStat(reason || '');
  }
  btn.onclick = () => (running ? stop() : start());

  /* ---------------- 存档导出 ---------------- */
  $('#ap-export').onclick = () => {
    try {
      const data = localStorage.getItem(STORE_KEY) || '{}';
      const blob = new Blob([data], { type: 'application/json' });
      const a = document.createElement('a');
      const d = new Date(), p = n => String(n).padStart(2, '0');
      a.href = URL.createObjectURL(blob);
      a.download = `100bcards-存档-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      updateStat('存档已导出到下载目录');
    } catch (e) {
      updateStat('导出失败: ' + e.message);
    }
  };

  updateStat();
  console.log('[100bcards 自动抽卡] 已加载，点击右上角面板开始');
})();
