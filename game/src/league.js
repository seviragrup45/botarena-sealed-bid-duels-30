// BotArena league utilities built on top of the live duel engine:
// round-robin standings, side-by-side bot version comparison, and
// hash-verified duel log JSON export/import.
//
// Deterministic guarantees:
// - Round-robin schedules every ordered pair `(i, j)` with `i !== j` in array
//   order and derives each duel seed as `baseSeed + matchIndex * 101`, so the
//   same bot list and `baseSeed` always produce the same duels and hashes.
// - `compareVersions` derives each duel seed as `seed + opponentIndex * 1009`,
//   running `botX` and `botY` against identical orders and seat positions.
// - Standings break ties by points, then average score, then name; `changedOrders`
//   relies on ES2019+ stable sorting by `Math.abs(diff)` descending so equal
//   deltas stay in deterministic encounter order.
// - `importDuelLogJson` recomputes `duelLogHash(log)` over all fields except
//   `hash` before returning, rejecting any post-export modification.

import { duelLogHash, flatRows, runDuel } from './engine.js';

const DUEL_LOG_FORMAT = 'botarena-duel/1';
const PAIR_SEED_STRIDE = 101;
const OPPONENT_SEED_STRIDE = 1009;
const WIN_POINTS = 3;
const DRAW_POINTS = 1;

function createStandingEntry(bot) {
  return {
    botId: bot.id,
    name: bot.name,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    points: 0,
    scoreFor: 0,
  };
}

function applyDuelOutcome(entryA, entryB, totalA, totalB) {
  entryA.played += 1;
  entryB.played += 1;
  entryA.scoreFor += totalA;
  entryB.scoreFor += totalB;

  if (totalA > totalB) {
    entryA.won += 1;
    entryB.lost += 1;
    entryA.points += WIN_POINTS;
  } else if (totalB > totalA) {
    entryB.won += 1;
    entryA.lost += 1;
    entryB.points += WIN_POINTS;
  } else {
    entryA.drawn += 1;
    entryB.drawn += 1;
    entryA.points += DRAW_POINTS;
    entryB.points += DRAW_POINTS;
  }
}

function compareStandings(left, right) {
  return (
    right.points - left.points ||
    right.average - left.average ||
    left.name.localeCompare(right.name)
  );
}

function buildDuelSummary(seed, botA, botB, log, totalA, totalB) {
  return {
    seed,
    hash: log.hash,
    botA: botA.id,
    botB: botB.id,
    nameA: botA.name,
    nameB: botB.name,
    totalA,
    totalB,
    winnerBot: log.winnerBot,
  };
}

// Run a double round-robin where every ordered pair duels once (each duel
// itself runs two seat-swapped legs). Five bots yield 20 duels (8 per bot).
export function roundRobinLeaderboard(bots, baseSeed) {
  const standings = new Map(bots.map((bot) => [bot.id, createStandingEntry(bot)]));
  const duels = [];
  let matchIndex = 0;

  for (let i = 0; i < bots.length; i += 1) {
    const botA = bots[i];
    for (let j = 0; j < bots.length; j += 1) {
      if (i === j) continue;
      const botB = bots[j];
      const seed = baseSeed + matchIndex * PAIR_SEED_STRIDE;
      matchIndex += 1;

      const log = runDuel(botA, botB, seed);
      const totalA = log.totals[botA.id];
      const totalB = log.totals[botB.id];

      applyDuelOutcome(standings.get(botA.id), standings.get(botB.id), totalA, totalB);
      duels.push(buildDuelSummary(seed, botA, botB, log, totalA, totalB));
    }
  }

  const rows = [...standings.values()]
    .map((entry) => ({
      ...entry,
      average: entry.played ? entry.scoreFor / entry.played : 0,
    }))
    .sort(compareStandings);

  return { baseSeed, rows, duels };
}

function collectChangedOrders(botX, botY, opponent, duelSeed, logX, logY, target) {
  const rowsX = flatRows(logX);
  const rowsY = flatRows(logY);

  for (let idx = 0; idx < rowsX.length; idx += 1) {
    const rowX = rowsX[idx];
    const rowY = rowsY[idx];
    const wonX = rowX.winnerBot === botX.id;
    const wonY = rowY.winnerBot === botY.id;
    const earnedX = wonX ? rowX.earned : 0;
    const earnedY = wonY ? rowY.earned : 0;

    if (earnedX !== earnedY || wonX !== wonY) {
      target.push({
        opponent: opponent.name,
        seed: duelSeed,
        leg: rowX.leg,
        orderIndex: rowX.orderIndex,
        size: rowX.size,
        ceiling: rowX.ceiling,
        earnedX,
        earnedY,
        diff: earnedY - earnedX,
      });
    }
  }

  return rowsX.length;
}

// Compare two bot versions against the same opponents on identical seeds,
// returning aggregate totals, win counts, per-opponent deltas, and every
// individual order whose outcome or payout shifted.
export function compareVersions(botX, botY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  let winsX = 0;
  let winsY = 0;
  let ordersChecked = 0;

  for (let opponentIndex = 0; opponentIndex < opponents.length; opponentIndex += 1) {
    const opponent = opponents[opponentIndex];
    let oppX = 0;
    let oppY = 0;

    for (const seed of seeds) {
      const duelSeed = seed + opponentIndex * OPPONENT_SEED_STRIDE;
      const logX = runDuel(botX, opponent, duelSeed);
      const logY = runDuel(botY, opponent, duelSeed);

      oppX += logX.totals[botX.id];
      oppY += logY.totals[botY.id];
      if (logX.winnerBot === botX.id) winsX += 1;
      if (logY.winnerBot === botY.id) winsY += 1;

      ordersChecked += collectChangedOrders(botX, botY, opponent, duelSeed, logX, logY, changedOrders);
    }

    totalX += oppX;
    totalY += oppY;
    perOpponent.push({
      opponent: opponent.name,
      totalX: oppX,
      totalY: oppY,
      diff: oppY - oppX,
    });
  }

  changedOrders.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  return {
    botX: botX.name,
    botY: botY.name,
    perOpponent,
    changedOrders,
    totalX,
    totalY,
    diff: totalY - totalX,
    winsX,
    winsY,
    ordersChecked,
  };
}

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

// Parse and verify an exported duel log before accepting any field from it.
// Hash verification checks exact serialized log content (excluding `hash`), so
// any post-export edit to a bid, score, seat, or reason throws an Error.
export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    throw new Error('not valid JSON');
  }

  if (!log || log.format !== DUEL_LOG_FORMAT || !Array.isArray(log.legs)) {
    throw new Error('not a BotArena duel log');
  }

  const expectedHash = duelLogHash(log);
  if (log.hash !== expectedHash) {
    throw new Error(`hash mismatch: log says #${log.hash}, content hashes to #${expectedHash}`);
  }

  return log;
}
