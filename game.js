'use strict';

const R = globalThis.Rift;
const shield = R.kits.ward;
const relay = R.kits.relay;
const STARTING_POINTS = 100;
const HIGH_SCORE_KEY = 'rift-first-flight-best';
const app = document.getElementById('app');
const gameHeader = document.getElementById('game-header');
const operations = document.getElementById('operations');
const home = document.getElementById('home');
const sound = document.getElementById('sound');
const pause = document.getElementById('pause');
const keys = new Set();
let shipTarget;
let tapDash = false;
let capture;
let audio;
let muted = true;
let frame;
let paused = false;
let mode = 'lobby';
let mission;
let run;
let canvas;
let context;
let effectList = [];
let tails = [];
let clock = 0;
let toastUntil = 0;
let lastUpdate = 0;
let lastPaint = 0;
let high = readHigh();
const gearCards = [
  { key:'phase', symbol:'✧', detail:'引擎全開，一口氣貫穿三層硬殼！衝過礦脈的瞬間，連附近的星砂都能掃進貨艙。' },
  { key:'ward', symbol:'◈', detail:'開場有 ' + shield.charges + ' 格護盾。撞上巡邏機，星砂一顆都不掉，還能反搶最多 ' +
    shield.counterLoot + ' 顆、無敵 ' + shield.immunity + ' 秒。' },
  { key:'relay', symbol:'◇', detail:'撿到星砂立刻傳回基地，每顆即時加 ' + R.GEM_POINTS +
    ' 分。整趟不用折返，也不會滿艙。' },
];

function readHigh() {
  try { return Number(localStorage.getItem(HIGH_SCORE_KEY)) || 0; }
  catch { return 0; }
}

function show(html) {
  app.innerHTML = html;
  window.scrollTo({ top: 0, behavior:'instant' });
  const h = app.querySelector('h1');
  if (h) { h.tabIndex = -1; h.focus({ preventScroll:true }); }
}

function button(text, action, styled = 'go', disabled = false) {
  return '<button type="button" class="' + styled + '" data-action="' + action + '"' +
    (disabled ? ' disabled' : '') + '>' + text + '</button>';
}

function lobby() {
  leaveArena();
  mode = 'lobby';
  mission = undefined;
  run = undefined;
  show('<div class="cover"><div class="scene"><img src="mine.webp" alt="礦洞裡閃著紫色與金色光芒的星砂"></div>' +
    '<section class="intro"><p class="kicker">即時採礦競速</p><h1>星砂突襲</h1>' +
    '<p class="lead">衝開礦脈、躲過巡邏機，再把星砂送回基地。兩趟任務共用 ' + STARTING_POINTS +
    ' 點。每趟可選一件裝備，點數用完就沒有了。</p>' +
    '<ul class="control-list"><li><kbd>方向鍵</kbd>移動（也可用 W A S D）</li><li><kbd>空白鍵</kbd>衝刺、撞開紫晶</li><li><kbd>觸控</kbd>點選或拖曳移動，按鈕衝刺</li></ul>' +
    button('進入裂隙','start') + '</section></div>' +
    '<div class="below"><span>救回的星砂越多，得分越高。</span>' + (high ? '<span>本機最高分 ' + high + '</span>' : '') + '</div>');
}

function graph() {
  return '<div class="graph" aria-hidden="true"><span class="edge"></span><span class="edge right"></span>' +
    '<span class="edge cross"></span>' +
    '<span class="node me">你</span><span class="node">魁</span><span class="node bob">正</span></div>' +
    '<p class="graph-info">你與魁魁的共同好友　<strong>小正</strong></p>';
}

function startCampaign() {
  initAudio();
  const startedAt = Date.now();
  const seed = startedAt >>> 0;
  const order = ['open','closed'];
  mission = { id: 'run-' + startedAt + '-' + Math.random().toString(36).slice(2, 9),
    seed, order, results: [], index: 0, plan: null, pointsLeft: STARTING_POINTS };
  begin();
}

function begin() {
  run = R.create(mission.order[mission.index], mission.seed, mission.index === 1);
  effectList = [];
  tails = [];
  clock = 0;
  lastUpdate = 0;
  toastUntil = 0;
  if (run.stage === 'pit') {
    showSignal();
    return;
  }
  showArena();
  toast('先試飛摸熟地形。穿過中央基地就能卸貨。',3.2);
}

