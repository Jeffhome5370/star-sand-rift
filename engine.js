'use strict';

globalThis.Rift = (() => {
  const W = 1000;
  const H = 580;
  const hub = { x: W / 2, y: H / 2, r: 55 };
  const SURVEY_TIME = 20;
  const RUSH = 23;
  const HARD_RUSH = 16;
  const CAPACITY = 15;
  const GEM_POINTS = 10;
  const SHELL = 3;
  const VEIN_RADIUS = 31;
  const LOOT_PER_VEIN = 7;
  const kits = {
    phase: { name: '相位推進器', price: 80 },
    ward: { name: '反擊護盾', price: 60, charges: 2, rechargeCargo: 6, counterLoot: 3, immunity: 2 },
    relay: { name: '星砂傳送器', price: 50 },
    base: { name: '基本飛船', price: 0 },
  };
  const routes = {
    open: { name: '純好友', channel: '私人頻道', closed: false },
    closed: { name: '三角關係好友', channel: '三人頻道', closed: true },
  };
  const sat = (v, min, max) => Math.min(max, Math.max(min, v));
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function rng(seed) {
    let value = seed >>> 0 || 1;
    return () => {
      value ^= value << 13;
      value ^= value >>> 17;
      value ^= value << 5;
      return (value >>> 0) / 4294967296;
    };
  }

  function makeVeins() {
    return [
      { name: '西礦脈', x: 352, y: 366, armor: SHELL },
      { name: '東礦脈', x: 822, y: 192, armor: SHELL },
    ];
  }

  function create(key, seed, hard = false) {
    const route = routes[key];
    const rand = rng(seed);
    const gems = [];
    for (let i = 0; i < 66; i++) {
      const time = i < 25 ? 0 : 1.2 + (i - 25) * .85;
      const angle = rand() * Math.PI * 2;
      const radius = 88 + rand() * 285;
      gems.push({
        x: sat(hub.x + Math.cos(angle) * radius * 1.32, 45, W - 45),
        y: sat(hub.y + Math.sin(angle) * radius, 42, H - 42),
        time, alive: true, core: i % 5 === 0,
      });
    }
    for (const [x, y, core] of [[580,354,false],[618,381,false],[649,402,true],[537,105,false],[353,365,false],[402,193,false]]) {
      gems.push({ x, y, time:0, core, alive:true });
    }
    return {
      route, key, seed, hard, stage: hard ? 'pit' : 'survey', time: 0, left: hard ? 0 : SURVEY_TIME,
      duration: hard ? 0 : SURVEY_TIME,
      ship: { x: hub.x, y: hub.y + 68, dx: .91, dy: .41, dash: 0, dashId: 0, cooldown: 0, immune: 0 },
      gems, veins: makeVeins(), enemies: [], events: [],
      capacity: CAPACITY, cargo: 0, delivered: 0, points: 0,
      chain: 0, lastPickup: -10, bestChain: 0, bankGlow: 0,
      opened: 0, purchase: null, ward: 0, losses: 0,
    };
  }

  function hazardPattern(time, retreat, hard) {
    const t = hard ? time * 1.24 : time;
    const enemies = [
      { x: 487 + 329 * Math.cos(t * .69 + 2.5), y: 287 + 176 * Math.sin(t * 1.13 + 1.95), r: 21 },
      { x: 506 + 346 * Math.cos(t * .81 + 0.3), y: 287 + 223 * Math.sin(t * .73 + 0.9), r: 18 },
    ];
    if (hard || t >= 9) enemies.push({ x: 521 + 257 * Math.sin(t * 1.02), y: 290 + 152 * Math.cos(t * .89), r: 20 });
    if (hard) {
      enemies.push(
        { x: 500 + 195 * Math.cos(t * 1.36 + .6), y: 290 + 112 * Math.sin(t * 1.4 + .95), r: 19 },
        { x: 500 + 324 * Math.cos(t * .93 + 1.4), y: 300 + 207 * Math.sin(t * 1.24 + 2), r: 21 },
      );
    }
    if (retreat) enemies.push({ x: 519 + 374 * Math.sin(t * 1.38 + 3), y: 292 + 220 * Math.cos(t * 1.17), r: 19 });
    return enemies;
  }

  function strikeVein(s, vein, power) {
    if (!vein.armor) return;
    const previous = vein.armor;
    vein.armor = Math.max(0, previous - power);
    const broken = vein.armor === 0;
    s.events.push({
      type: 'vein', x: vein.x, y: vein.y, armor: vein.armor, broken,
    });
    if (!broken) return;
    s.opened++;
    for (let i = 0; i < LOOT_PER_VEIN; i++) {
      const a = i * Math.PI * 2 / LOOT_PER_VEIN;
      s.gems.push({
        x: vein.x + 40 * Math.cos(a), y: vein.y + 40 * Math.sin(a),
        time: s.time, alive: true, core: false,
      });
    }
  }

  function bank(s) {
    if (!s.cargo || gap(s.ship, hub) >= hub.r) return;
    const amount = s.cargo;
    s.cargo = 0;
    s.delivered += amount;
    const gain = amount * GEM_POINTS + Math.max(0, amount - 3) * 4;
    s.points += gain;
    s.bankGlow = 1;
    s.events.push({ type:'bank', x: hub.x, y: hub.y, amount, gain });
    if (s.purchase === 'ward' && amount >= kits.ward.rechargeCargo && s.ward < kits.ward.charges) {
      s.ward++;
      s.events.push({ type:'recharge', x:hub.x, y:hub.y });
    }
  }

  function tick(s, dt, input) {
    if (s.stage !== 'survey' && s.stage !== 'rush') return;
    const ship = s.ship;
    const delta = Math.min(Math.max(dt, 0), s.left);
    s.left -= delta;
    s.time += delta;
    s.bankGlow = Math.max(0, s.bankGlow - delta * 2);
    ship.cooldown = Math.max(0, ship.cooldown - delta);
    ship.immune = Math.max(0, ship.immune - delta);
    const length = Math.hypot(input.x, input.y);
    const phaseKit = s.purchase === 'phase';
    const instantDelivery = s.purchase === 'relay';
    if (length > .001 && ship.dash <= 0) {
      ship.dx = input.x / length;
      ship.dy = input.y / length;
    }
    if (input.dash && ship.cooldown <= 0) {
      ship.dash = phaseKit ? .36 : .23;
      ship.dashId++;
      ship.cooldown = phaseKit ? .87 : 1.25;
      ship.immune = Math.max(ship.immune, ship.dash);
      s.events.push({ type: 'dash', x: ship.x, y: ship.y, phase:phaseKit });
    }
    const dashing = ship.dash > 0;
    const speed = dashing ? (phaseKit ? 615 : 495) : length > .001 ? 255 : 0;
    ship.x = sat(ship.x + ship.dx * speed * delta, 20, W - 20);
    ship.y = sat(ship.y + ship.dy * speed * delta, 20, H - 20);
    ship.dash = Math.max(0, ship.dash - delta);
    if (dashing) {
      for (const vein of s.veins) {
        const reach = VEIN_RADIUS + (phaseKit ? 24 : 3);
        if (!vein.armor || vein.lastDash === ship.dashId || gap(ship, vein) > reach) continue;
        vein.lastDash = ship.dashId;
        strikeVein(s, vein, phaseKit ? SHELL : 1);
      }
    }

    for (const gem of s.gems) {
      if (!gem.alive || gem.time > s.time || s.cargo >= s.capacity) continue;
      if (gem.core && !dashing) continue;
      const reach = dashing && phaseKit ? 72 : gem.core ? 28 : 24;
      if (gap(ship, gem) > reach) continue;
      gem.alive = false;
      const amount = Math.min(gem.core ? 3 : 1, s.capacity - s.cargo);
      if (instantDelivery) {
        s.delivered += amount;
        s.points += amount * GEM_POINTS;
      } else {
        s.cargo += amount;
      }
      s.chain = s.time - s.lastPickup < 1.25 ? s.chain + 1 : 1;
      s.lastPickup = s.time;
      s.bestChain = Math.max(s.chain, s.bestChain);
      s.events.push({ type: 'gem', x:gem.x, y:gem.y, core:gem.core, amount });
    }
    if (s.time - s.lastPickup > 1.25) s.chain = 0;

    s.enemies = hazardPattern(s.time, s.stage === 'rush' && s.left <= 8, s.hard);
    if (ship.immune === 0 && gap(ship, hub) > hub.r + 4) {
      for (const enemy of s.enemies) {
        if (gap(ship, enemy) > enemy.r + 9) continue;
        if (s.ward > 0) {
          s.ward--;
          ship.immune = kits.ward.immunity;
          const loot = Math.min(kits.ward.counterLoot, s.capacity - s.cargo);
          s.cargo += loot;
          s.events.push({ type:'shield', x:ship.x, y:ship.y, loot });
        } else {
          ship.immune = 1.15;
          const lost = Math.min(s.cargo, s.hard ? 5 : 3);
          s.cargo -= lost;
          s.losses += lost;
          ship.cooldown = Math.max(ship.cooldown, .36);
          s.events.push({ type:'hit', x:ship.x, y:ship.y, lost });
        }
        break;
      }
    }
    bank(s);
    if (s.left <= .00001) {
      s.left = 0;
      if (s.stage === 'survey') {
        s.stage = 'pit';
        ship.dash = 0;
      } else {
        s.stage = 'over';
      }
      s.events.push({ type:'bell' });
    }
  }

  function select(s, key) {
    if (s.stage !== 'pit' || !Object.hasOwn(kits, key)) return false;
    const duration = s.hard ? HARD_RUSH : RUSH;
    Object.assign(s, create(s.key, s.seed, s.hard), {
      purchase: key, stage: 'rush', duration, left: duration,
      ward: key === 'ward' ? kits.ward.charges : 0,
    });
    return true;
  }

  function metrics(s) {
    return {
      key: s.key, credits: kits[s.purchase].price, upgrade: s.purchase,
      opened: s.opened,
      delivered:s.delivered, points:s.points, combo:s.bestChain, dropped:s.losses,
    };
  }
  return { W,H,HARD_RUSH,GEM_POINTS,SHELL,VEIN_RADIUS,LOOT_PER_VEIN,hub,kits,routes,create,tick,select,metrics,rng,gap };
})();
