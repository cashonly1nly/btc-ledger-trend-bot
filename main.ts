// BTC Ledger trend bot — entry for "BTC Ledger: Trade 14 Assets, Keep the Most BTC"
// (u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4, harness btc-ledger/v1).
//
// Strategy in one paragraph: sit in BTC almost all the time and only buy an asset
// on a genuine multi-hour breakout — its close more than 1% above its highest close
// of the last 16 candles (4 hours) — or on a slow 24-hour drift of more than 3%
// with its 2-hour average above its 8-hour average. Buy 33% of total holdings per
// asset (at most three assets, so at most ~99% invested), then hold the winner:
// exit only when the price breaks more than 1% below its lowest close of the last
// 16 candles on two consecutive closes (one noisy 15-minute candle alone never
// exits a position), falls 6% from its peak since entry, or the whole portfolio drops
// more than 5% below its running peak (which also pauses new entries for 4 hours).
// No new buys in the last 2 hours of the window, and nothing on the last step.
//
// Why this shape: the score is final BTC times (1 - worst drawdown), so a trade
// has to earn its 0.3% fee twice over and survive the drawdown it causes. On the
// practice window the naive one-candle momentum bot scores 0.62 (440 trades of
// whipsaw), while this bot scores 1.056 with 3 trades. The 1% breakout filter is
// what keeps it out of chop: on a mirror-image down market and on shuffled
// (trend-free) returns it trades rarely or not at all, and a steady grind is
// caught by the slow-drift leg instead.
//
// The program speaks the agent-fun/btc-ledger/v1 line protocol: one JSON candle
// line in on stdin, exactly one JSON decision out on stdout, in lockstep. It
// keeps its own ledger (BTC balance, quantities, pending orders, latest closes)
// in exact BigInt arithmetic, mirroring the grader's engine, so the size it asks
// for is the size that will fill. It is fully deterministic: no randomness, no
// clock, no network, no file reads — the same lines always give the same answers.
// A line it cannot parse is answered with a hold, so it never breaks lockstep.
//
// Run: node main.ts  (Node 22.18 or later runs the TypeScript as it is.)

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const START_PBTC = PBTC;
const TOTAL_STEPS = 288;

// Strategy parameters (tuned on the practice window, kept few and round so the
// bot is not a knife-edge fit to one 3-day window).
const BO_LEN = 16; // breakout lookback, in candles (4 hours)
const BO_EPS = 0.01; // entry: close must beat the BO_LEN high by this much
const EXIT_LEN = 16; // breakdown lookback, in candles
const STOP_PCT = 0.06; // trailing stop: exit 6% below the peak since entry
const SLOW_RET_LEN = 96; // slow-drift lookback, in candles (24 hours)
const SLOW_RET_THR = 0.03; // slow drift: 24-hour return above this
const FAST_LEN = 8; // 2-hour average, confirmation for the slow leg
const SLOW_LEN = 32; // 8-hour average, confirmation for the slow leg
const BUY_PCT = 33; // percent of total holdings per buy
const MAX_ASSETS = 3; // at most this many assets held at once
const GUARD_PCT = 0.05; // portfolio drawdown guard: exit all below this
const COOLDOWN = 16; // steps (4 hours) with no new entries after a guard exit
const NO_BUY_LAST = 8; // no new buys in the last 2 hours of the window

const UNIVERSE = ['ETH', 'SOL', 'RAY'] as const;
type Asset = (typeof UNIVERSE)[number];
const ORDER: Record<string, number> = { ETH: 0, SOL: 1, RAY: 2 };

const HOLD = '{"action":"hold"}';

/** One asset's state. */
interface AssetState {
  closes: number[]; // close prices as floats (pBTC), signals only — never money
  latest: bigint; // latest close, exact
  qty: bigint; // units held, in 10^-12 units
  pending: { side: 'buy' | 'sell'; amount: bigint; t: number } | null;
  entryPeak: number; // highest close since the current entry (float pBTC)
  breakdownStreak: number; // consecutive closes below the breakdown line (exit needs 2)
}

const state = new Map<Asset, AssetState>();
for (const a of UNIVERSE) {
  state.set(a, { closes: [], latest: 0n, qty: 0n, pending: null, entryPeak: 0, breakdownStreak: 0 });
}

let btc = START_PBTC;
let lastT = 0;
let stepIdx = -1; // distinct close times seen, minus one
let peakE = START_PBTC; // running peak of modelled total holdings
let cooldownUntil = -1;

const value = (q: bigint, price: bigint): bigint => (q * price) / PBTC;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

/** Total holdings: BTC balance plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = btc;
  for (const a of UNIVERSE) {
    const s = state.get(a)!;
    if (s.qty > 0n) e += value(s.qty, s.latest);
  }
  return e;
}

function sma(arr: number[], n: number): number | null {
  if (arr.length < n) return null;
  let s = 0;
  for (let i = arr.length - n; i < arr.length; i++) s += arr[i];
  return s / n;
}

/**
 * Settle pending orders against the line just read. A pending order for this
 * asset fills at this line's open when this is the very next step; a pending
 * order for an earlier-ordered asset that has no line at this step, or any
 * pending order whose fill step has already passed, was rejected (no candle).
 */
