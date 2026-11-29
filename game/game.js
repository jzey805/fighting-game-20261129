// Clash Court — a two-player fighting game.
// P1 Ember the fox (orange) vs P2 Frost the hare (ice blue).
// P1: A/D move, W jump, S block, F punch, G kick.
// P2: arrows move/jump, Down block, K punch, L kick.
// No network, no external files. ?shot=cover|fight|ko|title stages a
// deterministic scene for screenshots and sets window.__shotReady.
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 800, GROUND = 640, GRAV = 0.9, FPS = 60;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

let frame = 0, shake = 0, timerFrames = 60 * FPS;
let roundOver = false, winner = null, koBanner = 0;
let cpuOn = false, soundOn = true;
const particles = [];
const keys = Object.create(null);

// ---------- audio (synthesized, guarded: no gesture in shots) ----------
let actx = null;
function beep(freq, dur, type, vol) {
  if (!soundOn) return;
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.12, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + dur);
    o.connect(g); g.connect(actx.destination);
    o.start(); o.stop(actx.currentTime + dur);
  } catch (e) { /* audio unavailable: play silent */ }
}
const sfx = {
  punch: () => beep(160, 0.09, 'sine', 0.16),
  kick: () => beep(90, 0.14, 'square', 0.12),
  block: () => beep(420, 0.05, 'triangle', 0.08),
  ko: () => { beep(220, 0.18, 'sawtooth', 0.12); setTimeout(() => beep(330, 0.18, 'sawtooth', 0.12), 160); setTimeout(() => beep(440, 0.3, 'sawtooth', 0.12), 320); },
};

// ---------- fighters ----------
function makeFighter(cfg) {
  return {
    name: cfg.name, color: cfg.color, dark: cfg.dark, accent: cfg.accent,
    x: cfg.x, y: GROUND, vx: 0, vy: 0, facing: cfg.facing,
    hp: 100, onGround: true, blocking: false,
    state: 'idle', stateT: 0, swingId: 0, hasHit: false,
    ko: false, walkPhase: 0,
  };
}
const P1 = makeFighter({ name: 'EMBER', color: '#e8702a', dark: '#a34d16', accent: '#ffd94d', x: 420, facing: 1 });
const P2 = makeFighter({ name: 'FROST', color: '#4da6ff', dark: '#2a6cb0', accent: '#bfe6ff', x: 860, facing: -1 });

const MOVES = {
  punch: { startup: 4, active: 4, recover: 8, range: 78, dmg: 6, kb: 4, sfx: 'punch' },
  kick: { startup: 8, active: 5, recover: 14, range: 118, dmg: 11, kb: 9, sfx: 'kick' },
};

function startAttack(f, move) {
  if (f.ko || roundOver) return;
  if (f.state === 'punch' || f.state === 'kick' || f.state === 'hit') return;
  if (!f.onGround) return;
  f.state = move; f.stateT = 0; f.swingId++; f.hasHit = false;
  f.vx = 0;
}

function applyHit(att, vic, move) {
  const m = MOVES[move];
  const facing = att.facing;
  const dx = vic.x - att.x;
  if (Math.sign(dx) !== facing && Math.abs(dx) > 20) return; // must face the victim
  if (Math.abs(dx) > m.range + 34) return;
  if (Math.abs(vic.y - att.y) > 90) return;
  if (vic.blocking && Math.sign(att.x - vic.x) === vic.facing) {
    vic.hp = Math.max(0, vic.hp - 1);
    spawnSparks((att.x + vic.x) / 2, att.y - 90, '#bfe6ff', 5);
    sfx.block();
    return;
  }
  vic.hp = Math.max(0, vic.hp - m.dmg);
  vic.vx = facing * m.kb;
  vic.state = 'hit'; vic.stateT = 0;
  spawnSparks(vic.x - facing * 30, vic.y - 95, '#ffd94d', move === 'kick' ? 12 : 8);
  if (move === 'kick') shake = 7;
  sfx[m.sfx]();
  if (vic.hp <= 0) endRound(att);
}

function endRound(w) {
  if (roundOver) return;
  roundOver = true; winner = w;
  const loser = w === P1 ? P2 : P1;
  loser.ko = true; loser.state = 'ko'; loser.stateT = 0;
  koBanner = 1;
  spawnSparks(loser.x, loser.y - 80, '#ffffff', 22);
  shake = 12;
  sfx.ko();
}

