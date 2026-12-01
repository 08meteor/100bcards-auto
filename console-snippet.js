/* 100bcards.com 快速控制台版 —— F12 打开控制台，粘贴整段回车
 * 自动抽卡: 开包 → 翻卡 → 回首页 循环
 * 停止: 在控制台执行  autoStop()
 * 配置: autoCfg = { pollMs:400, chest:true, market:true, limit:0, name:'旅人' }
 */
(() => {
  if (window.autoStop) { console.warn('已在运行，先执行 autoStop()'); return; }
  const cfg = { pollMs: 400, chest: true, market: true, limit: 0, name: '旅人' };
  window.autoCfg = cfg;

  const $ = s => document.querySelector(s);
  let on = true, opened = 0, t = null;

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
        $('#homeButton')?.click();
        return next();
      }
      if (s === 'home') {
        if ($('#pouch')?.getAttribute('aria-busy') === 'true') return next();
        const left = packLeft();
        if (left === null || left > 0) {
          if (cfg.limit && opened >= cfg.limit) return stop(`已达上限 ${opened} 包`);
          $('#pouch')?.click();
          opened++;
          console.log(`[auto] 已开 ${opened} 包`);
          return next();
        }
        if (cfg.chest) { $('#levelChest')?.click(); return next(); }
        if (cfg.market) { $('#marketButton')?.click(); return next(); }
        return stop('没有可开的卡包了');
      }
    } catch (e) { console.warn('[auto]', e); }
    next();
  }

  function next() { t = setTimeout(tick, cfg.pollMs); }

  window.autoStop = reason => {
    on = false; clearTimeout(t);
    console.log(`[auto] 已停止：${reason || '手动'}，共开 ${opened} 包`);
  };

  console.log('[auto] 开始运行，autoStop() 停止，autoCfg 可改配置');
  tick();
})();
