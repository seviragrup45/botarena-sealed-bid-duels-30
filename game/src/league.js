// League tools on top of the duel engine: round-robin leaderboard,
// version-versus-version comparison, and duel log export/import with
// hash verification. All of it runs the real engine; nothing is canned.

import { runDuel, duelLogHash, flatRows } from './engine.js';

// Every pair duels in both seat orders (each duel itself is two legs
// with seats swapped), so five bots make 20 duels and each bot plays 8.
// League points: win 3, draw 1. Each duel is replayable from its seed.
export function roundRobinLeaderboard(bots, baseSeed) {
  const table = new Map(bots.map((bot) => [bot.id, {
    botId: bot.id, name: bot.name, played: 0, won: 0, drawn: 0, lost: 0,
    points: 0, scoreFor: 0,
  }]));
  const duels = [];
  let n = 0;
  for (let i = 0; i < bots.length; i++) {
    for (let j = 0; j < bots.length; j++) {
      if (i === j) continue;
      const seed = baseSeed + n * 101;
      n++;
      const log = runDuel(bots[i], bots[j], seed);
      const a = table.get(bots[i].id);
      const b = table.get(bots[j].id);
      const totalA = log.totals[bots[i].id];
      const totalB = log.totals[bots[j].id];
      a.played++; b.played++;
      a.scoreFor += totalA; b.scoreFor += totalB;
      if (totalA > totalB) { a.won++; b.lost++; a.points += 3; }
      else if (totalB > totalA) { b.won++; a.lost++; b.points += 3; }
      else { a.drawn++; b.drawn++; a.points += 1; b.points += 1; }
      duels.push({
        seed, hash: log.hash, botA: bots[i].id, botB: bots[j].id,
        nameA: bots[i].name, nameB: bots[j].name, totalA, totalB,
        winnerBot: log.winnerBot,
      });
    }
  }
  const rows = [...table.values()]
    .map((row) => ({ ...row, average: row.played ? row.scoreFor / row.played : 0 }))
    .sort((x, y) => y.points - x.points || y.average - x.average || x.name.localeCompare(y.name));
  return { baseSeed, rows, duels };
}

// Compare two versions of a bot against the same opponents on the same
// seeds: total score, wins, and every order whose outcome changed.
export function compareVersions(botX, botY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  let winsX = 0;
  let winsY = 0;
  let ordersChecked = 0;
  opponents.forEach((opponent, oi) => {
    let oppX = 0;
    let oppY = 0;
    for (const seed of seeds) {
      const duelSeed = seed + oi * 1009;
      const logX = runDuel(botX, opponent, duelSeed);
      const logY = runDuel(botY, opponent, duelSeed);
      oppX += logX.totals[botX.id];
      oppY += logY.totals[botY.id];
      if (logX.winnerBot === botX.id) winsX++;
      if (logY.winnerBot === botY.id) winsY++;
      const rowsX = flatRows(logX);
      const rowsY = flatRows(logY);
      rowsX.forEach((rowX, idx) => {
        ordersChecked++;
        const rowY = rowsY[idx];
        const earnedX = rowX.winnerBot === botX.id ? rowX.earned : 0;
        const earnedY = rowY.winnerBot === botY.id ? rowY.earned : 0;
        if (earnedX !== earnedY || (rowX.winnerBot === botX.id) !== (rowY.winnerBot === botY.id)) {
          changedOrders.push({
            opponent: opponent.name, seed: duelSeed, leg: rowX.leg,
            orderIndex: rowX.orderIndex, size: rowX.size, ceiling: rowX.ceiling,
            earnedX, earnedY, diff: earnedY - earnedX,
          });
        }
      });
    }
    totalX += oppX;
    totalY += oppY;
    perOpponent.push({ opponent: opponent.name, totalX: oppX, totalY: oppY, diff: oppY - oppX });
  });
  changedOrders.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  return {
    botX: botX.name, botY: botY.name, perOpponent, changedOrders,
    totalX, totalY, diff: totalY - totalX, winsX, winsY, ordersChecked,
  };
}

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

// Import verifies the hash before trusting a single number: a log whose
// bids or scores were edited after export is rejected.
export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    throw new Error('not valid JSON');
  }
  if (!log || log.format !== 'botarena-duel/1' || !Array.isArray(log.legs)) {
    throw new Error('not a BotArena duel log');
  }
  const expected = duelLogHash(log);
  if (log.hash !== expected) {
    throw new Error(`hash mismatch: log says #${log.hash}, content hashes to #${expected}`);
  }
  return log;
}