function spawnSparks(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    particles.push({ x, y, vx: Math.cos(a) * (2 + (i % 3)), vy: Math.sin(a) * (2 + (i % 3)) - 1, life: 22 + (i % 8), color });
  }
}
function spawnDust(x, y, n) {
  for (let i = 0; i < n; i++) {
    particles.push({ x: x + (i - n / 2) * 6, y, vx: (i % 2 ? 1 : -1) * 0.8, vy: -0.6 - (i % 3) * 0.3, life: 16, color: '#cbb98f' });
  }
}

// ---------- input ----------
const CTRL = {
  p1: { left: 'KeyA', right: 'KeyD', jump: 'KeyW', block: 'KeyS', punch: 'KeyF', kick: 'KeyG' },
  p2: { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', block: 'ArrowDown', punch: 'KeyK', kick: 'KeyL' },
};
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyR') resetRound();
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  if (!SHOT) { // live play only: attacks on keydown
    if (e.code === CTRL.p1.punch) startAttack(P1, 'punch');
    if (e.code === CTRL.p1.kick) startAttack(P1, 'kick');
    if (e.code === CTRL.p2.punch && !cpuOn) startAttack(P2, 'punch');
    if (e.code === CTRL.p2.kick && !cpuOn) startAttack(P2, 'kick');
  }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });

function cpuThink() {
  if (!cpuOn || roundOver || P2.ko) return;
  const d = P1.x - P2.x;
  if (Math.abs(d) > 120) {
    keys['ArrowLeft'] = d < 0; keys['ArrowRight'] = d > 0;
  } else {
    keys['ArrowLeft'] = false; keys['ArrowRight'] = false;
    if (frame % 50 === 0) startAttack(P2, frame % 100 === 0 ? 'kick' : 'punch');
    if (frame % 37 === 0) keys['ArrowDown'] = true; else keys['ArrowDown'] = false;
  }
}

function stepFighter(f, foe, ctrl) {
  if (f.ko) { f.stateT++; return; }
  const busy = f.state === 'punch' || f.state === 'kick' || f.state === 'hit';
  f.blocking = !busy && !!keys[ctrl.block] && f.onGround;
  if (!busy) {
    let mv = 0;
    if (keys[ctrl.left]) mv -= 1;
    if (keys[ctrl.right]) mv += 1;
    if (f.blocking) mv = 0;
    f.vx = mv * 4.2;
    if (mv !== 0) { f.state = 'walk'; f.walkPhase += 0.25; f.facing = mv; }
    else if (f.onGround) f.state = f.blocking ? 'block' : 'idle';
    if (keys[ctrl.jump] && f.onGround && !f.blocking) {
      f.vy = -15; f.onGround = false; f.state = 'jump';
      spawnDust(f.x, GROUND, 4);
    }
  } else {
    f.stateT++;
    const m = f.state === 'punch' || f.state === 'kick' ? MOVES[f.state] : null;
    if (m) {
      if (f.stateT === m.startup) sfx[m.sfx === 'punch' ? 'punch' : 'kick']();
      if (f.stateT >= m.startup && f.stateT < m.startup + m.active && !f.hasHit) {
        applyHit(f, foe, f.state);
        f.hasHit = true;
      }
      if (f.stateT >= m.startup + m.active + m.recover) { f.state = 'idle'; f.stateT = 0; }
    } else if (f.state === 'hit') {
      if (f.stateT > 12) { f.state = 'idle'; f.stateT = 0; }
    }
  }
  // physics
  if (f.state === 'hit' && f.onGround) f.vx *= 0.8; // knockback slide decays
  f.vy += GRAV;
  f.x += f.vx; f.y += f.vy;
  if (f.y >= GROUND) { if (!f.onGround && f.vy > 8) spawnDust(f.x, GROUND, 5); f.y = GROUND; f.vy = 0; f.onGround = true; if (f.state === 'jump') f.state = 'idle'; }
  if (f.x < 60) f.x = 60;
  if (f.x > W - 60) f.x = W - 60;
  // face each other when idle
  if (!busy && f.onGround) f.facing = foe.x >= f.x ? 1 : -1;
  // body push-apart
  const dx = foe.x - f.x;
  if (Math.abs(dx) < 56 && Math.abs(foe.y - f.y) < 120) {
    const push = (56 - Math.abs(dx)) / 2 * Math.sign(dx || 1);
    f.x -= push; foe.x += push;
  }
}

