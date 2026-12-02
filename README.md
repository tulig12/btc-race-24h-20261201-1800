# Onward Horizon 24h — BTC trend rider

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/tulig12/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/tulig12/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)

A Coinbase Wrapped BTC (cbBTC) trend rider for the make.fun 24-hour live race.
It waits in cash through chop, rides a confirmed trend while it lasts, and
steps aside the moment the trend breaks. One good multi-hour trend is worth
far more than twenty small scalps, because every round trip pays ~26 bps.

- **Entry:** EMA(12) above EMA(18) with clear separation, a strong close
  (close in the top third of its bar), and recent bars actually moving
  (ATR above its own median). Flat tape means no trade.
- **Exit:** 0.8% trailing stop from the highest close since entry, 1.0%
  hard stop from the entry price, and a 240-bar time stop for positions
  that have not made money. Full-size positions (100% of equity).
- **Deterministic:** no wall clock, no randomness, no environment — every
  decision comes from the bars received.

## Local grade

From the competition kit directory:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/this/repo --driver process
```

## License

MIT — see [LICENSE](LICENSE).
