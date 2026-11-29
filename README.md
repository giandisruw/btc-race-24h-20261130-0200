[![BTC race 24h](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![Rank](https://make.fun/badge/btc-race-24h-20261130-0200/giandisruw/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![Reward](https://make.fun/badge/btc-race-24h-20261130-0200/giandisruw/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

# Two-Hour Drift Rider — BTC race on 1-minute bars

A long-only cbBTC momentum bot for
[btc-race-24h-20261130-0200](https://make.fun/bounty/btc-race-24h-20261130-0200):
race a trading bot live for 24 hours on 1-minute bars, starting from $1,000 USDC.

## Strategy

Measured first, then built. On the kit's frozen 24-hour dev window (1,440
one-minute bars) 1-minute cbBTC moves are tiny (standard deviation ~6.8 bps)
while a full-size round trip costs ~26–42 bps in fee (4 bps) + slippage
(2 bps) + constant-product pool impact, so frequent trading and fast trend
signals lose money: 30-min momentum at ±15 bp loses $25.41, 60-min momentum
at ±30 bp loses $21.99, mean reversion loses $10–58 across lookbacks, and
plain buy-and-hold loses $2.77 (the window itself only drifts +15.3 bps over
24h). The EMA-cross house baseline loses $91.37 on the sibling 4h kit's dev
window.

What works is slow momentum: the window's big moves come as sustained
multi-hour drifts (Q3 rallies +241 bps, Q2 falls −127 bps), and trailing
120-minute returns show persistence (positive 61% of the time; 240-minute
returns 65%). The bot:

1. **Enters** when the trailing 120-minute log return exceeds +30 bp.
2. **Exits** when it falls below −30 bp (hysteresis, so it does not flip on
   noise). The parameter plateau is wide — lookback 105–120 bars, entry
   +25..+40 bp, exit −20..−40 bp all score +$18–19 on dev — so the edge is
   not a knife-edge fit to one threshold.
3. **Slices the entry** at $200 per bar (five bars to full size): a $200 buy
   moves its own price only ~3 bps against the ~$653k median pool depth,
   versus ~15 bps for a single $1,000 buy.
4. **Slices the exit** at $500 per bar (two bars to flat): a $500 sell moves
   its own price ~8 bps versus ~15 bps for a $1,000 sell, and the 1-bar
   delay costs ~nothing because momentum persists a bar or two. Slicing the
   exits lifted dev PnL from +$19.31 (v1, single-order exits) to +$20.77
   (v2). Trailing stops and take-profit halves were tested and rejected —
   they cut dev PnL to −$3.94/+$13.06 and +$9.87–$10.92 respectively.

No indicators beyond the trailing return, no randomness, no wall clock, no
network: every decision is a pure function of the closes the harness has
sent. Two runs on the same data produce byte-identical action logs.

## Dev-window results (kit grader, `--driver process`)

| Entry | Net PnL | Trades | Max drawdown | Fees | Sharpe |
|---|---:|---:|---:|---:|---:|
| **Two-Hour Drift Rider v2 (this entry)** | **+$20.77** | **15** | **1.01%** | **$1.61** | **+0.028** |
| v1 (single-order exits) | +$19.31 | 12 | 1.08% | $1.61 | +0.026 |
| buy-and-hold baseline | −$2.77 | 1 | 2.78% | $0.80 | −0.002 |

Only two round trips on dev: enter bar 319, exit bars 606–607 (~flat), enter
bar 822, exit bars 1348–1349 (rode the Q3 rally from ~$58,867 to ~$60,305).
Equity by quarter-end: $996.94 / $997.34 / $1,014.93 / $1,020.77 — the profit
comes from the second half; the first half is near-flat because the bot sits
out the Q2 slide. Net PnL at 2x fees is still +$19.14. Guardrails met:
15 trades (≥ 1), max drawdown 1.01% (≤ 25%).

Honest limit: the dev profit is concentrated in one sustained rally (the Q3
move). The strategy is a genuine momentum rule with a wide stable parameter
plateau, not a curve-fit to a single bar — but on an unseen 24h window with
no comparable multi-hour drift it would trade little and score near $0.

## How to run / grade locally

```sh
# From the unpacked kit directory:
node cli/makefun.mjs grade-local --kit . --bot /path/to/this/repo --driver process --json
```

The bot is a single Node 22 entrypoint, `main.ts` (erasable TypeScript only),
plus the kit's SDK shim copied byte-for-byte into `vendor/makefun-bars.ts`.
It uses only the Node standard library and the vendored shim; a local grade
takes ~10 seconds per run, far inside the 1,800 s think budget.

## Layout

- `main.ts` — the bot (protocol `agent-fun/bars-replay/v1` via the shim).
- `vendor/makefun-bars.ts` — byte-for-byte copy of the kit's `sdk/makefun-bars.ts`.
- `LICENSE` — MIT.

## Referral

Built for make.fun — referral code `0txwmf1m`.
