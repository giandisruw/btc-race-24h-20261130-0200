// Two-Hour Drift Rider — a long-only cbBTC momentum bot for the 24-hour race.
//
// Idea (measured on the kit's frozen 24h dev window, 1,440 one-minute bars):
//   * 1-minute cbBTC moves are tiny (stdev ~6.8 bps) while a full-size round
//     trip costs ~26-42 bps in fee + slippage + pool impact, so frequent
//     trading and fast trend signals lose money here (30-min momentum at
//     +-15 bp loses $25.41, 60-min at +-30 bp loses $21.99, mean reversion
//     loses $10-58 across lookbacks). The dev window itself barely drifts
//     (+15.3 bps over 24h), so plain buy-and-hold loses $2.77 on dev.
//   * What does work is slow momentum: the window's big moves come as
//     sustained multi-hour drifts (Q3 rallies +241 bps, Q2 falls -127 bps),
//     and trailing 120-minute returns show persistence (120m returns are
//     positive 61% of the time, 240m 65%). A 120-minute return above +30 bp
//     buys, below -30 bp sells, with hysteresis so the bot does not flip on
//     noise. The parameter plateau is wide: N=105-120, entry +25..+40 bp,
//     exit -20..-40 bp all score +$18-19 on dev, so the edge is not a
//     knife-edge fit to one threshold.
//   * Buys are sliced at $200 per bar (five bars to full size): a $200 buy
//     moves its own price only ~3 bps against the ~$653k median pool depth,
//     versus ~15 bps for a single $1,000 buy. Exits are sliced at $500 per
//     bar (two bars to flat): a $500 sell moves its own price ~8 bps versus
//     ~15 bps for a $1,000 sell, and the 1-bar delay costs ~nothing because
//     momentum persists a bar or two. Slicing the exits lifted dev PnL from
//     +$19.31 (v1, single-order exits) to +$20.77 (v2).
//   * No randomness, no clock, no network: every decision is a pure function
//     of the closes the harness has sent, so two runs are byte-identical.
//
// Dev-window result (kit grader, --driver process, final v2): net PnL
// +$20.77, 15 trades, max drawdown 1.01%, fees $1.61, Sharpe +0.028.
// Backtest (own Python replay of the kit's fill model) predicted +$20.78.
// Only two round trips: enter bar 319, exit bars 606-607 (~flat), enter bar
// 822, exit bars 1348-1349 (rode the Q3 rally from ~$58,867 to ~$60,305).
// Equity by quarter-end: $996.94 / $997.34 / $1,014.93 / $1,020.77 — the
// profit comes from the second half, the first half is near-flat because
// the bot sits out the Q2 slide. Guardrails met: 15 trades (>= 1),
// max drawdown 1.01% (<= 25%).

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** Trailing-return lookback, in bars (2 hours). */
const LOOKBACK = 120;
/** Enter when the trailing 120-min log return exceeds this (30 bp). */
const ENTER_BPS = 30;
/** Exit when it falls below this (-30 bp). */
const EXIT_BPS = -30;
/** At most this much cash per buy order, so the entry is sliced. */
const SLICE_NOTIONAL = 200_000_000n; // $200.00 in quote units
/** At most this much value per sell order, so exits are sliced in two. A
    $500 sell moves its own price ~8 bps versus ~15 bps for a $1,000 sell;
    backtest: slicing exits at $500 lifts dev PnL +$19.31 -> +$20.78 (the
    1-bar exit delay costs ~nothing — momentum persists a bar or two). */
const SELL_SLICE_NOTIONAL = 500_000_000n; // $500.00 in quote units
/** Minimum buy notional the replay accepts ($1). */
const MIN_NOTIONAL = 1_000_000n; // $1.00 in quote units
/** 1% past the close the order was decided on; the largest open-vs-prev-close
    gap on dev is 25.7 bp, so fills (gap + slip + impact) stay well inside. */
const MAX_SLIPPAGE_BPS = 100;

const closes: number[] = [];
let inPosition = false;

/** Trailing LOOKBACK-bar log return in basis points, or null before enough bars. */
function trailingReturnBps(): number | null {
  const n = closes.length;
  if (n <= LOOKBACK) return null;
  return 10_000 * Math.log(closes[n - 1] / closes[n - 1 - LOOKBACK]);
}

/** Quantity of the symbol worth `notional` quote units at `price` (raw units). */
function qtyForNotional(state: BarsState, symbol: string, notional: bigint, price: bigint): bigint {
  const s = state.symbols.get(symbol);
  if (s === undefined) return 0n;
  const scale = 10n ** BigInt(s.qty_scale + s.price_scale);
  const quote = 10n ** BigInt(state.hello.capital.quote_scale);
  return (notional * scale) / (price * quote);
}

await runBars({
  onBatch(state, batch) {
    const close = state.close(SYMBOL);
    if (close !== null && close > 0n) closes.push(Number(close));
    if (state.warmingUp) return [];

    // 1) Update the hysteresis state from the trailing 120-minute return.
    const r = trailingReturnBps();
    if (r !== null) {
      if (!inPosition && r > ENTER_BPS) inPosition = true;
      else if (inPosition && r < EXIT_BPS) inPosition = false;
    }

    // 2) Move toward the target weight: sliced buys in, sliced sells out.
    const held = state.positions.get(SYMBOL);
    const heldValue = held === undefined ? 0n : state.value(SYMBOL, held.qty);
    const equity = state.equity > 0n ? state.equity : 1n;
    if (inPosition) {
      if (heldValue >= equity) return [];
      const room = equity - heldValue;
      const spend = state.cash < SLICE_NOTIONAL ? state.cash : SLICE_NOTIONAL;
      const notional = spend < room ? spend : room;
      if (notional >= MIN_NOTIONAL) {
        const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      }
      return [];
    }
    if (held !== undefined && held.qty > 0n && close !== null && close > 0n) {
      // Sell at most $500 of value per bar; sell everything when what is
      // left after this slice would be below the $1 minimum notional.
      const sliceQty = qtyForNotional(state, SYMBOL, SELL_SLICE_NOTIONAL, close);
      const qty = sliceQty >= held.qty ? held.qty : sliceQty;
      const rest = state.value(SYMBOL, held.qty - qty);
      const sellQty = rest < MIN_NOTIONAL ? held.qty : qty;
      if (sellQty > 0n) {
        const order: SellInput = { side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      }
    }
    return [];
  },
});
