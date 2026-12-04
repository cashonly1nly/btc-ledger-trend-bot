[![Bounty](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) [![Rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/cashonly1nly/btc-ledger-trend-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) [![Reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/cashonly1nly/btc-ledger-trend-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger trend bot

Entry for [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) ($50, make.fun).

A deterministic Node 22 bot (standard library only, one file: `main.ts`) that trades ETH, SOL and RAY against BTC on 15-minute candles. It sits in BTC almost all the time and only buys on a genuine multi-hour breakout — a close more than 1% above the highest close of the last 16 candles — or on a slow 24-hour drift of more than 3% with the 2-hour average above the 8-hour average. It buys 33% of total holdings per asset (at most three assets), then holds the winner, exiting only on a breakdown below the 16-candle low, a 6% trailing stop, or a 5% portfolio drawdown guard. See [STRATEGY.md](STRATEGY.md) for the full description.

## Practice-window result

On the kit's practice window (Dec 1–4, 2026, 288 steps):

| Bot | Score | Final BTC | Worst drawdown | Trades |
| --- | --- | --- | --- | --- |
| This bot | **1.0563** | 1.0773 | 1.95% | 3 |
| Buy & hold, split 33/33/33 | 1.0544 | 1.0809 | 2.45% | 3 |
| Momentum baseline (kit) | 0.6209 | 0.7880 | 21.20% | 440 |
| Hold (kit) | 1.0000 | 1.0000 | 0.00% | 0 |

The 1% breakout filter is what keeps it out of chop: on a mirror-image down market it scores 0.96 with 2 trades, and on trend-free shuffled returns it roughly breaks even — while a steady grind is caught by the slow-drift leg (1.0701).

## Run

```sh
node main.ts   # reads candle lines on stdin, answers one decision per line on stdout
```

No dependencies, no network, no configuration. See `STRATEGY.md` for how it decides.
