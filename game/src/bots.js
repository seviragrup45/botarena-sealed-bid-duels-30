// The five built-in BotArena bots. A bot is an object with id, name,
// tagline and bid(state) returning a whole-number bid or null to pass.
// state carries only what a bot may see: the current order, its seat,
// capacity and score, orders left, past rows of this leg, and a seeded
// random() so even a random bot replays exactly from the duel seed.

function clampBid(state, wanted) {
  const { order, capacityLeft } = state;
  if (capacityLeft < order.size) return null;
  const bid = Math.round(wanted);
  if (bid <= order.cost || bid > order.ceiling) return null;
  return bid;
}

// Sprint: volume first. Bids just above cost to win almost everything
// until its 24 capacity runs out.
export const sprintBot = {
  id: 'sprint',
  name: 'Sprint',
  tagline: 'Volume: bids cost + 3, fills capacity fast',
  color: '#2dd4bf',
  bid(state) {
    return clampBid(state, state.order.cost + 3);
  },
};

// Marge: margin first. Only bids when the ceiling leaves a fat margin,
// and then asks for most of it.
export const margeBot = {
  id: 'marge',
  name: 'Marge',
  tagline: 'Margin: only fat ceilings, asks near the top',
  color: '#f59e0b',
  bid(state) {
    const { order } = state;
    const margin = order.ceiling - order.cost;
    if (margin < 7) return null;
    return clampBid(state, order.cost + Math.ceil(margin * 0.38));
  },
};

// Taktik v1: adaptive. Spends capacity evenly across the orders left:
// generous early when capacity is plentiful, picky when it runs low.
export const taktikV1Bot = {
  id: 'taktik-v1',
  name: 'Taktik v1',
  tagline: 'Adaptive: paces capacity over orders left',
  color: '#38bdf8',
  bid(state) {
    const { order, capacityLeft, ordersLeft } = state;
    const pace = capacityLeft / Math.max(1, ordersLeft);
    const margin = order.ceiling - order.cost;
    if (margin < 3) return null;
    if (pace < 0.55 && margin < 8) return null;
    const share = pace > 1.1 ? 0.20 : pace > 0.8 ? 0.28 : 0.36;
    return clampBid(state, order.cost + Math.max(2, Math.round(margin * share)));
  },
};

// Taktik v2: margin per unit of capacity, with a reserve. Ranks each
// order by points earned per capacity spent and keeps capacity back
// for better orders later in the leg.
export const taktikV2Bot = {
  id: 'taktik-v2',
  name: 'Taktik v2',
  tagline: 'Margin per unit, holds a capacity reserve',
  color: '#a78bfa',
  bid(state) {
    const { order, capacityLeft, ordersLeft } = state;
    const margin = order.ceiling - order.cost;
    if (margin < 4) return null;
    const reserve = ordersLeft > 18 ? 5 : ordersLeft > 9 ? 2 : 0;
    if (capacityLeft - order.size < reserve && margin < 10) return null;
    const perUnit = margin / order.size;
    const share = perUnit >= 4 ? 0.40 : perUnit >= 2.6 ? 0.46 : 0.52;
    return clampBid(state, order.cost + Math.max(2, Math.round(margin * share)));
  },
};

// Zufall-fix: seeded random. Picks a random point between cost and
// ceiling from state.random, so the duel still replays exactly.
export const zufallFixBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  tagline: 'Seeded random bid between cost and ceiling',
  color: '#fb7185',
  bid(state) {
    const { order, random } = state;
    if (random() < 0.18) return null;
    const span = order.ceiling - order.cost;
    if (span < 2) return null;
    return clampBid(state, order.cost + 1 + Math.floor(random() * span));
  },
};

export const BOTS = [sprintBot, margeBot, taktikV1Bot, taktikV2Bot, zufallFixBot];

export function botById(id) {
  return BOTS.find((bot) => bot.id === id) || BOTS[0];
}