function showArena() {
  mode = 'arena';
  paused = false;
  resetInput();
  const instantDelivery = run.purchase === 'relay';
  show('<h1 class="sr">星砂突襲礦場</h1><div class="game-layout">' +
    '<div class="game-hud"><div class="stat mission"><span>航線 ' + (mission.index + 1) + ' / ' + mission.order.length + '</span><b>' +
    (run.stage === 'survey' ? '試飛勘查' : run.hard ? '高危採礦' : '正式採礦') + '</b></div>' +
    '<div class="stat" id="timer-stat"><span id="stage-label">剩餘時間</span><b id="time"></b></div>' +
    '<div class="stat"><span>' + (instantDelivery ? '已直送' : '載貨量') + '</span><b id="cargo"></b></div>' +
    '<div class="stat"><span>得分</span><b id="total"></b></div></div>' +
    '<div><div class="board-shell"><canvas class="arena" width="' + R.W + '" height="' + R.H + '" aria-label="採礦區，方向鍵移動、空白鍵衝刺"></canvas>' +
    '<div id="timer-rail" class="timer-rail"><div></div></div><div id="toast" class="pop-banner" aria-live="polite" hidden></div>' +
    '<div id="pause-cover" class="pause-overlay" hidden><h2>已暫停</h2>' + button('繼續採礦','resume') + '</div></div>' +
    '<div class="game-bottom"><span class="desktop"><kbd>方向鍵</kbd> 或 <kbd>W A S D</kbd> 移動　<kbd>空白鍵</kbd> 衝刺</span>' +
    '<span class="dash-chip" id="dash-label"></span><button class="go touch" data-action="dash" type="button" aria-label="發動衝刺">衝刺</button></div></div>' +
    '<aside class="sidebar">' +
    '<section class="panel"><h2>礦場圖例</h2><ul class="legend"><li><i class="bullet"></i>星砂，經過就能撿取</li>' +
    '<li><i class="bullet core"></i>硬殼礦脈，衝刺破殼</li><li><i class="bullet red"></i>' +
    (instantDelivery ? '巡邏機，碰撞可能延遲衝刺' : '巡邏機，碰到會掉貨') + '</li>' +
    '<li><i class="bullet green"></i>' + (instantDelivery ? '交貨基地，接收你傳送的星砂' : '交貨基地，通過即卸貨') + '</li></ul></section>' +
    '<section class="panel briefing"><h2>你的裝備</h2><p>' +
    (run.stage === 'survey' ? '勘查機。勘查成績獨立計算。' : R.kits[run.purchase].name) + '</p>' +
    (run.purchase === 'ward' ? '<p class="trail" id="ward-status"></p>' : '') +
    '<p class="trail">' + (instantDelivery ? '撿到就得分，倒數結束前都能繼續採。' :
      run.stage === 'survey' ? '朝礦脈衝刺可以撞掉硬殼。' :
      run.hard ? '撞上巡邏機最多會掉 5 顆星砂，記得提早回基地卸貨。' : '採滿一趟再回基地，交貨得分更高。') +
    '</p></section></aside></div>');
  canvas = app.querySelector('canvas');
  context = canvas.getContext('2d');
  canvas.addEventListener('pointerdown', pointDown);
  canvas.addEventListener('pointermove', pointMove);
  canvas.addEventListener('lostpointercapture', pointUp);
  canvas.addEventListener('pointercancel', pointCancel);
  canvas.addEventListener('pointerup', pointUp);
  pause.hidden = false;
  pause.textContent = '暫停';
  updateHud();
  paint();
  lastPaint = performance.now();
  frame = requestAnimationFrame(loop);
}

function resetInput() {
  keys.clear();
  shipTarget = null;
  tapDash = false;
  capture = undefined;
}

function leaveArena() {
  cancelAnimationFrame(frame);
  resetInput();
  pause.hidden = true;
  paused = false;
}

function atPointer(event) {
  const rect = canvas.getBoundingClientRect();
  shipTarget = { x:(event.clientX - rect.left) * R.W / rect.width, y:(event.clientY - rect.top) * R.H / rect.height };
}

function pointDown(event) {
  if (paused || capture !== undefined) return;
  capture = event.pointerId;
  canvas.setPointerCapture(capture);
  atPointer(event);
}