function step() {
  frame++;
  if (shake > 0) shake *= 0.85;
  if (!roundOver && !SHOT) {
    timerFrames--;
    if (timerFrames <= 0) {
      timerFrames = 0; roundOver = true;
      winner = P1.hp === P2.hp ? null : (P1.hp > P2.hp ? P1 : P2);
      if (winner) { const loser = winner === P1 ? P2 : P1; loser.ko = true; loser.state = 'ko'; }
      koBanner = 1; if (winner) sfx.ko();
    }
  }
  cpuThink();
  stepFighter(P1, P2, CTRL.p1);
  stepFighter(P2, P1, CTRL.p2);
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life--;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function resetRound() {
  Object.assign(P1, { x: 420, y: GROUND, vx: 0, vy: 0, facing: 1, hp: 100, onGround: true, blocking: false, state: 'idle', stateT: 0, ko: false });
  Object.assign(P2, { x: 860, y: GROUND, vx: 0, vy: 0, facing: -1, hp: 100, onGround: true, blocking: false, state: 'idle', stateT: 0, ko: false });
  timerFrames = 60 * FPS; roundOver = false; winner = null; koBanner = 0; particles.length = 0;
}

// ---------- drawing ----------
function drawFighter(f) {
  const x = f.x, groundY = f.y;
  const bob = f.state === 'walk' ? Math.sin(f.walkPhase) * 3 : 0;
  const crouch = f.blocking ? 10 : 0;
  const lean = f.state === 'punch' ? f.facing * 10 : f.state === 'kick' ? f.facing * 14 : 0;
  const flash = f.state === 'hit' && (frame % 4 < 2);
  ctx.save();
  ctx.translate(x, groundY - crouch + bob * 0.2);
  if (f.ko) { ctx.rotate(f.facing * Math.PI / 2 * 0.92); ctx.translate(0, 8); }
  ctx.scale(f.facing, 1);
  const body = flash ? '#ffffff' : f.color, dark = flash ? '#dddddd' : f.dark;
  // tail
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.moveTo(-26, -58); ctx.quadraticCurveTo(-58, -70 - bob, -52, -34); ctx.quadraticCurveTo(-34, -44, -24, -40); ctx.closePath(); ctx.fill();
  // legs
  ctx.fillStyle = dark;
  const step = f.state === 'walk' ? Math.sin(f.walkPhase) * 10 : 0;
  ctx.fillRect(-14 + step, -34, 10, 34);
  ctx.fillRect(4 - step, -34, 10, 34);
  // body
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.ellipse(0, -58, 26, 30, lean * 0.01, 0, Math.PI * 2); ctx.fill();
  // belly
  ctx.fillStyle = f.accent;
  ctx.beginPath(); ctx.ellipse(8, -52, 13, 18, 0, 0, Math.PI * 2); ctx.fill();
  // arm: extended on attack
  ctx.strokeStyle = body; ctx.lineWidth = 11; ctx.lineCap = 'round';
  ctx.beginPath();
  if (f.state === 'punch') { ctx.moveTo(14, -66); ctx.lineTo(58, -70); }
  else if (f.state === 'kick') { ctx.moveTo(10, -40); ctx.lineTo(62, -52); }
  else if (f.blocking) { ctx.moveTo(12, -70); ctx.lineTo(30, -88); }
  else { ctx.moveTo(14, -66); ctx.lineTo(26, -44); }
  ctx.stroke();
  // head
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(6, -102, 22, 0, Math.PI * 2); ctx.fill();
  // ears: fox pointed, hare long
  ctx.fillStyle = body;
  if (f.name === 'EMBER') {
    ctx.beginPath(); ctx.moveTo(-8, -118); ctx.lineTo(-14, -142); ctx.lineTo(2, -124); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(14, -120); ctx.lineTo(22, -142); ctx.lineTo(26, -118); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(-8, -120); ctx.lineTo(-12, -134); ctx.lineTo(-2, -124); ctx.closePath(); ctx.fill();
  } else {
    ctx.beginPath(); ctx.ellipse(-6, -138, 6, 20, -0.25, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(12, -140, 6, 20, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb7d5'; ctx.beginPath(); ctx.ellipse(-6, -138, 3, 13, -0.25, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(12, -140, 3, 13, 0.2, 0, Math.PI * 2); ctx.fill();
  }
  // eye
  ctx.fillStyle = '#14101f';
  ctx.beginPath(); ctx.arc(14, -104, 3.4, 0, Math.PI * 2); ctx.fill();
  // snout
  ctx.fillStyle = f.accent;
  ctx.beginPath(); ctx.ellipse(24, -96, 8, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#14101f';
  ctx.beginPath(); ctx.arc(30, -97, 2.4, 0, Math.PI * 2); ctx.fill();
  // block shield
  if (f.blocking) {
    ctx.strokeStyle = 'rgba(191,230,255,0.85)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(34, -72, 26, -Math.PI / 2.4, Math.PI / 2.4); ctx.stroke();
  }
  ctx.restore();
  // name tag
  ctx.fillStyle = 'rgba(10,8,20,0.6)';
  ctx.fillRect(x - 34, groundY + 12, 68, 20);
  ctx.fillStyle = '#fff'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(f.name, x, groundY + 26);
}

function drawBar(x, y, w, hp, color, flip) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x - 2, y - 2, w + 4, 24);
  ctx.fillStyle = '#3a2f4a'; ctx.fillRect(x, y, w, 20);
  const pct = Math.max(0, hp) / 100;
  ctx.fillStyle = pct > 0.5 ? color : pct > 0.25 ? '#ffb02e' : '#e83a2a';
  if (flip) ctx.fillRect(x + w * (1 - pct), y, w * pct, 20);
  else ctx.fillRect(x, y, w * pct, 20);
}

function draw() {
  ctx.save();
  if (shake > 0.5) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  // arena
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#241b3a'); sky.addColorStop(0.55, '#3a2350'); sky.addColorStop(1, '#14101f');
  ctx.fillStyle = sky; ctx.fillRect(-20, -20, W + 40, H + 40);
  // moon + skyline
  ctx.fillStyle = '#ffd94d'; ctx.beginPath(); ctx.arc(1140, 62, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(20,12,36,0.9)';
  [40, 130, 240, 330, 470, 900, 1010, 1140].forEach((bx, i) => {
    const bh = 90 + (i % 3) * 45;
    ctx.fillRect(bx, GROUND - bh, 70, bh);
  });
  ctx.fillStyle = '#ffd94d';
  for (let i = 0; i < 40; i++) { const sx = (i * 173) % 1240 + 20, sy = (i * 97) % 220 + 20; ctx.fillRect(sx, sy, 2, 2); }
  // floor
  ctx.fillStyle = '#4a3560'; ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = '#5d4472'; ctx.fillRect(0, GROUND, W, 8);
  ctx.fillStyle = 'rgba(255,217,77,0.25)';
  for (let x = 0; x < W; x += 80) ctx.fillRect(x, GROUND + 60, 40, 4);
  // center line + "court" circle
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(W / 2, GROUND + 70, 220, 26, 0, 0, Math.PI * 2); ctx.stroke();

  drawFighter(P1);
  drawFighter(P2);

  // particles
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / 24);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
  }
  ctx.globalAlpha = 1;

  // HUD
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff'; ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText('EMBER', 60, 92);
  ctx.textAlign = 'right';
  ctx.fillText('FROST', W - 60, 92);
  drawBar(60, 104, 460, P1.hp, '#e8702a', false);
  drawBar(W - 520, 104, 460, P2.hp, '#4da6ff', true);
  // timer
  ctx.fillStyle = '#14101f'; ctx.beginPath(); ctx.arc(W / 2, 116, 34, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffd94d'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#ffd94d'; ctx.font = '700 26px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(Math.ceil(timerFrames / FPS)), W / 2, 125);
  ctx.fillStyle = '#cfc8e8'; ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('ROUND 1', W / 2, 168);

  // banners
  if (SHOT === 'title' || (frame < 90 && !SHOT)) {
    ctx.fillStyle = 'rgba(10,8,20,0.55)'; ctx.fillRect(0, 240, W, 150);
    ctx.fillStyle = '#ffd94d'; ctx.font = '900 84px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('CLASH COURT', W / 2, 320);
    ctx.fillStyle = '#fff'; ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillText('Ember the fox  vs  Frost the hare  —  two players, one screen', W / 2, 362);
  }
  if (roundOver && winner) {
    ctx.fillStyle = 'rgba(10,8,20,0.6)'; ctx.fillRect(0, 250, W, 130);
    ctx.fillStyle = '#ffd94d'; ctx.font = '900 76px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('K.O.!', W / 2, 320);
    ctx.fillStyle = '#fff'; ctx.font = '700 30px system-ui, sans-serif';
    ctx.fillText(winner.name + ' WINS THE ROUND', W / 2, 362);
  } else if (roundOver && !winner) {
    ctx.fillStyle = 'rgba(10,8,20,0.6)'; ctx.fillRect(0, 250, W, 130);
    ctx.fillStyle = '#fff'; ctx.font = '900 76px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('DRAW', W / 2, 330);
  }
  ctx.restore();
}

// ---------- deterministic staged shots ----------
function stageShot() {
  if (SHOT === 'cover') {
    P1.x = 560; P2.x = 720; P1.hp = 100; P2.hp = 100; timerFrames = 60 * FPS;
    P1.facing = 1; P2.facing = -1;
    P1.state = 'kick'; P1.stateT = 8; P2.state = 'punch'; P2.stateT = 4;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      particles.push({ x: 640 + Math.cos(a) * 26, y: 545 + Math.sin(a) * 26, vx: Math.cos(a) * 2, vy: Math.sin(a) * 2 - 1, life: 30, color: i % 2 ? '#ffd94d' : '#ffffff' });
    }
  } else if (SHOT === 'fight') {
    P1.x = 470; P2.x = 800; P1.hp = 62; P2.hp = 78; timerFrames = 34 * FPS;
    P1.facing = 1; P2.facing = -1;
    P1.state = 'walk'; P1.walkPhase = 1.2; P2.state = 'jump'; P2.y = GROUND - 70; P2.vy = -4; P2.onGround = false;
    for (let i = 0; i < 5; i++) particles.push({ x: 480 + i * 8, y: GROUND - 2, vx: -0.8, vy: -0.8, life: 18, color: '#cbb98f' });
  } else if (SHOT === 'ko') {
    P1.x = 520; P2.x = 700; P1.hp = 88; P2.hp = 0; timerFrames = 41 * FPS;
    P1.facing = 1; P2.facing = -1;
    P2.ko = true; P2.state = 'ko'; P2.stateT = 0;
    roundOver = true; winner = P1; koBanner = 1;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      particles.push({ x: 700 + Math.cos(a) * 40, y: 560 + Math.sin(a) * 30, vx: Math.cos(a) * 2, vy: Math.sin(a) * 2 - 1, life: 30, color: '#ffffff' });
    }
  } else if (SHOT === 'title') {
    P1.x = 380; P2.x = 900; P1.hp = 100; P2.hp = 100; timerFrames = 60 * FPS;
    P1.facing = 1; P2.facing = -1;
    P1.state = 'idle'; P2.state = 'idle';
  }
  draw();
  window.__shotReady = true;
}

// ---------- buttons ----------
document.getElementById('btn-cpu').addEventListener('click', (e) => {
  cpuOn = !cpuOn;
  e.target.textContent = cpuOn ? 'CPU: ON (P2 is the computer)' : 'CPU: OFF (2 players)';
  e.target.classList.toggle('active', cpuOn);
});
document.getElementById('btn-rematch').addEventListener('click', resetRound);
document.getElementById('btn-sound').addEventListener('click', (e) => {
  soundOn = !soundOn;
  e.target.textContent = soundOn ? 'Sound: ON' : 'Sound: OFF';
});

if (SHOT) stageShot();
else {
  (function loop() {
    step();
    draw();
    requestAnimationFrame(loop);
  })();
}

// debug/test handle (read-only state for headless play-tests)
window.__clash = {
  P1, P2,
  state: () => ({ hp1: P1.hp, hp2: P2.hp, roundOver, winner: winner ? winner.name : null, timer: Math.ceil(timerFrames / FPS), frame }),
};
