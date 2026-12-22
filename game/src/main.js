// BotArena UI: five screens (Arena, Replay, Leaderboard, Compare,
// Developer), every number computed live by engine.js / league.js.
import { runDuel, flatRows, CAPACITY_PER_LEG, TIE_RULE } from './engine.js';
import { BOTS, botById } from './bots.js';
import { roundRobinLeaderboard, compareVersions, exportDuelLogJson, importDuelLogJson } from './league.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);

const state = {
  screen: 'arena',
  botAId: 'sprint',
  botBId: 'taktik-v2',
  seed: 4242,
  step: 37, // orders revealed so far, 0..60
  playing: false,
  timer: null,
  log: null,
  compareSeedBase: 5,
  leagueSeed: 4242,
  devMsg: '',
  devOk: true,
};

function newDuel() {
  state.log = runDuel(botById(state.botAId), botById(state.botBId), state.seed);
}
newDuel();

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const botName = (id) => botById(id).name;

function header() {
  const tabs = [['arena', 'Arena'], ['replay', 'Replay'], ['leaderboard', 'Leaderboard'],
    ['compare', 'Compare'], ['developer', 'Developer']];
  return `<header class="top"><h1>BOT<span class="accent">ARENA</span></h1>
    <div class="sub">sealed-bid duels &middot; 30 orders &middot; 2 legs, seats swapped &middot; lowest valid bid wins</div></header>
    <nav class="tabs">${tabs.map(([id, label]) =>
      `<button data-screen="${id}" class="${state.screen === id ? 'on' : ''}">${label}</button>`).join('')}</nav>`;
}

function seedStrip(huge) {
  return `<div class="seedstrip ${huge ? 'huge' : ''}">
    <div><div class="lbl">SEED</div><div class="big">${state.log.seed}</div></div>
    <div><div class="lbl">LOG HASH</div><div class="big">#${state.log.hash}</div></div>
    <div class="tie">${esc(botName(state.log.botA))} ${state.log.totals[state.log.botA]} &mdash; ${state.log.totals[state.log.botB]} ${esc(botName(state.log.botB))}<br>${TIE_RULE} (fixed seat priority)</div>
  </div>`;
}

