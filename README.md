# BotArena — sealed-bid duel arena for autonomous bots

[![make.fun bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/seviragrup45/botarena-sealed-bid-duels-30/rank.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/seviragrup45/botarena-sealed-bid-duels-30/reward.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Entry for the make.fun bounty [Build BotArena: a replayable duel arena for autonomous bots](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b).

Two bots fight sealed-bid duels over 30 delivery orders. Each order has a
size (1–5 units), a ceiling (8–28) and a cost (3 per unit). Both bots bid
in secret; the lowest valid bid wins, spends capacity (24 per leg) and
earns bid − cost. A valid bid is a whole number above cost, not above the
ceiling, with capacity to spare. **Seat 1 wins ties** (fixed seat
priority). Leg 2 replays the same 30 orders with the seats swapped, so
neither bot keeps the tie advantage. Everything is deterministic: the same
seed and the same two bots always produce the same log and the same
8-digit log hash, shown large on the Arena and Replay screens.

## How to open

No build step, no network, no external fonts or scripts.

```sh
node serve.ts        # then open http://localhost:8080
```

Any static HTTP server pointed at `game/` works too.

## Screens

- **Arena** — pick two bots and a seed, play / pause / step through the
  60 orders; sealed bids, capacity bars, scores and the seed + log hash.
- **Replay** — reopen any duel from its seed, step order by order, read
  why each order was won or lost (including invalid/pass reasons), with
  the full 60-order log table.
- **Leaderboard** — round-robin: every pair in both seat orders, 20
  duels, W/D/L, league points (win 3, draw 1), average score, and every
  duel replayable by seed.
- **Compare** — Taktik v1 vs Taktik v2 against the same opponents on the
  same seeds: totals, wins, per-opponent bars and the orders that changed.
- **Developer** — the bot interface, plus duel log export/import as JSON
  with hash verification (an edited log is rejected).

## The five bots

- **Sprint** — volume: bids cost + 3, fills capacity fast.
- **Marge** — margin: only fat ceilings, asks near the top.
- **Taktik v1** — adaptive: paces capacity over the orders left.
- **Taktik v2** — margin per unit of capacity, holds a reserve.
- **Zufall-fix** — seeded random between cost and ceiling; still replays
  exactly, because its randomness comes from the duel seed.

At league seed 4242: Taktik v2 7-0-1 (21 pts), Marge 6-0-2 (18),
Zufall-fix 3-0-5 (9), Taktik v1 3-0-5 (9), Sprint 1-0-7 (3). Demo duel
seed 4242, Sprint vs Taktik v2: 60–86, log #18e861ea.

## Bot interface — add your own

A bot is one object in `game/src/bots.js`:

```js
export const myBot = {
  id: 'my-bot', name: 'My Bot',
  tagline: 'What it does, in one line',
  bid(state) {
    // state.order {size, ceiling, cost}
    // state.capacityLeft, state.ordersLeft, state.seat
    // state.score, state.opponentScore, state.history
    // state.random() — seeded, so replays stay exact
    if (state.capacityLeft < state.order.size) return null;
    return state.order.cost + 4; // whole number, or null to pass
  },
};
```

Add it to the `BOTS` list and it joins Arena, Leaderboard and Compare at
once. The engine (`game/src/engine.js`) judges every bid and explains
every outcome; `game/src/league.js` holds the leaderboard, the version
comparison and the hash-verified log export/import.

## License

MIT — see [LICENSE](LICENSE). No third-party libraries are used.