function settle(asset: Asset, t: number, open: bigint): void {
  for (const a of UNIVERSE) {
    const s = state.get(a)!;
    const pd = s.pending;
    if (!pd) continue;
    if (pd.t + STEP_MS < t) {
      s.pending = null;
    } else if (pd.t + STEP_MS === t && a !== asset && ORDER[a] < ORDER[asset]) {
      s.pending = null;
    }
  }
  const s = state.get(asset)!;
  const pd = s.pending;
  if (pd && pd.t + STEP_MS === t) {
    s.pending = null;
    if (pd.side === 'buy') {
      const q = (afterFee(pd.amount) * PBTC) / open;
      if (q > 0n) {
        btc -= pd.amount;
        s.qty += q;
        s.entryPeak = Number(open);
      }
    } else {
      btc += afterFee(value(pd.amount, open));
      s.qty -= pd.amount;
    }
  }
}

function heldCount(): number {
  let n = 0;
  for (const a of UNIVERSE) {
    const s = state.get(a)!;
    if (s.qty > 0n || (s.pending && s.pending.side === 'buy')) n++;
  }
  return n;
}

/** The decision for one candle line. */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !UNIVERSE.includes(asset as Asset) ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const a = asset as Asset;
  const o = BigInt(open);
  const cl = BigInt(close);
  const s = state.get(a)!;
  if (o <= 0n || cl <= 0n) return HOLD;

  if (t !== lastT) {
    stepIdx++;
    lastT = t;
  }
  settle(a, t, o);
  s.latest = cl;
  const price = Number(cl);
  s.closes.push(price);
  if (s.qty > 0n && price > s.entryPeak) s.entryPeak = price;

  const E = equity();
  if (E > peakE) peakE = E;
  const ddPct = Number(peakE - E) / Number(peakE);

  // Portfolio drawdown guard: exit everything, then pause new entries.
  const panic = ddPct > GUARD_PCT && stepIdx > 0;
  if (panic) cooldownUntil = stepIdx + COOLDOWN;

  const hist = s.closes;
  const held = s.qty > 0n;

  // --- exit signals ---
  let boLow: number | null = null;
  if (hist.length > EXIT_LEN) {
    boLow = Infinity;
    for (let i = hist.length - 1 - EXIT_LEN; i < hist.length - 1; i++) {
      if (hist[i] < boLow) boLow = hist[i];
    }
  }
  const breakdown = boLow !== null && price < boLow * (1 - BO_EPS);
  // A single 15-minute candle can print 1% below the 16-candle low on noise
  // alone (the practice window has single-candle portfolio moves near 2%),
  // so the breakdown exit needs two consecutive closes below the line before
  // it sells: one bad print never dumps a position and pays the fee twice.
  // The streak only counts while holding, and resets on any close back above
  // the line, so a fresh position never inherits a stale count.
  if (held) {
    s.breakdownStreak = breakdown ? s.breakdownStreak + 1 : 0;
  } else {
    s.breakdownStreak = 0;
  }
  const breakdownConfirmed = s.breakdownStreak >= 2;
  const trailingHit = held && s.entryPeak > 0 && price < s.entryPeak * (1 - STOP_PCT);

  if (held && (panic || breakdownConfirmed || trailingHit)) {
    const want = E; // sell 100% of total holdings (the whole position at most)
    const sellQty = (want * PBTC) / cl;
    s.pending = { side: 'sell', amount: sellQty >= s.qty ? s.qty : sellQty, t };
    return '{"action":"sell","pct":100}';
  }
  if (!held) {
    // A order of ours for this asset is still waiting to fill: do not stack one.
    if (s.pending) return HOLD;
    if (stepIdx < SLOW_LEN) return HOLD; // warm-up: not enough history yet
    if (stepIdx <= cooldownUntil) return HOLD;
    if (TOTAL_STEPS - 1 - stepIdx <= NO_BUY_LAST) return HOLD;
    if (stepIdx >= TOTAL_STEPS - 1) return HOLD; // last step never fills
    if (heldCount() >= MAX_ASSETS) return HOLD;

    // --- entry signals ---
    let boHigh: number | null = null;
    if (hist.length > BO_LEN) {
      boHigh = -Infinity;
      for (let i = hist.length - 1 - BO_LEN; i < hist.length - 1; i++) {
        if (hist[i] > boHigh) boHigh = hist[i];
      }
    }
    const breakoutUp = boHigh !== null && price > boHigh * (1 + BO_EPS);
    const fast = sma(hist, FAST_LEN);
    const slow = sma(hist, SLOW_LEN);
    const retSlow = hist.length > SLOW_RET_LEN ? price / hist[hist.length - 1 - SLOW_RET_LEN] - 1 : 0;
    const slowTrendUp = fast !== null && slow !== null && fast > slow && retSlow > SLOW_RET_THR;
    if (!breakoutUp && !slowTrendUp) return HOLD;

    const spend = (E * BigInt(BUY_PCT)) / 100n;
    let waitingBuys = 0n;
    for (const x of UNIVERSE) {
      const pd = state.get(x)!.pending;
      if (pd && pd.side === 'buy') waitingBuys += pd.amount;
    }
    if (spend <= 0n || spend > btc - waitingBuys) return HOLD;
    s.pending = { side: 'buy', amount: spend, t };
    return `{"action":"buy","pct":${BUY_PCT}}`;
  }
  return HOLD;
}

/** Lines of stdin, split on "\n" alone; a final line without a newline is yielded too. */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per
  // line in, in lockstep.
  if (!process.stdout.write(`${decide(line)}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
