'use strict';

globalThis.RiftOps = (() => {
  const { kits, routes } = globalThis.Rift;
  const gear = ['phase', 'ward', 'relay'];
  const channels = ['open', 'closed'];
  const pages = { analytics: '成效儀表板', network: '社交網絡與推薦', strategy: '策略管理' };
  const storage = { rounds: 'star-rift-ops-rounds-v1', strategy: 'star-rift-ops-strategy-v1',
    friendRule: 'star-rift-ops-friend-rule-v1' };
  const factors = [
    { key: 'friend', name: '好友訊息', detail: '當前頻道有隊友推薦的裝備。' },
    { key: 'budget', name: '可負擔性', detail: '選擇當下的餘額足以支付標價。' },
    { key: 'plan', name: '原計畫', detail: '玩家開局列為首選的裝備。' },
  ];
  const presets = [
    { name: '好友訊息優先', values: { friend: 60, budget: 30, plan: 10 } },
    { name: '可負擔性優先', values: { friend: 25, budget: 60, plan: 15 } },
    { name: '原計畫優先', values: { friend: 25, budget: 20, plan: 55 } },
  ];
  const aliases = { player: '玩家', kui: '魁魁', zheng: '小正' };
  const contacts = [
    { name: '谷谷', role: '礦區運輸', adjacent: ['kui'], similarity: 86 },
    { name: '阿岑', role: '航線勘查', adjacent: [], similarity: 92 },
    { name: '小岐', role: '深層採掘', adjacent: ['zheng'], similarity: 77 },
    { name: '森森', role: '飛船維修', adjacent: ['kui', 'zheng'], similarity: 63 },
  ];
  const strategySample = { plan: 'ward', peerGear: 'phase', rainGear: 'relay', budgetBefore: 50 };
  const timeFormatter = new Intl.DateTimeFormat('zh-TW', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    second: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Taipei',
  });
  const format = new Intl.NumberFormat('zh-TW');
  const memory = {};
  let temporary = false;
  let selectedRound = '';
  let selectedChannel = 'closed';
  let selectedMember = 'kui';
  let configFeedback = '';
  let root;

  function read(key, fallback) {
    if (Object.hasOwn(memory, key)) return memory[key];
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      delete memory[key];
    } catch {
      temporary = true;
      memory[key] = value;
    }
  }

  function rounds() {
    const value = read(storage.rounds, []);
    return Array.isArray(value) ? value.filter(round => typeof round?.id === 'string' &&
      Number.isFinite(round.completedAt) && Array.isArray(round.results) &&
      round.results.length === 2 && round.results.every((item, index) =>
        item?.key === channels[index] && gear.includes(item.plan) && gear.includes(item.peerGear) &&
        (item.rainGear == null || gear.includes(item.rainGear)) &&
        (gear.includes(item.upgrade) || item.upgrade === 'base') &&
        Number.isFinite(item.credits) && Number.isFinite(item.budgetBefore) &&
        Number.isFinite(item.budgetAfter))) : [];
  }

  function record(mission) {
    if (mission.results.length !== 2) return;
    const saved = rounds();
    const entry = { id: mission.id, completedAt: mission.completedAt,
      results: mission.results.map(({ note, ...row }) => row) };
    selectedRound = entry.id;
    if (!saved.some(round => round.id === entry.id)) write(storage.rounds, [entry, ...saved]);
  }

  function strategy() {
    const saved = read(storage.strategy, presets[0].values);
    const clean = Object.fromEntries(factors.map(({ key }) => {
      const value = Number(saved?.[key]);
      return [key, Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0];
    }));
    return Object.values(clean).some(Boolean) ? clean : { ...presets[0].values };
  }

  function friendRule() {
    return read(storage.friendRule, 'mutual') === 'explore' ? 'explore' : 'mutual';
  }

  function section() {
    const match = /^#ops\/(analytics|network|strategy)$/.exec(window.location.hash);
    return match?.[1] ?? null;
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
  }

  function gearName(key) {
    return Object.hasOwn(kits, key) ? kits[key].name : '—';
  }

  function selectedGear(item) {
    return item.decision === '本次不購買' ? '—' : gearName(item.upgrade);
  }

  function isRecommendation(item, key) {
    return Boolean(key) && item.upgrade === key;
  }

  function selectionChange(item) {
    if (item.decision === '本次不購買') return '本次不購買';
    if (item.upgrade === 'base') return '選擇基本飛船';
    if (item.upgrade === item.plan) return '維持起初選擇';
    if (isRecommendation(item, item.peerGear)) return '選魁魁推薦';
    if (isRecommendation(item, item.rainGear)) return '選小正推薦';
    return '選擇其他裝備';
  }

  function roundLabel(round) {
    return timeFormatter.format(round.completedAt);
  }

  function selected(saved) {
    return saved.find(round => round.id === selectedRound) ?? saved[0];
  }

  function picker(saved, round) {
    if (!round) return '';
    return '<label class="ops-field ops-round">觀測輪次 <select id="ops-round">' +
      saved.map(entry => '<option value="' + esc(entry.id) + '"' + (entry.id === round.id ? ' selected' : '') + '>' +
        roundLabel(entry) + '</option>').join('') + '</select></label>';
  }

  function table(headers, rows) {
    return '<div class="ops-table-wrap" tabindex="0" role="region" aria-label="可橫向捲動的資料表"><table><thead><tr>' +
      headers.map(header => '<th scope="col">' + esc(header) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(([name, ...values]) => '<tr><th scope="row">' + esc(name) + '</th>' +
        values.map(value => '<td>' + esc(value) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>';
  }

  function percent(count, total) {
    return total ? format.format(Math.round(100 * count / total)) + '%' : '—';
  }

  function metric(label, value, unit, note) {
    return '<div class="ops-card ops-metric"><p>' + label + '</p><strong>' + format.format(value) +
      ' <small>' + unit + '</small></strong><span>' + note + '</span></div>';
  }

  function statistics(saved) {
    const items = saved.flatMap(round => round.results);
    return channels.map(key => {
      const filtered = items.filter(item => item.key === key);
      return {
        key, count: filtered.length,
        purchases: filtered.filter(item => item.decision === '購買裝備').length,
        topUps: filtered.filter(item => item.decision === '前往儲值').length,
        kui: filtered.filter(item => isRecommendation(item, item.peerGear)).length,
        zheng: filtered.filter(item => isRecommendation(item, item.rainGear)).length,
        points: filtered.reduce((sum, item) => sum + item.credits, 0),
      };
    });
  }

  function rateBar(name, count, total, color = '') {
    const fill = total ? 100 * count / total : 0;
    return '<div class="ops-bar ' + color + '"><div><span>' + name + '</span><b>' + percent(count, total) +
      ' <small>(' + count + '/' + total + ')</small></b></div><div class="ops-track"><i style="--fill:' +
      fill + '%"></i></div></div>';
  }

  function analytics(saved, round) {
    const stats = statistics(saved);
    const sum = field => stats.reduce((total, item) => total + item[field], 0);
    const metrics = [
      metric('完成輪次', saved.length, '輪', '已匯入營運端的體驗'),
      metric('遊戲內購買', sum('purchases'), '次', '扣除虛擬點數的選擇'),
      metric('儲值意願', sum('topUps'), '次', '點選「前往儲值」'),
      metric('實際點數支出', sum('points'), '點', '兩航線的虛擬點數'),
    ].join('');
    const adoption = stats.map(item => rateBar(routes[item.key].channel + '・魁魁', item.kui, item.count)).join('') +
      rateBar('三人頻道・小正', stats[1].zheng, stats[1].count, 'ops-bar-alt');
    const conversion = stats.map(item =>
      rateBar(routes[item.key].channel + '・購買', item.purchases, item.count) +
      rateBar(routes[item.key].channel + '・儲值意願', item.topUps, item.count, 'ops-bar-alt')).join('');
    const breakdown = table(['航線', '紀錄數', '採用魁魁推薦', '採用小正推薦', '購買', '儲值意願', '支出點數'],
      stats.map(item => [routes[item.key].channel, item.count,
        percent(item.kui, item.count), item.key === 'closed' ? percent(item.zheng, item.count) : '—',
        item.purchases, item.topUps, item.points]));
    const latest = round ? table(['航線', '原計畫', '魁魁推薦', '小正推薦', '最後選擇', '決策', '點數（前 → 後）'],
      round.results.map(item => [routes[item.key].channel, gearName(item.plan), gearName(item.peerGear),
        gearName(item.rainGear), selectedGear(item), item.decision, item.budgetBefore + ' → ' + item.budgetAfter])) :
      '<p class="ops-empty">完成一輪遊戲後，按「匯出本輪結果」即可在此查看紀錄。</p>';
    return '<div class="ops-metrics">' + metrics + '</div><div class="ops-columns">' +
      '<section class="ops-card"><h2>推薦採用率</h2><p class="ops-help">選中推薦裝備的次數 ÷ 該頻道的紀錄數，包含購買及儲值意願。</p>' +
      adoption + '</section><section class="ops-card"><h2>購買與儲值意願</h2><p class="ops-help">依頻道比較各類行動占比。</p>' +
      conversion + '</section></div><section class="ops-card"><h2>航線成效</h2>' + breakdown +
      '<p class="ops-help ops-after">私人頻道固定在前，三人頻道接續使用剩餘預算。比較時請一併查看順序與餘額。</p></section>' +
      '<section class="ops-card"><div class="ops-section-head"><h2>單輪選擇明細</h2>' + picker(saved, round) +
      '</div>' + latest + (round ? '<div class="ops-actions">' +
        '<button type="button" data-export="round">下載本輪 CSV</button>' +
        '<button type="button" data-export="all">下載全部 CSV</button></div>' : '') + '</section>';
  }

  function graph(closed) {
    const nodes = [['player', '你'], ['kui', '魁'], ...(closed ? [['zheng', '正']] : [])];
    return '<div class="ops-graph ' + (closed ? 'is-triangle' : 'is-pair') + '">' +
      '<i class="ops-edge edge-first" aria-hidden="true"></i>' +
      (closed ? '<i class="ops-edge edge-second" aria-hidden="true"></i><i class="ops-edge edge-third" aria-hidden="true"></i>' : '') +
      nodes.map(([key, initial]) => '<button type="button" class="ops-node node-' + key +
        '" data-member="' + key + '" aria-pressed="' + (selectedMember === key) + '"><b>' + initial +
        '</b><span>' + aliases[key] + '</span></button>').join('') + '</div>';
  }

  function memberDetail(closed, item) {
    const detail = {
      player: ['玩家', closed ? '與魁魁、小正相連。' : '與魁魁相連。', item ? '原計畫 · ' + gearName(item.plan) : ''],
      kui: ['魁魁', closed ? '與玩家共有 1 位好友 · 小正' : '與玩家共有 0 位好友',
        item ? '購買分享 · ' + gearName(item.peerGear) : ''],
      zheng: ['小正', '與玩家共有 1 位好友 · 魁魁', item ? '回覆推薦 · ' + gearName(item.rainGear) : ''],
    }[selectedMember];
    return '<p class="ops-relationship">' + (closed ? '三角關係好友' : '純好友') + '</p><h3>' + detail[0] +
      '</h3><p>' + detail[1] + '</p>' + (detail[2] ? '<p>' + detail[2] + '</p>' : '');
  }

  function ranking(item, weights) {
    const total = Object.values(weights).reduce((sum, value) => sum + value, 0);
    return gear.map(key => {
      const sources = [];
      if (key === item.peerGear) sources.push('魁魁');
      if (key === item.rainGear) sources.push('小正');
      const affordable = kits[key].price <= item.budgetBefore;
      const raw = Number(sources.length > 0) * weights.friend +
        Number(affordable) * weights.budget + Number(item.plan === key) * weights.plan;
      return { key, sources, affordable, score: total ? Math.round(100 * raw / total) : 0 };
    }).sort((a, b) => b.score - a.score || kits[a.key].price - kits[b.key].price);
  }

  function recommendations(item, weights) {
    return table(['裝備', '好友來源', '標價', '預算判斷', '推薦分數'],
      ranking(item, weights).map(data => [gearName(data.key), data.sources.join('、') || '—',
        kits[data.key].price + ' 點', data.affordable ? '可直接購買' : '需儲值', data.score + ' / 100']));
  }

  function friendRecommendations(closed) {
    const currentFriends = closed ? ['kui', 'zheng'] : ['kui'];
    const explore = friendRule() === 'explore';
    const scores = contacts.map(contact => {
      const common = contact.adjacent.filter(key => currentFriends.includes(key));
      const priority = explore ? Number(common.length === 0) : common.length / currentFriends.length;
      const score = Math.round(60 * priority + .4 * contact.similarity);
      return { ...contact, common, score };
    }).sort((a, b) => b.score - a.score || b.similarity - a.similarity);
    return '<section class="ops-card"><h2>潛在好友推薦</h2><p class="ops-help">示範角色 · ' +
      (explore ? '探索新連結' : '共同好友優先') + '。共同好友依上方頻道的關係圖計算。</p>' +
      table(['候選好友', '工作', '共同好友', '加為好友後的關係', '推薦分數'],
        scores.map(contact => [contact.name, contact.role, contact.common.map(key => aliases[key]).join('、') || '0 位',
          contact.common.length ? '三角關係好友' : '純好友', contact.score + ' / 100'])) + '</section>';
  }

  function network(saved, round) {
    const closed = selectedChannel === 'closed';
    const item = round?.results.find(row => row.key === selectedChannel);
    return '<div class="ops-columns ops-network"><section class="ops-card"><div class="ops-section-head"><h2>好友關係圖</h2>' +
      '<label class="ops-field">頻道 <select id="ops-channel"><option value="open"' + (closed ? '' : ' selected') +
      '>私人頻道</option><option value="closed"' + (closed ? ' selected' : '') +
      '>三人頻道</option></select></label></div>' + graph(closed) +
      '<p class="ops-help ops-after">點選節點查看共同好友與當輪推薦。</p></section>' +
      '<section class="ops-card ops-member"><h2>成員資訊</h2>' + memberDetail(closed, item) +
      '<p class="ops-help ops-after">共同好友為 0 位屬純好友，至少 1 位屬三角關係好友。</p></section></div>' +
      '<section class="ops-card"><div class="ops-section-head"><h2>裝備推薦排序</h2>' + picker(saved, round) + '</div>' +
      (item ? '<p class="ops-help">依套用的營運策略排序。選擇前餘額 ' + item.budgetBefore + ' 點。相同分數以標價低者優先。</p>' +
        recommendations(item, strategy()) : '<p class="ops-empty">匯入一輪遊戲結果後，即可依當輪推薦與餘額計算排序。</p>') +
      '</section>' + friendRecommendations(closed);
  }

  function config(round) {
    const weights = strategy();
    const source = round?.results[1];
    const explore = friendRule() === 'explore';
    return '<div class="ops-columns ops-strategy"><section class="ops-card"><h2>推薦權重</h2>' +
      '<p class="ops-help">調整條件權重後套用至社交網絡頁。分數採加權換算，範圍為 0 至 100。</p>' +
      '<form id="ops-config"><div class="ops-actions ops-presets">' +
      presets.map((preset, index) => '<button type="button" data-preset="' + index + '">' + preset.name + '</button>').join('') +
      '</div>' + factors.map(({key, name, detail}) =>
        '<label class="ops-weight"><span>' + name + ' <small>' + detail + '</small></span><output for="weight-' +
        key + '" data-weight="' + key + '">' + weights[key] + '</output><input type="range" min="0" max="100" step="5" id="weight-' +
        key + '" name="' + key + '" value="' + weights[key] + '"></label>').join('') +
      '<label class="ops-field ops-friend-rule">好友推薦策略 <select name="friendRule">' +
      '<option value="mutual"' + (explore ? '' : ' selected') + '>共同好友優先</option>' +
      '<option value="explore"' + (explore ? ' selected' : '') + '>探索新連結</option></select></label>' +
      '<p class="ops-help">好友分數由共同好友或新連結占 60%、採礦風格相似度占 40% 組成。</p>' +
      '<div class="ops-actions"><button class="ops-primary" type="submit">套用策略</button></div>' +
      '<p class="ops-feedback" id="ops-feedback" role="status">' + esc(configFeedback) + '</p></form></section>' +
      '<section class="ops-card"><h2>即時排序預覽</h2><p class="ops-help">' +
      (source ? '觀測輪次 ' + roundLabel(round) + ' 的三人頻道，選擇前餘額 ' + source.budgetBefore + ' 點。' :
        '預覽情境使用範例推薦，餘額 50 點。') + '</p>' +
      '<div id="ops-recommendation-preview">' + recommendations(source ?? strategySample, weights) + '</div>' +
      '<p class="ops-help ops-after">好友訊息、可負擔性與原計畫各自符合時即加上對應權重。</p></section></div>';
  }

  function csvValue(value) {
    return '"' + String(value ?? '').replace(/"/g, '""') + '"';
  }

  function exportCsv(saved, name) {
    const header = ['局次','完成時間','出場順序','好友類型','頻道','魁魁購買的裝備','魁魁花費','原計畫裝備','原計畫點數',
      '最後選擇','實際點數','點數差','是否選魁魁的裝備','玩家開礦數','當趟得分','選擇前餘額','選擇後餘額','小正推薦的裝備','選擇變化','決策方式'];
    const rows = saved.flatMap(({ id, completedAt, results }) => results.map((item, index) => [
      id, new Date(completedAt).toISOString(), index + 1, routes[item.key].name, routes[item.key].channel,
      gearName(item.peerGear), kits[item.peerGear].price, gearName(item.plan), kits[item.plan].price,
      item.decision === '本次不購買' ? '' : gearName(item.upgrade), item.credits, item.credits - kits[item.plan].price,
      isRecommendation(item, item.peerGear) ? '有' : '無', item.opened, item.points, item.budgetBefore, item.budgetAfter,
      item.rainGear ? gearName(item.rainGear) : '', selectionChange(item), item.decision,
    ]));
    const data = [header, ...rows].map(row => row.map(csvValue).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', data], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.download = name;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function bindConfig(round) {
    const form = root.querySelector('#ops-config');
    if (!form) return;
    const weightsFromForm = () => Object.fromEntries(factors.map(({ key }) => [key, Number(form.elements[key].value)]));
    const refresh = () => {
      const weights = weightsFromForm();
      factors.forEach(({ key }) => { form.querySelector('[data-weight="' + key + '"]').value = weights[key]; });
      const item = round?.results[1] ?? strategySample;
      root.querySelector('#ops-recommendation-preview').innerHTML = recommendations(item, weights);
      root.querySelector('#ops-feedback').textContent = '';
    };
    form.addEventListener('input', refresh);
    form.querySelectorAll('[data-preset]').forEach(button => button.addEventListener('click', () => {
      const preset = presets[Number(button.dataset.preset)];
      factors.forEach(({ key }) => { form.elements[key].value = preset.values[key]; });
      refresh();
    }));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const weights = weightsFromForm();
      if (Object.values(weights).every(value => value === 0)) {
        root.querySelector('#ops-feedback').textContent = '請至少設定一項大於 0 的權重。';
        return;
      }
      write(storage.strategy, weights);
      write(storage.friendRule, form.elements.friendRule.value);
      configFeedback = temporary ? '策略已套用至目前分頁。' : '策略已套用。可前往社交網絡頁查看結果。';
      root.querySelector('#ops-feedback').textContent = configFeedback;
      root.querySelector('.ops-storage').textContent = storageLabel();
    });
  }

  function storageLabel() {
    return temporary ? '目前分頁暫存' : '本機瀏覽器資料';
  }

  function render(container, view, focusId) {
    root = container;
    const saved = rounds();
    const round = selected(saved);
    const content = view === 'analytics' ? analytics(saved, round) :
      view === 'network' ? network(saved, round) : config(round);
    root.innerHTML = '<div class="ops-shell"><aside class="ops-sidebar"><div class="ops-brand"><i class="mark" aria-hidden="true"></i>' +
      '<div><strong>星砂突襲</strong><span>營運端</span></div></div><nav aria-label="營運端導覽">' +
      Object.entries(pages).map(([key, title]) => '<a href="#ops/' + key + '"' +
        (view === key ? ' aria-current="page"' : '') + '>' + title + '</a>').join('') +
      '</nav><a class="ops-return" href="#play">返回玩家端</a></aside><main class="ops-main">' +
      '<header class="ops-header"><div><p>星砂突襲營運端</p><h1 tabindex="-1">' + pages[view] +
      '</h1></div><span class="ops-storage">' + storageLabel() + '</span></header>' + content + '</main></div>';
    root.querySelector('#ops-round')?.addEventListener('change', event => {
      selectedRound = event.target.value;
      render(root, view, '#ops-round');
    });
    root.querySelector('#ops-channel')?.addEventListener('change', event => {
      selectedChannel = event.target.value;
      if (selectedChannel === 'open' && selectedMember === 'zheng') selectedMember = 'kui';
      render(root, view, '#ops-channel');
    });
    root.querySelectorAll('[data-member]').forEach(button => button.addEventListener('click', () => {
      selectedMember = button.dataset.member;
      render(root, view, '[data-member="' + selectedMember + '"]');
    }));
    root.querySelectorAll('[data-export]').forEach(button => button.addEventListener('click', () => {
      if (button.dataset.export === 'all') exportCsv(saved, '星砂突襲_營運成效.csv');
      else if (round) exportCsv([round], '星砂突襲_配對選擇.csv');
    }));
    bindConfig(round);
    if (focusId) root.querySelector(focusId)?.focus({ preventScroll: true });
  }

  window.addEventListener('storage', event => {
    const view = section();
    if (!root || !view || view === 'strategy') return;
    if (event.key === storage.rounds ||
        (view === 'network' && [storage.strategy, storage.friendRule].includes(event.key))) {
      render(root, view);
    }
  });

  return { record, render, section };
})();