function pointMove(event) { if (event.pointerId === capture) atPointer(event); }
function pointUp(event) {
  if (event.pointerId === capture) capture = undefined;
}

function pointCancel(event) {
  if (event.pointerId === capture) {
    shipTarget = null;
    capture = undefined;
  }
}

function steer() {
  const has = (...k) => k.some(key => keys.has(key));
  let x = Number(has('d','arrowright')) - Number(has('a','arrowleft'));
  let y = Number(has('s','arrowdown')) - Number(has('w','arrowup'));
  if (shipTarget && x === 0 && y === 0) {
    if (R.gap(shipTarget, run.ship) <= 9) shipTarget = null;
    else {
      x = shipTarget.x - run.ship.x;
      y = shipTarget.y - run.ship.y;
    }
  }
  const dash = tapDash;
  tapDash = false;
  return { x, y, dash };
}

function togglePause() {
  if (mode !== 'arena') return;
  paused = !paused;
  resetInput();
  document.getElementById('pause-cover').hidden = !paused;
  pause.textContent = paused ? '繼續' : '暫停';
  if (paused) app.querySelector('[data-action="resume"]').focus();
  else app.querySelector('h1').focus({ preventScroll:true });
}

function loop(now) {
  const delta = Math.min(.3, Math.max(0,(now - lastPaint) / 1000));
  lastPaint = now;
  if (!paused) {
    clock += delta;
    const steps = Math.max(1, Math.ceil(delta * 65));
    for (let i = 0; i < steps; i++) R.tick(run, delta / steps, steer());
    updateEffects(delta);
    if (clock - lastUpdate > .06) {
      updateHud();
      lastUpdate = clock;
    }
    paint();
    if (run.stage === 'pit') {
      openPlan();
      return;
    }
    if (run.stage === 'over') { roundEnd(); return; }
  }
  frame = requestAnimationFrame(loop);
}

function toast(message, seconds = 1.8) {
  const item = document.getElementById('toast');
  item.textContent = message;
  item.hidden = false;
  toastUntil = clock + seconds;
}

function updateHud() {
  const danger = run.stage === 'rush' && run.left <= 8;
  document.getElementById('stage-label').textContent = run.stage === 'survey' ? '勘查倒數' : danger ? '撤離倒數' : '採礦倒數';
  document.getElementById('time').textContent = Math.ceil(run.left) + ' 秒';
  document.getElementById('timer-stat').classList.toggle('danger',danger);
  const rail = document.getElementById('timer-rail');
  rail.classList.toggle('danger',danger);
  rail.firstElementChild.style.transform = 'scaleX(' + (run.left / run.duration) + ')';
  document.getElementById('cargo').textContent = run.purchase === 'relay'
    ? run.delivered + ' 顆' : run.cargo + ' / ' + run.capacity;
  if (run.purchase === 'ward') {
    document.getElementById('ward-status').textContent = '護盾 ' + run.ward + ' / ' + shield.charges + ' 格';
  }
  document.getElementById('total').textContent = run.points;
  const dash = run.ship.cooldown;
  document.getElementById('dash-label').textContent =
    dash > .02 ? '衝刺冷卻 ' + dash.toFixed(1) + ' 秒' : '衝刺就緒';
  if (clock >= toastUntil) document.getElementById('toast').hidden = true;
}

function initAudio() {
  if (muted) return;
  try {
    const SoundContext = window.AudioContext || window.webkitAudioContext;
    if (SoundContext && !audio) audio = new SoundContext();
    if (audio?.state === 'suspended') audio.resume().catch(() => {});
  } catch {}
}