function botOptions(selected) {
  return BOTS.map((b) => `<option value="${b.id}" ${b.id === selected ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
}

function duelControls() {
  return `<div class="controls">
    <label>Bot A <select id="botA">${botOptions(state.botAId)}</select></label>
    <label>Bot B <select id="botB">${botOptions(state.botBId)}</select></label>
    <label>Seed <input id="seed" type="number" value="${state.seed}"></label>
    <button id="run">Run duel</button>
    <button id="back">&#9664; Step</button>
    <button id="play">${state.playing ? 'Pause' : 'Play'}</button>
    <button id="fwd">Step &#9654;</button>
    <span class="mut">order ${state.step}/60 revealed</span>
  </div>`;
}

function capBar(left, color) {
  let cells = '';
  for (let i = 0; i < CAPACITY_PER_LEG; i++) {
    cells += `<i ${i < left ? `style="background:${color}"` : ''}></i>`;
  }
  return `<div class="capbar">${cells}</div>
    <div class="captext">capacity ${left}/${CAPACITY_PER_LEG}</div>`;
}

function botCard(row, seat) {
  const bot = botById(seat === 1 ? row.seat1Bot : row.seat2Bot);
  const bid = seat === 1 ? row.bidSeat1 : row.bidSeat2;
  const valid = seat === 1 ? row.validSeat1 : row.validSeat2;
  const reason = seat === 1 ? row.reasonSeat1 : row.reasonSeat2;
  const capAfter = seat === 1 ? row.capacitySeat1After : row.capacitySeat2After;
  const score = seat === 1 ? row.scoreSeat1After : row.scoreSeat2After;
  const won = row.winnerSeat === seat;
  return `<div class="botcard ${won ? 'winner' : ''}">
    <div class="seat">SEAT ${seat}${seat === 1 ? ' &middot; wins ties' : ''}</div>
    <div class="name" style="color:${bot.color}">${esc(bot.name)}</div>
    <div class="tag">${esc(bot.tagline)}</div>
    <div class="bidlbl">SEALED BID</div>
    ${bid === null ? '<div class="bid pass">PASS</div>' : `<div class="bid" style="color:${bot.color}">${bid}</div>`}
    <div class="reason">${valid ? 'valid bid' : esc(reason)}${won ? ` &middot; wins +${row.earned}` : ''}</div>
    ${capBar(capAfter, bot.color)}
    <div class="scorelbl">SCORE THIS LEG</div>
    <div class="score">${score}</div>
  </div>`;
}

function ticks(rows) {
  const colorA = botById(state.log.botA).color;
  const colorB = botById(state.log.botB).color;
  return `<div class="ticks">${rows.map((row, i) => {
    const bg = i >= state.step ? '' : row.winnerBot === state.log.botA ? colorA
      : row.winnerBot === state.log.botB ? colorB : '#334155';
    return `<i class="${i === state.step - 1 ? 'cur' : ''}" ${bg ? `style="background:${bg}"` : ''}></i>`;
  }).join('')}</div>
  <div class="ticklbl"><span>LEG 1 &middot; orders 1-30</span>
  <span><b style="color:${colorA}">${esc(botName(state.log.botA))}</b> &middot; <b style="color:${colorB}">${esc(botName(state.log.botB))}</b> &middot; grey = nobody</span>
  <span>LEG 2 &middot; seats swapped</span></div>`;
}

function arenaScreen() {
  const rows = flatRows(state.log);
  const row = rows[Math.max(0, state.step - 1)];
  return `${seedStrip(false)}${duelControls()}
  <div class="arena">
    ${botCard(row, 1)}
    <div class="ordercard">
      <div class="leg">LEG ${row.leg}/2${row.leg === 2 ? ' &middot; SEATS SWAPPED' : ''}</div>
      <div class="ord">ORDER ${row.orderIndex}/30</div>
      <div class="nums">size <b>${row.size}</b> units<br>ceiling <b>${row.ceiling}</b> &middot; cost <b>${row.cost}</b></div>
      <div class="why">${esc(row.why)}</div>
      <div class="earned">${row.winnerBot ? `${esc(botName(row.winnerBot))} +${row.earned}` : 'nobody scores'}</div>
    </div>
    ${botCard(row, 2)}
  </div>
  ${ticks(rows)}`;
}

function replayScreen() {
  const rows = flatRows(state.log);
  const row = rows[Math.max(0, state.step - 1)];
  const body = rows.map((r, i) => `<tr class="${i === state.step - 1 ? 'cur' : ''}" data-row="${i}">
    <td>${r.leg}</td><td>${r.orderIndex}</td><td>${r.size}</td><td>${r.ceiling}</td><td>${r.cost}</td>
    <td class="l">${esc(botName(r.seat1Bot))} ${r.bidSeat1 ?? 'pass'}</td>
    <td class="l">${esc(botName(r.seat2Bot))} ${r.bidSeat2 ?? 'pass'}</td>
    <td class="l">${r.winnerBot ? esc(botName(r.winnerBot)) : 'nobody'}</td><td>${r.earned}</td></tr>`).join('');
  return `${seedStrip(true)}${duelControls()}
  <div class="split">
    <div class="scrollbox"><table><thead><tr>
      <th>LEG</th><th>ORDER</th><th>SIZE</th><th>CEIL</th><th>COST</th>
      <th class="l">SEAT 1 BID</th><th class="l">SEAT 2 BID</th><th class="l">WINNER</th><th>+PTS</th>
    </tr></thead><tbody>${body}</tbody></table></div>
    <div class="panel whypanel">
      <h2>Why this order went that way</h2>
      <div class="big">Leg ${row.leg}, order ${row.orderIndex}: ${row.winnerBot ? `${esc(botName(row.winnerBot))} +${row.earned}` : 'nobody'}</div>
      <p>${esc(row.why)}.</p>
      <p class="mut">Seat 1 (${esc(botName(row.seat1Bot))}): ${row.bidSeat1 ?? 'pass'} &mdash; ${esc(row.reasonSeat1)}<br>
      Seat 2 (${esc(botName(row.seat2Bot))}): ${row.bidSeat2 ?? 'pass'} &mdash; ${esc(row.reasonSeat2)}</p>
      <p class="mut">Winner spends ${row.size} capacity and earns bid &minus; cost.
      Same seed + same bots always replay this exact log, hash #${state.log.hash}.</p>
    </div>
  </div>`;
}

function leaderboardScreen() {
  const league = roundRobinLeaderboard(BOTS, state.leagueSeed);
  const rows = league.rows.map((r, i) => `<tr>
    <td>${i + 1}</td><td class="l"><b style="color:${botById(r.botId).color}">${esc(r.name)}</b></td>
    <td>${r.played}</td><td>${r.won}</td><td>${r.drawn}</td><td>${r.lost}</td>
    <td><b>${r.points}</b></td><td>${r.average.toFixed(1)}</td></tr>`).join('');
  const duels = league.duels.map((d) => `<tr>
    <td class="l">${esc(d.nameA)} vs ${esc(d.nameB)}</td><td>${d.totalA}&ndash;${d.totalB}</td>
    <td>${d.seed}</td><td>#${d.hash}</td></tr>`).join('');
  return `<div class="controls"><label>League seed <input id="leagueSeed" type="number" value="${state.leagueSeed}"></label>
    <button id="runLeague">Run round-robin</button>
    <span class="mut">every pair in both seat orders &middot; 20 duels &middot; win 3 pts, draw 1</span></div>
  <div class="split">
    <div class="panel"><h2>Leaderboard</h2><table><thead><tr>
      <th>#</th><th class="l">BOT</th><th>P</th><th>W</th><th>D</th><th>L</th><th>PTS</th><th>AVG SCORE</th>
      </tr></thead><tbody>${rows}</tbody></table></div>
    <div class="panel"><h2>20 duels, replayable by seed</h2>
      <div class="scrollbox" style="max-height:296px"><table><thead><tr>
      <th class="l">DUEL</th><th>SCORE</th><th>SEED</th><th>LOG</th></tr></thead>
      <tbody>${duels}</tbody></table></div></div>
  </div>
  <div class="panel" style="margin-top:14px"><h2>The five bots</h2>
    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:12px">
    ${BOTS.map((b) => `<div><b style="color:${b.color};font-size:18px">${esc(b.name)}</b>
      <div class="mut" style="font-size:13px;margin-top:4px;line-height:1.45">${esc(b.tagline)}</div></div>`).join('')}
    </div></div>`;
}

function compareScreen() {
  const seeds = [state.compareSeedBase, state.compareSeedBase + 10, state.compareSeedBase + 20];
  const cmp = compareVersions(botById('taktik-v1'), botById('taktik-v2'),
    [botById('sprint'), botById('marge'), botById('zufall-fix')], seeds);
  const max = Math.max(...cmp.perOpponent.flatMap((p) => [p.totalX, p.totalY]));
  const bars = cmp.perOpponent.map((p) => `
    <div class="bar-row"><div>vs ${esc(p.opponent)}</div>
      <div><div class="bar-track"><div class="bar-fill" style="width:${(p.totalX / max) * 100}%"></div></div>
      <div class="bar-track" style="margin-top:4px"><div class="bar-fill v2" style="width:${(p.totalY / max) * 100}%"></div></div></div>
      <div>v1 ${p.totalX}<br>v2 ${p.totalY} <b>${p.diff >= 0 ? '+' : ''}${p.diff}</b></div></div>`).join('');
  const changed = cmp.changedOrders.slice(0, 10).map((c) => `<tr>
    <td class="l">vs ${esc(c.opponent)}</td><td>${c.seed}</td><td>L${c.leg} #${c.orderIndex}</td>
    <td>${c.size}</td><td>${c.ceiling}</td><td>${c.earnedX}</td><td>${c.earnedY}</td>
    <td><b>${c.diff >= 0 ? '+' : ''}${c.diff}</b></td></tr>`).join('');
  return `<div class="controls"><label>Seed base <input id="cmpSeed" type="number" value="${state.compareSeedBase}"></label>
    <button id="runCompare">Compare again</button>
    <span class="mut">same opponents, same seeds (${seeds.join(', ')}) &middot; only the bot version changes</span></div>
  <div class="split">
    <div class="panel"><h2>Taktik v1 &rarr; Taktik v2: ${cmp.totalX} &rarr; ${cmp.totalY}
      (${cmp.diff >= 0 ? '+' : ''}${cmp.diff} pts, wins ${cmp.winsX} &rarr; ${cmp.winsY})</h2>${bars}
      <p class="mut">Blue = v1, violet = v2. ${cmp.changedOrders.length} of ${cmp.ordersChecked} orders changed outcome.</p></div>
    <div class="panel"><h2>Biggest changed orders</h2><table><thead><tr>
      <th class="l">MATCH</th><th>SEED</th><th>ORDER</th><th>SIZE</th><th>CEIL</th><th>V1</th><th>V2</th><th>DIFF</th>
      </tr></thead><tbody>${changed}</tbody></table></div>
  </div>
  <div class="panel" style="margin-top:14px"><h2>What changed in v2</h2>
    <p class="mut" style="line-height:1.6">v1 paces capacity evenly over the orders left.
    v2 ranks each order by margin per unit of capacity and holds a reserve for better
    orders later in the leg, so it passes cheap orders v1 would take and still has
    capacity when a fat ceiling appears. Same opponents, same seeds: the diff above
    is the version change alone.</p></div>`;
}

function developerScreen() {
  return `<div class="split">
    <div class="panel"><h2>Write your own bot</h2>
    <pre class="code">// game/src/bots.js — a bot is one object:
export const myBot = {
  id: 'my-bot', name: 'My Bot',
  tagline: 'What it does, in one line',
  bid(state) {
    // state.order {size, ceiling, cost}
    // state.capacityLeft, state.ordersLeft
    // state.seat, state.score, state.history
    // state.random() — seeded, replayable
    if (state.capacityLeft &lt; state.order.size) return null;
    return state.order.cost + 4; // or null to pass
  },
};
// Add it to BOTS and it joins Arena,
// Leaderboard and Compare at once.</pre>
    <p class="mut" style="margin-top:10px">Rules the engine enforces: 30 orders per leg,
    size 1&ndash;5, ceiling 8&ndash;28, cost 3/unit, capacity 24 reset each leg.
    A valid bid is a whole number above cost, not above ceiling, with capacity to spare.
    Lowest valid bid wins; ${TIE_RULE}. Winner spends capacity, earns bid &minus; cost.
    Leg 2 replays the same orders with seats swapped.</p></div>
    <div class="panel"><h2>Duel log export / import</h2>
    <p class="mut">Current duel: seed ${state.log.seed}, log #${state.log.hash}.
    Import re-hashes the content and rejects any edited log.</p>
    <div class="controls" style="margin-top:10px">
      <button id="exportLog">Export JSON</button>
      <button id="downloadLog">Download .json</button>
      <button id="importLog">Import + verify hash</button>
    </div>
    <textarea id="logText" placeholder="Exported duel log JSON appears here; paste one and import to verify it."></textarea>
    ${state.devMsg ? `<div class="msg ${state.devOk ? 'ok' : 'err'}">${esc(state.devMsg)}</div>` : ''}
    </div>
  </div>`;
}

function render() {
  const screens = { arena: arenaScreen, replay: replayScreen, leaderboard: leaderboardScreen,
    compare: compareScreen, developer: developerScreen };
  app.innerHTML = `${header()}${screens[state.screen]()}
    <footer class="foot">BotArena &middot; deterministic engine &middot; same seed, same log, same hash &middot; no network, no tracking</footer>`;
  wire();
  if (state.screen === 'replay') {
    const cur = app.querySelector('tr.cur');
    if (cur) cur.scrollIntoView({ block: 'center' });
  }
}

function stopPlay() {
  state.playing = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

function wire() {
  app.querySelectorAll('nav.tabs button').forEach((btn) => {
    btn.onclick = () => { stopPlay(); state.screen = btn.dataset.screen; render(); };
  });
  const run = document.getElementById('run');
  if (run) run.onclick = () => {
    state.botAId = document.getElementById('botA').value;
    state.botBId = document.getElementById('botB').value;
    state.seed = Number(document.getElementById('seed').value) || 0;
    stopPlay(); state.step = 60; newDuel(); render();
  };
  const fwd = document.getElementById('fwd');
  if (fwd) fwd.onclick = () => { state.step = Math.min(60, state.step + 1); render(); };
  const back = document.getElementById('back');
  if (back) back.onclick = () => { state.step = Math.max(1, state.step - 1); render(); };
  const play = document.getElementById('play');
  if (play) play.onclick = () => {
    if (state.playing) { stopPlay(); render(); return; }
    if (state.step >= 60) state.step = 0;
    state.playing = true;
    state.timer = setInterval(() => {
      state.step++;
      if (state.step >= 60) stopPlay();
      render();
    }, 650);
    render();
  };
  app.querySelectorAll('tr[data-row]').forEach((tr) => {
    tr.onclick = () => { state.step = Number(tr.dataset.row) + 1; render(); };
  });
  const runLeague = document.getElementById('runLeague');
  if (runLeague) runLeague.onclick = () => {
    state.leagueSeed = Number(document.getElementById('leagueSeed').value) || 0; render();
  };
  const runCompare = document.getElementById('runCompare');
  if (runCompare) runCompare.onclick = () => {
    state.compareSeedBase = Number(document.getElementById('cmpSeed').value) || 0; render();
  };
  const exportBtn = document.getElementById('exportLog');
  if (exportBtn) exportBtn.onclick = () => {
    document.getElementById('logText').value = exportDuelLogJson(state.log);
    state.devMsg = `Exported seed ${state.log.seed}, log #${state.log.hash}.`;
    state.devOk = true;
  };
  const downloadBtn = document.getElementById('downloadLog');
  if (downloadBtn) downloadBtn.onclick = () => {
    const blob = new Blob([exportDuelLogJson(state.log)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `botarena-seed-${state.log.seed}-${state.log.hash}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importBtn = document.getElementById('importLog');
  if (importBtn) importBtn.onclick = () => {
    try {
      const log = importDuelLogJson(document.getElementById('logText').value);
      state.log = log; state.seed = log.seed;
      state.botAId = log.botA; state.botBId = log.botB; state.step = 60;
      state.devMsg = `Verified: hash #${log.hash} matches the content. Duel loaded.`;
      state.devOk = true;
    } catch (err) {
      state.devMsg = `Rejected: ${err.message}`;
      state.devOk = false;
    }
    render();
  };
}

// Screenshot presets: ?shot=arena|replay|leaderboard|compare|developer
const shot = params.get('shot');
if (shot && ['arena', 'replay', 'leaderboard', 'compare', 'developer'].includes(shot)) {
  state.screen = shot;
  state.step = shot === 'arena' || shot === 'replay' ? 37 : 60;
}
render();
