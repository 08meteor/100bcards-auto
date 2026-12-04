/* 100bcards.com 快速控制台版 —— F12 打开控制台，粘贴整段回车
 * 自动抽卡: 开包 → 翻卡 → 回首页 循环
 * 停止: 在控制台执行  autoStop()    导出存档: autoExport()
 * 配置: autoCfg = { pollMs:400, chest:true, market:true, limit:0, name:'旅人', marketCheckMs:300000 }
 */
(() => {
  if (window.autoStop) { console.warn('已在运行，先执行 autoStop()'); return; }
  const cfg = { pollMs: 400, chest: true, market: true, limit: 0, name: '旅人', marketCheckMs: 120000 };
  window.autoCfg = cfg;

  const $ = s => document.querySelector(s);
  let on = true, opened = 0, t = null, lastMarketVisit = 0;

  const screen = () => document.body.dataset.screen || 'home';

  function dialogs() {
    const lv = $('#levelDialog');
    if (lv && !lv.hidden) { $('#levelDialogOk')?.click(); return true; }
    const d = $('#dialog');
    if (d && d.open) {
      const inp = $('#pastInput');
      if (inp && !inp.value) inp.value = cfg.name;
      const btn = d.querySelector('[data-past]') || d.querySelector('button');
      if (btn) { btn.click(); return true; }
    }
    return false;
  }

  function market() {
    let n = 0;
    document.querySelectorAll(
      '#baseOffer .claim:not([disabled]), .famous-offer .claim[data-free]:not([disabled]), [data-claim]:not([disabled])'
    ).forEach(b => { b.click(); n++; });
    return n;
  }

  function packLeft() {
    const c = $('#pileCount');
    if (!c || c.hidden) return null;
    return parseInt(c.textContent.replace(/[^\d]/g, ''), 10) || 0;
  }

  function tick() {
    if (!on) return;
    try {
      if (dialogs()) return next();
      const s = screen();
      if (s === 'result') { $('#againButton')?.click(); return next(); }
      if (s === 'market') {
        if (market() > 0) return next();
        lastMarketVisit = Date.now();
        $('#homeButton')?.click();
        return next();
      }
      if (s === 'home') {
        if ($('#pouch')?.getAttribute('aria-busy') === 'true') return next();
        const bb = $('#baseBatchButton');
        if (bb && !bb.hidden && !bb.disabled) { bb.click(); return next(); } // 基础包连抽（官方新版）
        if (cfg.market && Date.now() - lastMarketVisit >= (cfg.marketCheckMs || 120000)) {
          $('#marketButton')?.click();
          return next();
        }
        const left = packLeft();
        if (left === null || left > 0) {
          if (cfg.limit && opened >= cfg.limit) return stop(`已达上限 ${opened} 包`);
          $('#pouch')?.click();
          opened++;
          console.log(`[auto] 已开 ${opened} 包`);
          return next();
        }
        if (cfg.chest && $('#levelChest')?.classList.contains('has')) { $('#levelChest')?.click(); return next(); }
        if (!cfg.market) return stop('没有可开的卡包了');
        return next(); // 等下一次市场巡查（免费包刷新后自动去领）
      }
      // 兜底：卡在其它界面（图鉴/成就/关于等）时，自动返回首页
      if ($('#homeButton')) { $('#homeButton').click(); return next(); }
    } catch (e) { console.warn('[auto]', e); }
    next();
  }

  function next() { t = setTimeout(tick, cfg.pollMs); }

  window.autoStop = reason => {
    on = false; clearTimeout(t);
    console.log(`[auto] 已停止：${reason || '手动'}，共开 ${opened} 包`);
  };

  window.autoExport = () => {
    const data = localStorage.getItem('human-archive-pixel-2') || '{}';
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date(), p = n => String(n).padStart(2, '0');
    a.href = URL.createObjectURL(blob);
    a.download = `100bcards-存档-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    console.log('[auto] 存档已导出到下载目录');
  };

  console.log('[auto] 开始运行，autoStop() 停止，autoCfg 可改配置');
  tick();
})();