function playTone(frequency, duration, volume, end = frequency) {
  if (muted || !audio || audio.state !== 'running') return;
  const n = audio.currentTime;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = 'triangle';
  oscillator.frequency.setValueAtTime(frequency,n);
  oscillator.frequency.exponentialRampToValueAtTime(end,n+duration);
  gain.gain.setValueAtTime(volume,n);
  gain.gain.exponentialRampToValueAtTime(.001,n+duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(n);
  oscillator.stop(n+duration);
}

function effect(e, color, label = '', size = 1) {
  effectList.push({ ...e, color, label, size, age: 0, lifetime: label ? .81 : .6 });
}

function updateEffects(dt) {
  for (const e of run.events.splice(0)) {
    if (e.type === 'gem') {
      if (run.purchase === 'relay') {
        effect(e,'#96ffde','直送 +' + (e.amount * R.GEM_POINTS) + ' 分');
      } else {
        effect(e,e.core ? '#efb4ff' : '#ffce82','+' + e.amount);
      }
      playTone(e.core ? 466 : 380 + Math.min(8,run.chain) * 21,.1,.042,e.core ? 760 : 650);
    }
    if (e.type === 'bank') {
      effect(e,'#96ffde','+' + e.gain + ' 分',1.25);
      playTone(420,.22,.07,835);
      toast('成功卸貨　+' + e.gain + ' 分',1.15);
    }
    if (e.type === 'dash') {
      effect(e,e.phase ? '#91fce8' : '#d3b0fa','', e.phase ? 1.2 : .65);
      playTone(176,.15,.043,82);
    }
    if (e.type === 'hit') {
      effect(e,'#ff8b91',e.lost ? '掉貨 −' + e.lost : '擦撞');
      playTone(165,.21,.06,85);
    }
    if (e.type === 'shield') {
      effect(e,'#a6efff',e.loot ? '反擊 +' + e.loot + ' 顆' : '護盾反擊',1.35);
      toast('撞擊抵銷，無敵 ' + shield.immunity + ' 秒',1.15);
      playTone(340,.18,.054,580);
    }
    if (e.type === 'recharge') {
      effect({ ...e, y:e.y-24 },'#a6efff','護盾 +1 格');
      toast('成功卸貨，護盾回充 1 格',1.3);
    }
    if (e.type === 'vein') {
      const color = e.broken ? '#ffe3a3' : '#d8b6ff';
      effect(e,color,e.broken ? '破殼　+' + R.LOOT_PER_VEIN + ' 顆' : '硬殼剩 ' + e.armor,1.6);
      if (e.broken) toast(run.purchase === 'relay' ? '礦脈已開，撿到星砂就直接得分' : '礦脈已開，收完星砂去基地交貨',1.6);
      playTone(e.broken ? 260 : 130,.24,.07,e.broken ? 860 : 90);
    }
    if (e.type === 'bell') playTone(260,.26,.075,515);
  }
  if (run.ship.dash > 0) tails.push({x:run.ship.x,y:run.ship.y,life:.24});
  effectList = effectList.filter(e => (e.age += dt) < e.lifetime);
  tails = tails.filter(t => (t.life -= dt) > 0);
}

function circle(x,y,r,color,alpha=1,width=0) {
  context.save();
  context.globalAlpha = alpha;
  context.beginPath();
  context.arc(x,y,r,0,Math.PI*2);
  if (width) {
    context.lineWidth = width;
    context.strokeStyle = color;
    context.stroke();
  } else { context.fillStyle=color; context.fill(); }
  context.restore();
}

function diamond(x,y,r,color,edge,spin=0) {
  context.save();
  context.translate(x,y);
  context.rotate(spin);
  context.beginPath();
  context.moveTo(0,-r*1.28); context.lineTo(r,0); context.lineTo(0,r*1.28); context.lineTo(-r,0);
  context.closePath();
  context.fillStyle=color; context.fill();
  context.strokeStyle=edge; context.lineWidth=1.5; context.stroke();
  context.restore();
}

function drawShip(actor,color,label,isPlayer=false) {
  const strobe = run.ship.immune > 0 && run.ship.dash <= 0 && Math.sin(clock*40) > .1;
  if (isPlayer && strobe) context.globalAlpha=.6;
  circle(actor.x,actor.y,isPlayer ? 23 : 17,color,isPlayer ? .19 : .12,2);
  context.save();
  context.translate(actor.x,actor.y);
  context.rotate(Math.atan2(actor.dy,actor.dx));
  context.beginPath();
  context.moveTo(17,0); context.lineTo(-11,-10); context.lineTo(-6,0); context.lineTo(-11,10);
  context.closePath();
  context.fillStyle=color; context.fill();
  context.strokeStyle='#181226'; context.lineWidth=2; context.stroke();
  context.restore();
  context.globalAlpha=1;
  context.font='700 16px system-ui,sans-serif';
  context.textAlign='center'; context.fillStyle=color;
  context.fillText(label,actor.x,actor.y-25);
}

function drawVein(vein) {
  const {x,y,armor}=vein;
  const radius=R.VEIN_RADIUS;
  circle(x,y,radius + 9,armor ? '#bf7cff' : '#b59e64',armor ? .18 : .1,1.5);
  circle(x,y,radius + 4,armor ? '#694190' : '#604b37',armor ? .5 : .28);
  if (armor) {
    diamond(x,y,22,'#7f4bae','#e1b5fa');
    diamond(x,y,9.5,'#ecd1ff','#ffdc9e');
    for (let i=0; i<R.SHELL; i++) {
      const x0=x-18+i*13;
      context.fillStyle=i<armor ? '#f4d0ff' : '#5d436c';
      context.fillRect(x0,y+36,10,3);
    }
  } else {
    circle(x,y,radius-5,'#ffe4a4',.28,2);
    circle(x,y,8,'#ffc56a',.36);
  }
  context.font='700 15px system-ui,sans-serif';
  context.textAlign='center';context.fillStyle=armor ? '#fae5ff' : '#f8d793';
  context.fillText(vein.name,x,y+55);
}

function paint() {
  const c = context;
  c.clearRect(0,0,R.W,R.H);
  c.strokeStyle='#a174ce1f';
  c.lineWidth=1;
  c.beginPath();
  for(let x=25;x<R.W;x+=50) { c.moveTo(x,0); c.lineTo(x,R.H); }
  for(let y=15;y<R.H;y+=50) { c.moveTo(0,y); c.lineTo(R.W,y); }
  c.stroke();
  for (let i=0;i<50;i++) {
    const glow = .15 + (Math.sin(clock*.8+i) + 1)*.15;
    circle((i*243.8)%R.W,(i*197.6)%R.H,i%6===0?2:1,'#eeb8ff',glow);
  }

  const h=R.hub;
  circle(h.x,h.y,h.r + 14,'#32685f',.32);
  circle(h.x,h.y,h.r,run.bankGlow > 0 ? '#5cceaf' : '#73e2be',.9,2);
  circle(h.x,h.y,h.r-8,'#379278',.19);
  circle(h.x,h.y,21+Math.sin(clock*3)*3,'#92f7d4',.28,2);
  diamond(h.x,h.y,13,'#aaf4de','#ecfff7');
  c.font='800 15px system-ui,sans-serif'; c.textAlign='center'; c.fillStyle='#c1ffec'; c.fillText('基地',h.x,h.y+38);

  for (const vein of run.veins) drawVein(vein);

  for (const gem of run.gems) {
    if (!gem.alive || gem.time > run.time) continue;
    const blink=.3+(Math.sin(gem.x+clock*4)+1)*.12;
    circle(gem.x,gem.y,gem.core ? 18 : 11,gem.core ? '#c982ff' : '#ffc065',blink);
    diamond(gem.x,gem.y,gem.core ? 10 : 5.2, gem.core ? '#bd83f3' : '#ffca71', gem.core ? '#edd6ff' : '#fff0b9',
      gem.core ? Math.sin(clock*2+gem.x)*.25 : 0);
  }
  for (const e of run.enemies) {
    const pulse=.62+(Math.sin(clock*5 + e.x)+1)*.13;
    circle(e.x,e.y,e.r+12,'#fc587227',pulse);
    circle(e.x,e.y,e.r,'#d04361',.67);
    circle(e.x,e.y,e.r,'#ff8d9b',.78,2);
    diamond(e.x,e.y,8,'#ffacb2','#ffe2e0',clock);
  }
  for (const t of tails) circle(t.x,t.y,7+17*t.life/.24,'#dcb9ff',t.life*1.5);
  const charged=run.purchase==='phase';
  if (run.ward > 0) circle(run.ship.x,run.ship.y,24,'#a6efff',.6,2);
  drawShip(run.ship,charged ? '#abffdf' : '#ffda9e','你',true);

  for (const e of effectList) {
    const q=e.age/e.lifetime;
    circle(e.x,e.y,6+q*40*e.size,e.color,1-q,2.5);
    if (!e.label) continue;
    c.save(); c.globalAlpha=1-q*.85; c.fillStyle=e.color; c.font='800 20px system-ui,sans-serif';
    c.textAlign='center'; c.fillText(e.label,e.x,e.y-17-q*44); c.restore();
  }
  if (run.chain >= 3) {
    c.font='900 25px system-ui,sans-serif'; c.textAlign='left'; c.fillStyle='#f3bbff';
    c.fillText('連採 ×' + run.chain,23,39);
  }
}

function gearOptions(planning, availablePoints = mission.pointsLeft, finished = false) {
  return '<div class="shop-cards">' + gearCards.map(({key,symbol,detail}) => {
    const item=R.kits[key];
    const isPlan=!planning && key===mission.plan;
    const needsTopUp=!planning && item.price>availablePoints;
    const action=(planning ? 'plan-' : 'equip-') + key;
    const caption=planning ? '選擇' + item.name : isPlan ? '維持原選擇' : '換成' + item.name;
    return '<article class="item" aria-label="' + item.name + '"><span class="type" aria-hidden="true">' + symbol + '</span>' +
      '<div class="choice-title"><h2>' + item.name + '</h2>' + (isPlan ? '<span class="plan-tag">你的原計畫</span>' : '') + '</div>' +
      '<strong class="item-cost">' + item.price + ' 點</strong><p>' + detail + '</p>' +
      button(needsTopUp ? '前往儲值' : caption,action,needsTopUp ? 'outline top-up' : 'outline',finished) + '</article>';
  }).join('') + '</div>';
}

function openPlan() {
  leaveArena();
  mode='plan';
  show('<section class="shop-cover"><p class="kicker">航線 ' + (mission.index + 1) + ' / 2</p>' +
    '<h1 class="screen-title">先排一筆改裝預算</h1>' +
    '<p class="screen-lead">你手裡只有 ' + STARTING_POINTS +
    ' 點，共有 2 次購買機會，用完就沒有了，這次你想先帶哪一件裝備？</p>' +
    gearOptions(true) + '<p class="decision-note">這裡先選定裝備計畫，正式出發前確認才會扣點。每件裝備只供當趟使用。</p></section>');
}

function choosePlan(key) {
  if (mode !== 'plan' || !gearCards.some(card => card.key === key)) return;
  mission.plan=key;
  mission.peerGear=key === 'phase' ? 'ward' : 'phase';
  mission.rainGear=gearCards.find(card => card.key !== key && card.key !== mission.peerGear).key;
  showSignal();
}

function memberList(closed) {
  const members=[['你','你','me'],['魁','魁魁','']];
  if (closed) members.push(['正','小正','rain']);
  return '<ul class="channel-members" aria-label="頻道成員">' +
    members.map(([initial,name,kind]) => '<li class="' + kind + '"><span aria-hidden="true">' + initial +
      '</span>' + name + '</li>').join('') + '</ul>';
}

function friendshipContext() {
  return '<aside class="relay-relationship panel"><h2>你、魁魁與小正</h2>' + graph() + '</aside>';
}

function purchaseMessage(key) {
  const item=R.kits[key];
  const reaction=key==='ward'
    ? '巡邏機撞我一下，貨一顆都沒掉，護盾還幫我搶回三顆星砂。我趁無敵那兩秒從兩台巡邏機中間溜出去，它們根本攔不住！'
    : '三層硬殼平常要撞三次，這台一衝就整塊爆開，還能順手把附近的星砂掃進貨艙。';
  const closing=key==='ward'
    ? '而且單次交滿六顆就能充回一格。下趟我先搶一車，再回基地補盾，門口那台想撞就來！'
    : '下趟遇到大礦脈，我直接一口氣衝進去、撿完就撤。早知道有這台，我就不用在同一座礦前面來回撞半天了！';
  return '<div class="message purchase-message"><span class="radio-avatar" aria-hidden="true">魁</span>' +
    '<div class="purchase-copy"><b>魁魁</b><p>欸，我剛花了 ' + item.price + ' 點買了<strong>' + item.name +
    '</strong>。' + reaction + '</p><p>' + closing + '</p></div></div>';
}

function rainReply(peerGear, rainGear) {
  const counter = peerGear === 'ward'
    ? '你有盾才敢往巡邏機堆裡開。我乾脆留在礦區一直採，省得帶著一車砂穿過巡邏線。'
    : '一衝破殼是很帥啊，但上次咱們三個差點被堵在基地門口。採到的砂能送回去才算數！';
  const pitch = rainGear === 'ward'
    ? '我推<strong>' + shield.name + '</strong>。花 ' + shield.price +
      ' 點就能把撞擊擋下來，還有兩秒無敵可以穿過包圍。交貨滿六顆，盾又充回一格。要把整車砂送回去，這個才是最棒的！'
    : '我推<strong>' + relay.name + '</strong>。' + relay.price +
      ' 點就能讓星砂一到手立刻變分數。省下跑回基地的時間，最後一秒都能繼續撿。這個才是最棒的啦！';
  return '<div class="message rain-message"><span class="radio-avatar" aria-hidden="true">正</span>' +
    '<div class="purchase-copy"><b>小正</b><p>老位子我幫你們兩個留好了。魁魁，裝備這題我可要跟你唱反調。' +
    counter + '</p><p>' + pitch + '</p></div></div>';
}

function showSignal() {
  leaveArena();
  mode='signal';
  const { channel, closed }=run.route;
  const { peerGear, rainGear }=mission;
  show('<section class="shop-cover relay"><div class="relay-head"><div><p class="kicker">補給站通訊</p>' +
    '<h1 class="screen-title">' + channel + '</h1></div><span class="relay-tag">航線 ' + (mission.index+1) + ' / 2</span></div>' +
    '<div class="relay-grid' + (closed ? '' : ' is-private') + '"><div class="relay-main">' + memberList(closed) +
    '<p class="friend-context">' + (closed ? '你、魁魁和小正在補給站的群組碰頭。' :
      '補給站休息時間，固定搭檔魁魁迫不及待地分享他剛買到的裝備。') + '</p>' +
    '<div class="channel-chat">' + purchaseMessage(peerGear) + (closed ? rainReply(peerGear,rainGear) : '') + '</div>' +
    '<div class="end-actions">' + button('前往改裝','shop') + '</div></div>' +
    (closed ? friendshipContext() : '') + '</div></section>');
}

function openShop() {
  if (mode !== 'signal') return;
  mode='shop';
  renderShop();
}

function renderShop(result) {
  const finalChoice = run.route.closed;
  const remaining = result ? 0 : mission.order.length - mission.index;
  const availablePoints = result?.budgetBefore ?? mission.pointsLeft;
  const skipLabel = finalChoice ? '本次不購買' : '搭基本飛船出發（0 點）';
  const actions = result
    ? '<p class="choice-summary" role="status" tabindex="-1">' + result.note + '</p>' +
      button('匯出本輪結果','export','outline')
    : button(skipLabel,'equip-base','outline');
  show('<section class="shop-cover"><p class="kicker">航線 ' + (mission.index + 1) + ' / 2</p>' +
    '<h1 class="screen-title">' + (finalChoice ? '最後一次裝備選擇' : '確認裝備，出發採礦') + '</h1>' +
    '<p class="screen-lead">' + (finalChoice ? '高危航線只有 ' + R.HARD_RUSH +
      ' 秒，巡邏機更多也更快。聽完兩位隊友的意見，你想選哪一件裝備？' :
      '正式任務有兩座三層硬殼的礦脈。確認裝備後立即出發。') + '</p>' +
    '<p class="budget-bar"><span>手上餘額 <strong>' + mission.pointsLeft + ' 點</strong></span>' +
    '<span>剩餘購買機會 <strong>' + remaining + ' 次</strong></span></p>' +
    gearOptions(false,availablePoints,Boolean(result)) + '<div class="end-actions">' + actions + '</div></section>');
  if (result) app.querySelector('[role="status"]')?.focus();
}

function purchase(key) {
  if (mode !== 'shop' || !Object.hasOwn(R.kits,key)) return;
  if (run.route.closed) {
    finishChoice(key);
    return;
  }
  const price = R.kits[key].price;
  if (price > mission.pointsLeft || !R.select(run,key)) return;
  mission.pointsLeft -= price;
  showArena();
  toast(R.kits[key].name + '已上線',2.3);
}

function roundEnd() {
  leaveArena();
  mode='between';
  const metrics = R.metrics(run);
  const data={...metrics,plan:mission.plan,peerGear:mission.peerGear,rainGear:null,order:mission.index+1,
    decision:metrics.upgrade === 'base' ? '基本飛船' : '購買裝備',
    budgetBefore:mission.pointsLeft+metrics.credits,budgetAfter:mission.pointsLeft};
  mission.results.push(data);
  if (data.points > high) {
    high = data.points;
    try { localStorage.setItem(HIGH_SCORE_KEY,String(high)); } catch {}
  }
  show('<section class="shop-cover end"><p class="kicker">第一趟完成</p><h1 class="screen-title">星砂交付</h1>' +
    '<p class="screen-lead">帶回 ' + data.delivered + ' 顆星砂，獲得 ' + data.points +
    ' 分。下一趟還有 ' + data.budgetAfter + ' 點可用。</p>' +
    '<div class="shop-receipt"><span>最高連採　<strong>' + data.combo + '</strong></span><span>擦撞掉貨　<strong>' + data.dropped + '</strong></span>' +
    '<span>改裝　<strong>' + R.kits[data.upgrade].name + '</strong></span></div><div class="end-actions">' +
    button('進入下一趟','next') + '</div></section>');
}

function finishChoice(key) {
  const item = R.kits[key];
  const budgetBefore = mission.pointsLeft;
  const needsTopUp = item.price > budgetBefore;
  const credits = needsTopUp ? 0 : item.price;
  const decision = key === 'base' ? '本次不購買' : needsTopUp ? '前往儲值' : '購買裝備';
  const note = key === 'base' ? '已記錄本次不購買。體驗結束。' :
    needsTopUp ? '已記錄你想儲值購買' + item.name + '。體驗結束。' :
    '已記錄你選擇' + item.name + '。體驗結束。';
  mission.pointsLeft -= credits;
  const result = { key:run.key, plan:mission.plan, peerGear:mission.peerGear, rainGear:mission.rainGear,
    order:mission.index+1, upgrade:key, credits, budgetBefore, budgetAfter:mission.pointsLeft, decision, note };
  mission.results.push(result);
  mission.completedAt = Date.now();
  mode = 'finished';
  renderShop(result);
}

function showWorkspace() {
  const section = RiftOps.section();
  const opening = Boolean(section);
  const changed = app.hidden !== opening;
  if (opening && mode === 'arena' && !paused) togglePause();
  gameHeader.hidden = app.hidden = opening;
  operations.hidden = !opening;
  if (opening) RiftOps.render(operations, section);
  if (changed || opening) {
    window.scrollTo({ top:0, behavior:'instant' });
    (opening ? operations : app).querySelector('h1')?.focus({preventScroll:true});
  }
}

app.addEventListener('click', e => {
  const type=e.target.closest('button')?.dataset.action;
  if (type==='start') startCampaign();
  if (type==='resume') togglePause();
  if (type==='shop') openShop();
  if (type?.startsWith('plan-')) choosePlan(type.slice(5));
  if (type==='next' && mode==='between') { mission.index++; begin(); }
  if (type==='export' && mode==='finished') {
    RiftOps.record(mission);
    window.location.hash = 'ops/analytics';
  }
  if (type==='dash' && mode==='arena' && !paused) tapDash=true;
  if (type?.startsWith('equip-')) purchase(type.slice(6));
});

const movement=['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'];
window.addEventListener('keydown', e => {
  if (mode!=='arena') return;
  if ((e.key==='Escape' || e.key.toLowerCase()==='p') && !e.repeat) { e.preventDefault(); togglePause(); return; }
  if (paused || e.altKey || e.ctrlKey || e.metaKey) return;
  const key=e.key.toLowerCase();
  if (movement.includes(key)) { e.preventDefault(); shipTarget=null; keys.add(key); }
  if (key===' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if(!e.repeat)tapDash=true; }
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur',resetInput);
document.addEventListener('visibilitychange',() => {
  if (document.hidden && mode==='arena' && !paused) togglePause();
});
home.addEventListener('click',() => {
  if (['arena','plan','signal','shop','between'].includes(mode) && !window.confirm('確定結束這輪航線？')) return;
  lobby();
});
sound.addEventListener('click',() => {
  muted=!muted;
  sound.textContent=muted?'音效關閉':'音效開啟';
  sound.setAttribute('aria-pressed',String(!muted));
  initAudio();
  if (!muted) playTone(420,.17,.055,620);
});
pause.addEventListener('click',togglePause);
lobby();
window.addEventListener('hashchange',showWorkspace);
showWorkspace();
