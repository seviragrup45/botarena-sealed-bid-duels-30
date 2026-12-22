// BotArena duel engine: sealed bids over 30 delivery orders, played twice
// with the seats swapped. Everything here is deterministic: the same seed
// and the same two bots always produce the same log and the same log hash.

export const ORDERS_PER_LEG = 30;
export const LEGS = 2;
export const CAPACITY_PER_LEG = 24;
export const COST_PER_UNIT = 3;
export const TIE_RULE = 'Seat 1 wins ties';

// mulberry32: small, fast, seedable PRNG. One stream per purpose so that
// order generation and bot randomness never interfere with each other.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(...parts) {
  let h = 2166136261 >>> 0;
  for (const part of parts) {
    const text = String(part);
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= 0x9e3779b9;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// The 30 orders of a duel. Size 1-5 units, ceiling 8-28 points. The same
// list is replayed in leg 2; only the seats change.
export function generateOrders(seed) {
  const rand = mulberry32(hashSeed('orders', seed));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    const size = 1 + Math.floor(rand() * 5);
    const ceiling = 8 + Math.floor(rand() * 21);
    orders.push({ index: i + 1, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

// Why a bid counts or not. A valid bid is a whole number, strictly above
// the order cost, not above the ceiling, and the bot still has capacity.
export function judgeBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'passed' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not a whole number' };
  if (capacityLeft < order.size) return { valid: false, reason: 'not enough capacity left' };
  if (bid <= order.cost) return { valid: false, reason: `bid ${bid} is not above cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, reason: `bid ${bid} is above ceiling ${order.ceiling}` };
  return { valid: true, reason: 'valid bid' };
}

// One order, both sealed bids revealed at once. Lowest valid bid wins;
// on a tie Seat 1 wins (fixed seat priority, shown in the UI and log).
export function resolveOrder(order, bidSeat1, bidSeat2, capSeat1, capSeat2) {
  const j1 = judgeBid(bidSeat1, order, capSeat1);
  const j2 = judgeBid(bidSeat2, order, capSeat2);
  let winnerSeat = 0;
  let earned = 0;
  let why;
  if (j1.valid && j2.valid) {
    if (bidSeat1 < bidSeat2) {
      winnerSeat = 1;
      why = `Seat 1 bid ${bidSeat1}, lower than Seat 2 bid ${bidSeat2}`;
    } else if (bidSeat2 < bidSeat1) {
      winnerSeat = 2;
      why = `Seat 2 bid ${bidSeat2}, lower than Seat 1 bid ${bidSeat1}`;
    } else {
      winnerSeat = 1;
      why = `both bid ${bidSeat1}; ${TIE_RULE} (fixed seat priority)`;
    }
  } else if (j1.valid) {
    winnerSeat = 1;
    why = `only Seat 1 bid validly; Seat 2 ${j2.reason}`;
  } else if (j2.valid) {
    winnerSeat = 2;
    why = `only Seat 2 bid validly; Seat 1 ${j1.reason}`;
  } else {
    why = `no valid bid; Seat 1 ${j1.reason}, Seat 2 ${j2.reason}; order goes to nobody`;
  }
  if (winnerSeat === 1) earned = bidSeat1 - order.cost;
  if (winnerSeat === 2) earned = bidSeat2 - order.cost;
  return {
    winnerSeat,
    earned,
    why,
    seat1: { bid: bidSeat1 ?? null, valid: j1.valid, reason: j1.reason },
    seat2: { bid: bidSeat2 ?? null, valid: j2.valid, reason: j2.reason },
  };
}

function botState(seed, leg, order, seat, capacityLeft, score, oppScore, history) {
  return {
    seed,
    leg,
    orderIndex: order.index,
    ordersLeft: ORDERS_PER_LEG - order.index + 1,
    order: { size: order.size, ceiling: order.ceiling, cost: order.cost },
    seat,
    capacityLeft,
    capacityTotal: CAPACITY_PER_LEG,
    score,
    opponentScore: oppScore,
    history,
    // Seeded per bot turn: a bot may use randomness and stay replayable.
    random: mulberry32(hashSeed('bot', seed, leg, order.index, seat)),
  };
}

// A full duel: leg 1 botA in Seat 1, leg 2 the same 30 orders with botB
// in Seat 1. Capacity resets to 24 at the start of each leg.
export function runDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const legs = [];
  const totals = { [botA.id]: 0, [botB.id]: 0 };
  for (let leg = 1; leg <= LEGS; leg++) {
    const seat1Bot = leg === 1 ? botA : botB;
    const seat2Bot = leg === 1 ? botB : botA;
    let cap1 = CAPACITY_PER_LEG;
    let cap2 = CAPACITY_PER_LEG;
    let score1 = 0;
    let score2 = 0;
    const history = [];
    const rows = [];
    for (const order of orders) {
      const state1 = botState(seed, leg, order, 1, cap1, score1, score2, history.slice());
      const state2 = botState(seed, leg, order, 2, cap2, score2, score1, history.slice());
      const bid1 = seat1Bot.bid(state1);
      const bid2 = seat2Bot.bid(state2);
      const result = resolveOrder(order, bid1, bid2, cap1, cap2);
      const cap1Before = cap1;
      const cap2Before = cap2;
      if (result.winnerSeat === 1) { cap1 -= order.size; score1 += result.earned; }
      if (result.winnerSeat === 2) { cap2 -= order.size; score2 += result.earned; }
      const winnerBotId = result.winnerSeat === 1 ? seat1Bot.id
        : result.winnerSeat === 2 ? seat2Bot.id : null;
      const row = {
        leg,
        orderIndex: order.index,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        seat1Bot: seat1Bot.id,
        seat2Bot: seat2Bot.id,
        bidSeat1: result.seat1.bid,
        bidSeat2: result.seat2.bid,
        validSeat1: result.seat1.valid,
        validSeat2: result.seat2.valid,
        reasonSeat1: result.seat1.reason,
        reasonSeat2: result.seat2.reason,
        winnerSeat: result.winnerSeat,
        winnerBot: winnerBotId,
        earned: result.earned,
        why: result.why,
        capacitySeat1Before: cap1Before,
        capacitySeat2Before: cap2Before,
        capacitySeat1After: cap1,
        capacitySeat2After: cap2,
        scoreSeat1After: score1,
        scoreSeat2After: score2,
      };
      rows.push(row);
      history.push(row);
    }
    totals[seat1Bot.id] += score1;
    totals[seat2Bot.id] += score2;
    legs.push({
      leg,
      seat1Bot: seat1Bot.id,
      seat2Bot: seat2Bot.id,
      seat1Score: score1,
      seat2Score: score2,
      rows,
    });
  }
  const totalA = totals[botA.id];
  const totalB = totals[botB.id];
  const winnerBot = totalA > totalB ? botA.id : totalB > totalA ? botB.id : null;
  const log = {
    format: 'botarena-duel/1',
    seed,
    botA: botA.id,
    botB: botB.id,
    tieRule: TIE_RULE,
    ordersPerLeg: ORDERS_PER_LEG,
    capacityPerLeg: CAPACITY_PER_LEG,
    costPerUnit: COST_PER_UNIT,
    orders,
    legs,
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    winnerBot,
    drawn: winnerBot === null,
  };
  log.hash = duelLogHash(log);
  return log;
}

// 8-hex-digit hash over the canonical log content (everything but the
// hash field itself). Any tampering with a bid, score or reason changes it.
export function duelLogHash(log) {
  const { hash, ...rest } = log;
  const text = JSON.stringify(rest);
  let h1 = 2166136261 >>> 0;
  let h2 = 4242424242 >>> 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ (c + i), 2654435761);
  }
  return ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
}

export function flatRows(log) {
  return log.legs.flatMap((leg) => leg.rows);
}
