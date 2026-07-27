/* 周易占卦 · 交互逻辑（纯前端，本地运行） */
(function () {
  'use strict';

  var LS_SETTINGS = 'zhouyi_settings_v1';
  var LS_RECORDS = 'zhouyi_records_v1';

  var state = {
    settings: { sound: true, shake: false, dark: false },
    records: []
  };
  var current = { hex: null, binary: null, question: '', moving: [] };
  var deferredPrompt = null;
  var lastShake = 0;
  var animating = false;

  /* ---------- 工具 ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function loadStore(key, def) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; }
    catch (e) { return def; }
  }
  function saveStore(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, 1800);
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDate(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function findHex(bin) {
    for (var i = 0; i < HEXAGRAMS.length; i++) if (HEXAGRAMS[i].binary === bin) return HEXAGRAMS[i];
    return null;
  }

  /* ---------- 卦象渲染 ---------- */
  var POS = ['初', '二', '三', '四', '五', '上'];
  function posName(i, yang) { return POS[i] + (yang ? '九' : '六'); }

  function renderLines(binary, movingSet, sizeClass) {
    var html = '<div class="yao-fig ' + (sizeClass || 'fig-lg') + '">';
    // 自下而上：索引 5(最上) -> 0(最下)
    for (var i = 5; i >= 0; i--) {
      var yang = binary.charAt(i) === '1';
      var pos = i + 1;
      var changing = movingSet && movingSet.indexOf(pos) >= 0;
      var mark = '';
      if (changing) mark = '<span class="yao-mark">' + (yang ? '○' : '×') + '</span>';
      var inner;
      if (yang) {
        inner = '';
      } else {
        inner = '<span class="seg"></span><span class="seg"></span>';
      }
      html += '<div class="yao-line">' +
        '<span class="yao-pos">' + posName(i, yang) + '</span>' +
        '<div class="yao-bar ' + (yang ? 'yang' : 'yin') + (changing ? ' changing' : '') + '">' +
        inner + mark + '</div></div>';
    }
    html += '</div>';
    return html;
  }

  /* ---------- 音效（合成铜钱碰撞） ---------- */
  var audioCtx = null;
  function playCoin() {
    if (!state.settings.sound) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var now = audioCtx.currentTime;
      [2400, 3300].forEach(function (f, k) {
        var o = audioCtx.createOscillator();
        var g = audioCtx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(f, now + k * 0.04);
        o.frequency.exponentialRampToValueAtTime(f * 0.6, now + k * 0.04 + 0.18);
        g.gain.setValueAtTime(0.0001, now + k * 0.04);
        g.gain.exponentialRampToValueAtTime(0.18, now + k * 0.04 + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, now + k * 0.04 + 0.2);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(now + k * 0.04); o.stop(now + k * 0.04 + 0.22);
      });
    } catch (e) { /* 忽略音频错误 */ }
  }

  /* ---------- 起卦 ---------- */
  function tossLine() {
    // 三枚硬币：字面=2，花面=3；和 6(老阴) 7(少阳) 8(少阴) 9(老阳)
    var heads = 0;
    for (var c = 0; c < 3; c++) if (Math.random() < 0.5) heads++;
    var val = 6 + heads; // 6,7,8,9
    return {
      val: val,
      yang: (val === 7 || val === 9),
      changing: (val === 6 || val === 9)
    };
  }
  function generateLines() {
    var lines = [], bin = '';
    for (var i = 0; i < 6; i++) {
      var l = tossLine();
      lines.push(l);
      bin += l.yang ? '1' : '0';
    }
    var moving = [];
    lines.forEach(function (l, i) { if (l.changing) moving.push(i + 1); });
    return { bin: bin, moving: moving };
  }

  function doDivine() {
    if (animating) return;
    animating = true;
    var tube = $('tube');
    tube.classList.remove('shake'); void tube.offsetWidth; tube.classList.add('shake');
    playCoin();
    setTimeout(function () { tube.classList.remove('shake'); animating = false; }, 600);

    var r = generateLines();
    current.binary = r.bin;
    current.moving = r.moving;
    current.hex = findHex(r.bin);
    if (!current.hex) { toast('起卦异常，请重试'); return; }

    // 卦象卡
    var fig = $('hexagramFig');
    fig.innerHTML = renderLines(r.bin, r.moving, 'fig-lg');
    var meta = $('hexagramMeta');
    meta.innerHTML =
      '<div class="hm-name">' + esc(current.hex.name) + '</div>' +
      '<div class="hm-sub">上' + esc(current.hex.upper) + '　下' + esc(current.hex.lower) + '</div>' +
      '<div class="hm-seq">第 ' + current.hex.seq + ' 卦</div>';
    $('hexagramCard').classList.remove('hidden');
    $('questionCard').classList.remove('hidden');
    $('resultWrap').classList.add('hidden');
    $('resultWrap').innerHTML = '';
    $('questionInput').value = '';
    $('charCount').textContent = '0';
    $('tubeHint').textContent = '再点卦筒可重新起卦';
    $('hexagramCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function resetDivine() {
    current = { hex: null, binary: null, question: '', moving: [] };
    $('hexagramCard').classList.add('hidden');
    $('questionCard').classList.add('hidden');
    $('resultWrap').classList.add('hidden');
    $('resultWrap').innerHTML = '';
    $('tubeHint').textContent = '点击卦筒 或 摇一摇手机起卦';
  }

  /* ---------- 解卦结果 ---------- */
  function coreOf(hex) { return hex.plain.split('。')[0] + '。'; }

  function resultCardsHTML(hex, question, moving) {
    var movingSet = moving;
    var lead = question ? '你问的是：「' + esc(question) + '」。<br>' : '';
    var cards = '';

    // 1 基础信息
    cards += '<div class="result-card">' +
      '<h3>基础信息</h3>' +
      '<div class="rc-basic">' +
      '<div class="rc-fig fig-sm">' + renderLines(hex.binary, movingSet, 'fig-sm') + '</div>' +
      '<div class="rc-basic-info">' +
      '<div class="rc-name">' + esc(hex.name) + '（第' + hex.seq + '卦）</div>' +
      '<div class="rc-trigram">上' + esc(hex.upper) + '　下' + esc(hex.lower) + '</div>' +
      '</div></div>' +
      '<div class="rc-core">' + esc(coreOf(hex)) + '</div>' +
      '</div>';

    // 2 卦辞原文
    cards += '<div class="result-card">' +
      '<h3>卦辞原文</h3>' +
      '<div class="guaci-orig">' + esc(hex.guaCi) + '</div>' +
      '<div class="guaci-src">— 通行本《周易》</div>' +
      '</div>';

    // 3 通俗解读
    cards += '<div class="result-card">' +
      '<h3>通俗解读</h3>' +
      '<div class="rc-text">' + lead + esc(hex.plain) + '</div>' +
      '</div>';

    // 4 动爻提示
    cards += '<div class="result-card"><h3>动爻提示</h3>';
    if (moving.length) {
      moving.forEach(function (p) {
        var y = hex.yao[p - 1];
        cards += '<div class="yao-item">' +
          '<div class="yao-head">' + esc(y.ci) + '</div>' +
          '<div class="yao-plain">' + esc(y.plain) + '</div></div>';
      });
    } else {
      cards += '<div class="rc-text">本次为静卦，六爻皆静，整体以本卦卦义为准；宜沉住气、按部就班，不急于求变。</div>';
    }
    cards += '</div>';

    // 5 行动建议
    cards += '<div class="result-card"><h3>行动建议</h3><div class="advice-grid">' +
      '<div class="advice-col do"><h4>宜做</h4><ul>' +
      hex.yi.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') +
      '</ul></div>' +
      '<div class="advice-col dont"><h4>忌做</h4><ul>' +
      hex.ji.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') +
      '</ul></div></div></div>';

    // 参考小字
    cards += '<div class="ref-note">解卦参考通行本《周易》及权威通俗解读，仅供文化交流参考。</div>';
    return cards;
  }

  function doInterpret() {
    if (!current.hex) { toast('请先起卦'); return; }
    current.question = $('questionInput').value.trim();
    var html = resultCardsHTML(current.hex, current.question, current.moving);
    html += '<div class="result-foot">' +
      '<button class="btn btn-outline" data-act="save">保存到记录</button>' +
      '<button class="btn btn-outline" data-act="copy">复制全文</button>' +
      '<button class="btn btn-primary" data-act="again">再占一卦</button>' +
      '</div>';
    var wrap = $('resultWrap');
    wrap.innerHTML = html;
    wrap.classList.remove('hidden');
    wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function buildPlainText(hex, question, moving, withHeader) {
    var lines = [];
    if (withHeader) lines.push('【周易占卦 · ' + hex.name + '（第' + hex.seq + '卦）】');
    lines.push('上' + hex.upper + ' 下' + hex.lower);
    lines.push('卦辞：' + hex.guaCi);
    lines.push('核心：' + coreOf(hex));
    if (question) lines.push('所问：' + question);
    lines.push('解读：' + hex.plain);
    if (moving.length) {
      lines.push('动爻：');
      moving.forEach(function (p) {
        var y = hex.yao[p - 1];
        lines.push('  ' + y.ci + ' ' + y.plain);
      });
    } else {
      lines.push('动爻：本次为静卦，以本卦卦义为准。');
    }
    lines.push('宜做：' + hex.yi.join('；'));
    lines.push('忌做：' + hex.ji.join('；'));
    lines.push('——解卦参考通行本《周易》及权威通俗解读，仅供文化交流参考。');
    return lines.join('\n');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制全文'); }, fallbackCopy.bind(null, text));
    } else { fallbackCopy(text); }
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
      toast('已复制全文');
    } catch (e) { toast('复制失败，请手动选择'); }
  }

  function saveRecord() {
    if (!current.hex) return;
    var rec = {
      id: Date.now() + '_' + Math.floor(Math.random() * 1e4),
      ts: Date.now(),
      binary: current.binary,
      question: current.question,
      moving: current.moving.slice()
    };
    state.records.push(rec);
    saveStore(LS_RECORDS, state.records);
    toast('已保存到记录');
    renderRecords();
  }

  /* ---------- 标签页 ---------- */
  function switchTab(name) {
    var tabs = document.querySelectorAll('.tab');
    tabs.forEach(function (t) {
      var on = t.dataset.tab === name;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ['divine', 'library', 'records', 'settings'].forEach(function (n) {
      var p = $('panel-' + n);
      if (n === name) { p.hidden = false; p.classList.add('active'); }
      else { p.hidden = true; p.classList.remove('active'); }
    });
  }

  /* ---------- 卦库 ---------- */
  function renderLib(filter) {
    filter = (filter || '').trim();
    var grid = $('libGrid');
    var html = '';
    HEXAGRAMS.forEach(function (h) {
      var f = filter.toLowerCase();
      if (f) {
        var hit = h.name.indexOf(filter) >= 0 ||
          String(h.seq) === filter ||
          h.pinyin.toLowerCase().indexOf(f) >= 0;
        if (!hit) return;
      }
      html += '<div class="lib-item" data-seq="' + h.seq + '">' +
        '<div class="li-fig fig-xs">' + renderLines(h.binary, null, 'fig-xs') + '</div>' +
        '<div class="li-seq">第' + h.seq + '卦</div>' +
        '<div class="li-name">' + esc(h.name) + '</div></div>';
    });
    if (!html) html = '<p class="rec-empty">未找到相关卦象</p>';
    grid.innerHTML = html;
  }

  function openHexModal(hex) {
    var body = $('modalBody');
    var html = '';
    html += '<div class="modal-fig fig-modal">' + renderLines(hex.binary, null, 'fig-modal') + '</div>';
    html += '<h2 class="modal-title">' + esc(hex.name) + '</h2>';
    html += '<p class="modal-sub">第 ' + hex.seq + ' 卦　上' + esc(hex.upper) + '　下' + esc(hex.lower) + '</p>';
    html += '<div class="result-card" style="box-shadow:none;border-color:var(--line)"><h3>卦辞原文</h3>' +
      '<div class="guaci-orig">' + esc(hex.guaCi) + '</div>' +
      '<div class="guaci-src">— 通行本《周易》</div></div>';
    html += '<div class="result-card" style="box-shadow:none;border-color:var(--line)"><h3>通俗解读</h3>' +
      '<div class="rc-text">' + esc(hex.plain) + '</div></div>';
    html += '<div class="result-card" style="box-shadow:none;border-color:var(--line)"><h3>行动建议</h3>' +
      '<div class="advice-grid">' +
      '<div class="advice-col do"><h4>宜做</h4><ul>' + hex.yi.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
      '<div class="advice-col dont"><h4>忌做</h4><ul>' + hex.ji.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
      '</div></div>';
    html += '<div class="ref-note">解卦参考通行本《周易》及权威通俗解读，仅供文化交流参考。</div>';
    body.innerHTML = html;
    $('modalMask').hidden = false;
  }

  /* ---------- 记录 ---------- */
  function renderRecords() {
    var q = $('recSearch').value.trim();
    var sort = $('recSort').value;
    var list = state.records.slice();
    list.sort(function (a, b) { return sort === 'asc' ? a.ts - b.ts : b.ts - a.ts; });
    var box = $('recordsList');
    if (!list.length) {
      box.innerHTML = '<p class="rec-empty">还没有占卦记录<br>去「开始占卦」摇一卦吧</p>';
      return;
    }
    var html = '';
    list.forEach(function (r) {
      var hex = findHex(r.binary);
      if (!hex) return;
      var qMatch = !q || hex.name.indexOf(q) >= 0 || (r.question && r.question.indexOf(q) >= 0);
      if (!qMatch) return;
      var summary = r.question ? esc(r.question) : '（未填写问题）';
      var detail = resultCardsHTML(hex, r.question, r.moving);
      html += '<div class="rec-item" data-id="' + r.id + '">' +
        '<div class="rec-head">' +
        '<div class="rh-fig fig-xs">' + renderLines(hex.binary, r.moving, 'fig-xs') + '</div>' +
        '<div class="rh-info"><div class="rh-name">' + esc(hex.name) + '</div>' +
        '<div class="rh-q">' + summary + '</div></div>' +
        '<div class="rh-date">' + fmtDate(r.ts) + '</div>' +
        '<div class="rh-arrow">▾</div></div>' +
        '<div class="rec-detail"><div class="rd-inner">' + detail +
        '<div class="rd-actions">' +
        '<button class="btn btn-outline" data-rec="copy">复制全文</button>' +
        '<button class="btn btn-danger" data-rec="del">删除此条</button>' +
        '</div></div></div></div>';
    });
    if (!html) html = '<p class="rec-empty">没有匹配的记录</p>';
    box.innerHTML = html;
  }

  function deleteRecord(id) {
    state.records = state.records.filter(function (r) { return r.id !== id; });
    saveStore(LS_RECORDS, state.records);
    renderRecords();
    toast('已删除该记录');
  }

  /* ---------- 设置 / 数据管理 ---------- */
  function applyTheme() {
    var dark = state.settings.dark;
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#17120d' : '#3c2f26');
    $('toggleDark').checked = dark;
  }
  function syncSettingsUI() {
    $('toggleSound').checked = state.settings.sound;
    $('toggleShake').checked = state.settings.shake;
    $('toggleDark').checked = state.settings.dark;
  }

  function exportData() {
    var data = {
      app: 'zhouyi-divination', version: 1,
      exportedAt: new Date().toISOString(),
      settings: state.settings, records: state.records
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'zhouyi-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('已导出备份文件');
  }

  function importData(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        if (!data || !Array.isArray(data.records)) throw new Error('格式不符');
        if (!confirm('导入将覆盖当前所有记录与设置，确定继续？')) return;
        state.records = data.records;
        if (data.settings) state.settings = Object.assign(state.settings, data.settings);
        saveStore(LS_RECORDS, state.records);
        saveStore(LS_SETTINGS, state.settings);
        applyTheme(); syncSettingsUI(); renderRecords();
        toast('导入成功');
      } catch (e) { toast('备份文件无效'); }
    };
    reader.readAsText(file);
  }

  function clearAll() {
    if (!confirm('确定清空所有占卦记录与设置？此操作不可恢复。')) return;
    state.records = [];
    state.settings = { sound: true, shake: false, dark: false };
    saveStore(LS_RECORDS, state.records);
    saveStore(LS_SETTINGS, state.settings);
    applyTheme(); syncSettingsUI(); renderRecords(); resetDivine();
    toast('已清空所有数据');
  }

  /* ---------- 摇一摇 ---------- */
  function requestMotion() {
    if (typeof DeviceMotionEvent !== 'undefined' &&
        typeof DeviceMotionEvent.requestPermission === 'function') {
      DeviceMotionEvent.requestPermission().then(function (res) {
        if (res === 'granted') window.addEventListener('devicemotion', onMotion);
      }).catch(function () {});
    } else if (typeof DeviceMotionEvent !== 'undefined') {
      window.addEventListener('devicemotion', onMotion);
    }
  }
  var lastAcc = { x: 0, y: 0, z: 0 };
  function onMotion(e) {
    if (!state.settings.shake) return;
    if (document.querySelector('.tab.active').dataset.tab !== 'divine') return;
    var a = e.accelerationIncludingGravity || e.acceleration;
    if (!a) return;
    var dx = Math.abs((a.x || 0) - lastAcc.x);
    var dy = Math.abs((a.y || 0) - lastAcc.y);
    var dz = Math.abs((a.z || 0) - lastAcc.z);
    lastAcc = { x: a.x || 0, y: a.y || 0, z: a.z || 0 };
    if (dx + dy + dz > 28) {
      var now = Date.now();
      if (now - lastShake > 1200) { lastShake = now; doDivine(); }
    }
  }

  /* ---------- PWA ---------- */
  function registerSW() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }
  function setupInstall() {
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault(); deferredPrompt = e;
      $('btnInstall').hidden = false;
      $('pwaHint').textContent = '点击下方按钮，即可把本工具安装到手机主屏，像原生 App 一样使用。';
    });
    $('btnInstall').addEventListener('click', function () {
      if (!deferredPrompt) { toast('请通过浏览器菜单「添加到主屏幕」'); return; }
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function () { deferredPrompt = null; $('btnInstall').hidden = true; });
    });
    window.addEventListener('appinstalled', function () { $('btnInstall').hidden = true; });
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    // 标签
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { switchTab(t.dataset.tab); });
    });
    // 卦筒
    $('tube').addEventListener('click', doDivine);
    $('tube').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doDivine(); }
    });
    // 字数
    $('questionInput').addEventListener('input', function () {
      $('charCount').textContent = this.value.length;
    });
    $('btnInterpret').addEventListener('click', doInterpret);
    $('btnResetDivine').addEventListener('click', function () { resetDivine(); switchTab('divine'); });

    // 结果区按钮（事件委托）
    $('resultWrap').addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      var act = b.dataset.act;
      if (act === 'save') saveRecord();
      else if (act === 'copy') copyText(buildPlainText(current.hex, current.question, current.moving, true));
      else if (act === 'again') { resetDivine(); $('tube').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    });

    // 卦库搜索 + 点击
    $('libSearch').addEventListener('input', function () { renderLib(this.value); });
    $('libGrid').addEventListener('click', function (e) {
      var it = e.target.closest('.lib-item'); if (!it) return;
      var hex = HEXAGRAMS[parseInt(it.dataset.seq, 10) - 1];
      if (hex) openHexModal(hex);
    });
    // 弹窗关闭
    $('modalClose').addEventListener('click', function () { $('modalMask').hidden = true; });
    $('modalMask').addEventListener('click', function (e) { if (e.target === this) this.hidden = true; });

    // 记录搜索/排序/展开/操作
    $('recSearch').addEventListener('input', renderRecords);
    $('recSort').addEventListener('change', renderRecords);
    $('recordsList').addEventListener('click', function (e) {
      var act = e.target.closest('[data-rec]');
      if (act) {
        var item = act.closest('.rec-item');
        var id = item.dataset.id;
        var rec = state.records.find(function (r) { return r.id === id; });
        if (act.dataset.rec === 'del') { deleteRecord(id); return; }
        if (act.dataset.rec === 'copy' && rec) {
          var hex = findHex(rec.binary);
          copyText(buildPlainText(hex, rec.question, rec.moving, true));
        }
        return;
      }
      var head = e.target.closest('.rec-head');
      if (head) head.parentElement.classList.toggle('open');
    });

    // 设置
    $('toggleSound').addEventListener('change', function () {
      state.settings.sound = this.checked; saveStore(LS_SETTINGS, state.settings);
    });
    $('toggleShake').addEventListener('change', function () {
      state.settings.shake = this.checked; saveStore(LS_SETTINGS, state.settings);
      if (this.checked) requestMotion();
    });
    $('toggleDark').addEventListener('change', function () {
      state.settings.dark = this.checked; saveStore(LS_SETTINGS, state.settings); applyTheme();
    });
    $('btnExport').addEventListener('click', exportData);
    $('btnImport').addEventListener('click', function () { $('fileImport').click(); });
    $('fileImport').addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) importData(e.target.files[0]);
      e.target.value = '';
    });
    $('btnClearData').addEventListener('click', clearAll);
  }

  /* ---------- 初始化 ---------- */
  function init() {
    state.settings = Object.assign(state.settings, loadStore(LS_SETTINGS, {}));
    state.records = loadStore(LS_RECORDS, []);
    if (!Array.isArray(state.records)) state.records = [];
    applyTheme();
    syncSettingsUI();
    renderLib('');
    renderRecords();
    bindEvents();
    if (state.settings.shake) requestMotion();
    registerSW();
    setupInstall();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
