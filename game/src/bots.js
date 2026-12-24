// Built-in BotArena autonomous bots.
//
// Each bot conforms to `{ id, name, tagline, color, bid(state) }`, where
// `bid(state)` returns an integer bid strictly above `order.cost` and at most
// `order.ceiling`, or `null` to pass. The engine passes only observable duel
// state (current order, seat, remaining capacity and orders, scores, past leg
// rows, and a per-turn seeded `random()`).
//
// Deterministic guarantees:
// - Every built-in strategy is a pure function of its `state` argument: no
//   mutable module state, clock reads, or ambient randomness (`Math.random`).
// - `state.random` is an isolated per-turn mulberry32 stream keyed by
//   `(seed, leg, orderIndex, seat)` inside `engine.js`, so bots cannot shift
//   one another's random draws or the order generator.
// - Random draw count and order (such as `zufallFixBot`'s pass roll before
//   its offset roll) are fixed so identical inputs always replay identical
//   bids, logs, and canonical hashes.

const SPRINT_CONFIG = {
  markup: 3,
};

const MARGE_CONFIG = {
  minMargin: 7,
  ceilingShare: 0.38,
};

const TAKTIK_V1_CONFIG = {
  minMargin: 3,
  tightPaceThreshold: 0.55,
  tightPaceMinMargin: 8,
  highPaceThreshold: 1.1,
  midPaceThreshold: 0.8,
  highPaceShare: 0.20,
  midPaceShare: 0.28,
  lowPaceShare: 0.36,
  minMarkup: 2,
};

const TAKTIK_V2_CONFIG = {
  minMargin: 4,
  earlyOrdersLeft: 18,
  midOrdersLeft: 9,
  earlyReserve: 5,
  midReserve: 2,
  lateReserve: 0,
  overrideReserveMargin: 10,
  highUnitMargin: 4,
  midUnitMargin: 2.6,
  highUnitShare: 0.40,
  midUnitShare: 0.46,
  lowUnitShare: 0.52,
  minMarkup: 2,
};

const ZUFALL_CONFIG = {
  passProbability: 0.18,
  minSpan: 2,
};

function orderMargin(order) {
  return order.ceiling - order.cost;
}

function finalizeBid(state, proposedBid) {
  const { order, capacityLeft } = state;
  if (capacityLeft < order.size) return null;
  const rounded = Math.round(proposedBid);
  if (rounded <= order.cost || rounded > order.ceiling) return null;
  return rounded;
}

function defineBot(meta, strategy) {
  return {
    id: meta.id,
    name: meta.name,
    tagline: meta.tagline,
    color: meta.color,
    bid: strategy,
  };
}

function sprintShareBid(state) {
  return finalizeBid(state, state.order.cost + SPRINT_CONFIG.markup);
}

function margeStrategyBid(state) {
  const margin = orderMargin(state.order);
  if (margin < MARGE_CONFIG.minMargin) return null;
  const markup = Math.ceil(margin * MARGE_CONFIG.ceilingShare);
  return finalizeBid(state, state.order.cost + markup);
}

function taktikV1StrategyBid(state) {
  const { order, capacityLeft, ordersLeft } = state;
  const pace = capacityLeft / Math.max(1, ordersLeft);
  const margin = orderMargin(order);

  if (margin < TAKTIK_V1_CONFIG.minMargin) return null;
  if (pace < TAKTIK_V1_CONFIG.tightPaceThreshold && margin < TAKTIK_V1_CONFIG.tightPaceMinMargin) {
    return null;
  }

  let share = TAKTIK_V1_CONFIG.lowPaceShare;
  if (pace > TAKTIK_V1_CONFIG.highPaceThreshold) share = TAKTIK_V1_CONFIG.highPaceShare;
  else if (pace > TAKTIK_V1_CONFIG.midPaceThreshold) share = TAKTIK_V1_CONFIG.midPaceShare;

  const markup = Math.max(TAKTIK_V1_CONFIG.minMarkup, Math.round(margin * share));
  return finalizeBid(state, order.cost + markup);
}

function taktikV2ReserveFor(ordersLeft) {
  if (ordersLeft > TAKTIK_V2_CONFIG.earlyOrdersLeft) return TAKTIK_V2_CONFIG.earlyReserve;
  if (ordersLeft > TAKTIK_V2_CONFIG.midOrdersLeft) return TAKTIK_V2_CONFIG.midReserve;
  return TAKTIK_V2_CONFIG.lateReserve;
}

function taktikV2StrategyBid(state) {
  const { order, capacityLeft, ordersLeft } = state;
  const margin = orderMargin(order);

  if (margin < TAKTIK_V2_CONFIG.minMargin) return null;

  const reserve = taktikV2ReserveFor(ordersLeft);
  if (capacityLeft - order.size < reserve && margin < TAKTIK_V2_CONFIG.overrideReserveMargin) {
    return null;
  }

  const marginPerUnit = margin / order.size;
  let share = TAKTIK_V2_CONFIG.lowUnitShare;
  if (marginPerUnit >= TAKTIK_V2_CONFIG.highUnitMargin) share = TAKTIK_V2_CONFIG.highUnitShare;
  else if (marginPerUnit >= TAKTIK_V2_CONFIG.midUnitMargin) share = TAKTIK_V2_CONFIG.midUnitShare;

  const markup = Math.max(TAKTIK_V2_CONFIG.minMarkup, Math.round(margin * share));
  return finalizeBid(state, order.cost + markup);
}

// Draw order is part of the replay contract:
//   1. Pass roll against `passProbability` (early exit avoids the second draw).
//   2. Offset roll uniformly over `[1, span]` when `span >= minSpan`.
function zufallFixStrategyBid(state) {
  const { order, random } = state;
  if (random() < ZUFALL_CONFIG.passProbability) return null;

  const span = orderMargin(order);
  if (span < ZUFALL_CONFIG.minSpan) return null;

  const offset = 1 + Math.floor(random() * span);
  return finalizeBid(state, order.cost + offset);
}

export const sprintBot = defineBot(
  {
    id: 'sprint',
    name: 'Sprint',
    tagline: 'Volume: bids cost + 3, fills capacity fast',
    color: '#2dd4bf',
  },
  sprintShareBid,
);

export const margeBot = defineBot(
  {
    id: 'marge',
    name: 'Marge',
    tagline: 'Margin: only fat ceilings, asks near the top',
    color: '#f59e0b',
  },
  margeStrategyBid,
);

export const taktikV1Bot = defineBot(
  {
    id: 'taktik-v1',
    name: 'Taktik v1',
    tagline: 'Adaptive: paces capacity over orders left',
    color: '#38bdf8',
  },
  taktikV1StrategyBid,
);

export const taktikV2Bot = defineBot(
  {
    id: 'taktik-v2',
    name: 'Taktik v2',
    tagline: 'Margin per unit, holds a capacity reserve',
    color: '#a78bfa',
  },
  taktikV2StrategyBid,
);

export const zufallFixBot = defineBot(
  {
    id: 'zufall-fix',
    name: 'Zufall-fix',
    tagline: 'Seeded random bid between cost and ceiling',
    color: '#fb7185',
  },
  zufallFixStrategyBid,
);

export const BOTS = [sprintBot, margeBot, taktikV1Bot, taktikV2Bot, zufallFixBot];

export function botById(id) {
  return BOTS.find((bot) => bot.id === id) || BOTS[0];
}
