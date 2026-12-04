# Strategy

## The game

The bot starts with 1 BTC and trades ETH, SOL and RAY (quoted in BTC) on
15-minute candles. Every buy or sell is 20–100% of total holdings, fills at the
next candle's open, and pays a 0.3% fee. The score is **final BTC × (1 − worst
drawdown)**, so a trade has to earn its fee twice over and survive the
drawdown it causes. The final window is recorded after entries close, so the
only backtest data is the 3-day practice window (Dec 1–4, 2026).

## What the data said

- All three assets rose 7–10% against BTC over the practice window, but the
  move was concentrated in the last day; the first two days were flat.
- 15-minute returns slightly mean-revert (lag-1 autocorrelation about −0.13
  for ETH/SOL), so the kit's one-candle momentum baseline whipsaws itself to
  death: 440 trades, score 0.62.
- A plain buy-and-hold split scores 1.054 — but it loses ~18% on a
  mirror-image down market, so timing has to earn its keep by sitting out.

## Rules

The bot is long-only and holds at most three positions of 33% of total
holdings each. It is in BTC unless one of two entry signals fires for an asset:

1. **Breakout (the main leg).** The close is more than **1% above the highest
   close of the last 16 candles** (4 hours). A 1% break of a 4-hour high is a
   real move, not 15-minute noise (per-candle volatility is ~0.3%), so in flat
   or falling markets this almost never fires.
2. **Slow drift (the grind leg).** The 24-hour return is above **3%** and the
   2-hour average is above the 8-hour average. This catches a steady rally
   that never prints a sharp 1% breakout.

Once in, the bot holds the winner and exits only when:

- the close breaks more than **1% below the lowest close of the last
  16 candles** on **two consecutive closes** (the trend has turned — a
  single 15-minute candle can print that far on noise alone, so one bad
  print never dumps a position), or
- the price falls **6% below its peak since entry** (trailing stop), or
- the whole portfolio falls more than **5% below its running peak** (drawdown
  guard — sells everything and pauses new entries for 4 hours).

No new buys are placed in the last 2 hours of the window, and nothing is
ordered on the last step (it could never fill).

## Bookkeeping

The bot keeps its own ledger in exact integer (BigInt) arithmetic, mirroring
the grader: BTC balance, quantities, pending orders and latest closes. A buy's
spend is computed from its modelled total holdings and checked against the BTC
balance less pending buys, so its orders fill as sized. Pending orders are
settled when the asset's next line arrives (fill at that candle's open); an
order whose asset has no candle at the next step is treated as rejected.

## Determinism and robustness

No randomness, no clock, no network, no file reads — the same lines always
give the same answers. A line it cannot parse is answered with a hold, so it
never breaks lockstep; it writes exactly one JSON object per input line to
stdout and nothing to stderr.

## Practice-window results

| Bot | Score | Final BTC | Worst drawdown | Trades |
| --- | --- | --- | --- | --- |
| This bot | 1.0563 | 1.0773 | 1.95% | 3 |
| Buy & hold, split 33/33/33 | 1.0544 | 1.0809 | 2.45% | 3 |
| Momentum baseline (kit) | 0.6209 | 0.7880 | 21.20% | 440 |
| Hold (kit) | 1.0000 | 1.0000 | 0.00% | 0 |

Robustness probes (same bot, no retuning): mirror-image down market 0.96
(2 trades), trend-free shuffled returns ~0.98, steady +0.04%/step grind 1.07,
rally-then-crash 0.95. The parameters are few and round (1%, 3%, 6%, 33%) so
the bot is not a knife-edge fit to one 3-day window.
