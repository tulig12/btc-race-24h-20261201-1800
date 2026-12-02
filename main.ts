// Onward Horizon 24h — penunggang tren cbBTC: menunggu dalam cash melewati chop,
// menunggangi tren yang terkonfirmasi selama tren itu bertahan, dan minggir begitu
// tren itu patah. Satu tren multi-jam yang bagus jauh lebih berharga daripada dua
// puluh scalp kecil, karena setiap round trip membayar ~26 bps.
//
// Entry: EMA(12) di atas EMA(18) dengan jarak yang jelas, close yang kuat
// (close di sepertiga atas bar-nya), dan bar-bar terakhir benar-benar bergerak
// (ATR di atas median true range-nya sendiri). Tape yang datar berarti tidak
// ada trade, bagaimana pun rata-ratanya melintas.
// Exit: trailing stop 0,8% dari close tertinggi sejak entry (tren diberi ruang
// berlari), stop keras 1,0% dari harga entry, dan time stop 240 bar untuk
// posisi yang belum menghasilkan uang. Posisi penuh (100% ekuitas) per trade,
// karena dampak harga satu trade $1.000 hanya ~7-10 bps sementara setiap trade
// yang menang harus menangkap gerakan jauh lebih besar dari biaya round trip.
//
// Deterministik: tidak ada jam dinding, tidak ada Math.random, tidak ada
// environment — semua keputusan dari bar yang diterima dan hello.seed saja.
import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const EMA_FAST = 12;
const EMA_SLOW = 18;
const TRAIL_PCT = 0.008;
const HARD_STOP_PCT = 0.01;
const TIME_STOP_BARS = 240;
const MIN_SEP = 0.0003;
const MAX_SLIP_BPS = 100;
const COOLDOWN_BARS = 5;
const MIN_BUY_UNITS = 100_000_000n; // $100, dalam micro-USDC
const HISTORY_BARS = 24; // bar yang harus terlihat sebelum entry pertama

let priceScale = 5;
let barsSeen = 0;
let emaFast = 0;
let emaSlow = 0;
let trHist: number[] = [];
let entryPx: number | null = null;
let entryBarSeen = 0;
let peak = 0;
let coolUntil = -1;
let pendingBuyId: string | null = null;
let pendingSellId: string | null = null;
let orderNo = 1;
let lastClose = 0;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function toUsd(raw: string): number {
  return Number(BigInt(raw)) / 10 ** priceScale;
}

await runBars({
  onHello(state: BarsState) {
    const sym = state.hello.symbols.find((s) => s.symbol === SYMBOL);
    if (sym) priceScale = sym.price_scale;
  },

  onBatch(state: BarsState, batch: Batch) {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (!bar) return [];
    const o = toUsd(bar.o);
    const h = toUsd(bar.h);
    const l = toUsd(bar.l);
    const c = toUsd(bar.c);
    void o;

    // Lipat fill dari batch ini: catat harga entry dari buy yang terisi,
    // dan bersihkan penanda saat sell terisi.
    for (const f of batch.fills) {
      if (f.client_id === pendingBuyId && f.status === 'filled') {
        entryPx = toUsd(f.price);
        entryBarSeen = barsSeen + 1;
        peak = entryPx;
        pendingBuyId = null;
      } else if (f.client_id === pendingBuyId && f.status === 'rejected') {
        pendingBuyId = null;
      }
      if (f.client_id === pendingSellId && f.status !== undefined) {
        pendingSellId = null;
        entryPx = null;
        peak = 0;
      }
    }

    // Bangun histori indikator dari bar ini (termasuk bar warm-up).
    const prevClose = barsSeen === 0 ? c : lastClose;
    const tr = Math.max(h - l, Math.abs(h - prevClose), Math.abs(l - prevClose)) / prevClose;
    lastClose = c;
    trHist.push(tr);
    if (trHist.length > 61) trHist.shift();
    if (barsSeen === 0) {
      emaFast = c;
      emaSlow = c;
    } else {
      emaFast = c * (2 / (EMA_FAST + 1)) + emaFast * (1 - 2 / (EMA_FAST + 1));
      emaSlow = c * (2 / (EMA_SLOW + 1)) + emaSlow * (1 - 2 / (EMA_SLOW + 1));
    }
    barsSeen++;

    if (state.warmingUp) return [];

    const pos = state.positions.get(SYMBOL);
    const holding = pos !== undefined && pos.qty > 0n;

    // Posisi terbuka tapi harga entry belum tercatat (mis. fill terlihat di
    // batch yang sama dengan akunnya): pakai harga efektif dari cost/qty.
    if (holding && entryPx === null) {
      entryPx = Number(pos.cost_quote_units) / Number(pos.qty) / 10 ** priceScale;
      entryBarSeen = barsSeen;
      peak = Math.max(peak, c);
    }

    if (holding && entryPx !== null) {
      if (c > peak) peak = c;
      const pnlPct = (c - entryPx) / entryPx;
      const barsHeld = barsSeen - entryBarSeen;
      const trailHit = c <= peak * (1 - TRAIL_PCT);
      const stopHit = c <= entryPx * (1 - HARD_STOP_PCT);
      const timeUp = barsHeld >= TIME_STOP_BARS && pnlPct < 0.001;
      if (trailHit || stopHit || timeUp) {
        const id = `s${orderNo++}`;
        pendingSellId = id;
        coolUntil = barsSeen + COOLDOWN_BARS;
        return [{ side: 'sell', symbol: SYMBOL, qty: pos.qty, max_slippage_bps: MAX_SLIP_BPS, client_id: id }];
      }
      return [];
    }

    // Flat: tunggu order yang masih dalam perjalanan selesai dulu.
    if (pendingBuyId !== null || pendingSellId !== null) return [];
    if (barsSeen < HISTORY_BARS || barsSeen < coolUntil) return [];

    const atr14 = trHist.slice(-14).reduce((a, b) => a + b, 0) / Math.min(trHist.length, 14);
    const medTr = median(trHist);
    const trend = emaFast > emaSlow;
    const sep = (emaFast - emaSlow) / c;
    const strongClose = h > l && (c - l) / (h - l) > 0.6;
    const volOk = atr14 >= medTr * 0.9;
    if (trend && sep > MIN_SEP && strongClose && volOk) {
      const notional = state.cash;
      if (notional >= MIN_BUY_UNITS) {
        const id = `b${orderNo++}`;
        pendingBuyId = id;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIP_BPS, client_id: id }];
      }
    }
    return [];
  },
});
