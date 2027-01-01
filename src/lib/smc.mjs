// Input is chronological, closed OHLC. Use the last candle for confirmation only.
export const quarter = 15 * 60_000;
const hour = quarter * 4;
const tolerance = 0.0015;
const lookback = 32;

export function higherBars(bars, hours, stocks, cutoff) {
  const groups = new Map();
  for (const bar of bars) {
    const date = new Date(bar.time);
    // IDX starts at 02:00 UTC. Anchor H4 at the open and stop at 16:00 WIB.
    const session = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), stocks ? 2 : 0);
    const width = hours * hour;
    const start = session + Math.floor((bar.time - session) / width) * width;
    const end = stocks ? Math.min(session + 7 * hour, start + width) : start + width;
    if (end > cutoff) continue;
    const group = groups.get(start);
    if (!group) groups.set(start, { ...bar, time: start, end, count: 1 });
    else {
      group.high = Math.max(group.high, bar.high);
      group.low = Math.min(group.low, bar.low);
      group.close = bar.close;
      group.count++;
    }
  }
  return [...groups.values()].filter(bar => stocks || bar.count === hours * 4);
}

// Take the last bar of a plateau. A swing becomes known two bars later.
function pivots(bars) {
  const highs = [], lows = [];
  let highStart = 0, lowStart = 0;
  for (let i = 1; i < bars.length - 2; i++) {
    const { high, low } = bars[i];
    if (high !== bars[i-1].high) highStart = i;
    if (low !== bars[i-1].low) lowStart = i;
    if (highStart >= 2 && high > bars[highStart-1].high && high >= bars[highStart-2].high &&
        high > bars[i+1].high && high > bars[i+2].high)
      highs.push({ i, value: high });
    if (lowStart >= 2 && low < bars[lowStart-1].low && low <= bars[lowStart-2].low &&
        low < bars[i+1].low && low < bars[i+2].low)
      lows.push({ i, value: low });
  }
  return { highs, lows };
}

export function trend(bars) {
  const { highs, lows } = pivots(bars);
  if (highs.length < 2 || lows.length < 2) return { bias: 'unknown' };
  const h = highs.at(-1), l = lows.at(-1);
  const rising = h.value > highs.at(-2).value && l.value > lows.at(-2).value;
  const falling = h.value < highs.at(-2).value && l.value < lows.at(-2).value;
  const broken = (rising && bars.slice(l.i + 1).some(b => b.close < l.value)) ||
    (falling && bars.slice(h.i + 1).some(b => b.close > h.value));
  if (broken) return { bias: 'neutral', change: 'CHoCH' };
  if (!rising && !falling) return { bias: 'neutral' };
  const bos = rising ? bars.slice(h.i + 1).some(b => b.close > h.value)
    : bars.slice(l.i + 1).some(b => b.close < l.value);
  return { bias: rising ? 'bull' : 'bear', change: rising ? 'HH + HL' : 'LH + LL', bos };
}

// Mirror bearish OHLC so all sweep, invalidation and retest rules stay symmetric.
function mirror({ time, open, high, low, close }) {
  return { time, open: -open, high: -low, low: -high, close: -close };
}

function impulse(bars, i) {
  const average = bars.slice(i - 14, i).reduce((sum, b) => sum + Math.abs(b.close - b.open), 0) / 14;
  return bars[i].close > bars[i].open && bars[i].close - bars[i].open >= 1.25 * average;
}

// A retest is a candidate even if there was no preceding sweep. It must
// never supply missing checks to the sweep → MSS → zone sequence.
function pullbacks(bars, highs, lows, sign) {
  const tags = [];
  const last = bars.length - 1;
  for (const high of highs.slice().reverse()) {
    const level = high.value;
    const shift = bars.findIndex((b,i) => i > high.i && b.close > level);
    if (shift < last - lookback || shift <= high.i + 2 || shift >= last) continue;
    const after = bars.slice(shift + 1);
    const margin = Math.abs(level) * tolerance;
    if (after.every(b => b.close >= level) && after.slice(-2).some(b => b.low <= level + margin)) {
      tags.push(sign === 1 ? 'RBS' : 'SBR');
    }
    const shoulder = lows.findLast(p => p.i < high.i);
    const head = lows.findLast(p => p.i > high.i && p.i < shift);
    if (shoulder && head && head.value < shoulder.value &&
        after.every(b => b.low > head.value) &&
        after.slice(-2).some(b => b.low <= shoulder.value + Math.abs(shoulder.value) * tolerance && b.high >= shoulder.value)) {
      tags.push('QM');
    }
    if (tags.includes('QM') && tags.includes(sign === 1 ? 'RBS' : 'SBR')) break;
  }
  return [...new Set(tags)];
}

function zonesAfterBreak(bars, sweep, shift) {
  const zones = [];
  const end = Math.min(shift + 2, bars.length - 1);
  for (let i = Math.max(sweep + 1, shift - 2); i <= end; i++) {
    if (!impulse(bars, i)) continue;
    const order = bars.slice(Math.max(0, sweep - 2), i).findLast(b => b.close < b.open);
    if (order && order.open < bars[i].close && order.open < bars[shift].close) {
      zones.push({ type: 'OB', from: order.close, to: order.open, formed: i });
    }
    if (bars[i + 1]?.low > bars[i - 1].high) {
      zones.push({ type: 'FVG', from: bars[i - 1].high, to: bars[i + 1].low, formed: i + 1 });
    }
  }
  const unique = zones.filter((zone, i) => !zones.slice(0, i).some(other =>
    other.type === zone.type && other.from === zone.from && other.to === zone.to));
  return unique.filter(zone => {
    const first = bars.findIndex((b, i) => i > zone.formed && b.low <= zone.to);
    zone.touch = first;
    if (first === -1) return true;
    if (first <= shift || first < bars.length - 2 || bars[first].high < zone.from) return false;
    return bars.slice(first).every(b => b.close >= zone.from);
  });
}

function rejected(bar, level) {
  return bar.low <= level && bar.close >= level && bar.low < Math.min(bar.open, bar.close);
}

function engulfed(bars) {
  const a = bars.at(-2), b = bars.at(-1);
  return a.close < a.open && b.close > b.open && b.open <= a.close && b.close >= a.open;
}

function nearestTarget(bars, highs) {
  const last = bars.at(-1);
  const targets = highs.filter(p => p.value > last.close && bars.slice(p.i + 1).every(b => b.high < p.value));
  return targets.sort((a,b) => a.value - b.value)[0]?.value;
}

function setup(bars, sign, highs, lows, i) {
  const bar = bars[i], last = bars.at(-1);
  const low = lows.findLast(p => p.i + 2 < i && p.value > bar.low &&
    p.value <= Math.min(bar.open, bar.close) && bars.slice(p.i + 1, i).every(b => b.low >= p.value));
  if (!low || bars.slice(i + 1).some(b => b.low <= bar.low)) return null;
  const high = highs.findLast(p => p.i + 2 < i);
  const tags = [sign === 1 ? 'SSL' : 'BSL'];
  const equal = lows.findLast(p => p.i < low.i && Math.abs(p.value - low.value) <= Math.abs(low.value) * tolerance &&
    bars.slice(p.i + 1, low.i).every(b => b.low >= Math.min(p.value, low.value)));
  if (equal && bar.low < equal.value && Math.min(bar.open,bar.close) >= equal.value)
    tags.push(sign === 1 ? 'EQL' : 'EQH');
  const result = {
    tags, sweep: bar.time, extreme: sign * bar.low, liquidity: sign * low.value,
    step: 2, next: 'Menunggu MSS M15',
  };
  if (!high || bars.slice(high.i + 1, i + 1).some(b => b.close > high.value)) return result;
  // Treat a gap with a close beyond the swing as a break as well.
  const shift = bars.findIndex((b,j) => j > i && b.close > high.value);
  if (shift < 0) return result;
  result.shift = bars[shift].time;
  result.level = sign * high.value;
  tags.push('MSS');
  const zones = zonesAfterBreak(bars, i, shift);
  // Prefer the first return over an untouched zone, then the closest zone.
  zones.sort((a,b) => b.touch - a.touch || Math.abs(last.close - a.to) - Math.abs(last.close - b.to));
  const confirmed = zone => zone.touch >= 0 && engulfed(bars) && last.close >= zone.to &&
    (rejected(bars[zone.touch], zone.to) || rejected(last, zone.to));
  const zone = zones.find(confirmed) || zones[0];
  result.step = 3;
  result.next = 'Menunggu zona valid';
  if (!zone) return bars.length - 1 > shift + 3 ? null : result;
  for (const z of zones) if (!tags.includes(z.type)) tags.push(z.type);
  result.zone = { type: zone.type, low: sign === 1 ? zone.from : -zone.to, high: sign === 1 ? zone.to : -zone.from };
  if (zone.touch < 0) {
    result.next = 'Menunggu retest';
    return result;
  }
  result.touch = bars[zone.touch].time;
  result.step = 4;
  result.next = 'Menunggu rejection + engulfing';
  if (!confirmed(zone)) return zone.touch === bars.length - 1 ? result : null;
  result.step = 5;
  result.next = 'Target belum tersedia';
  const target = nearestTarget(bars, highs);
  if (target === undefined) return result;
  result.step = 6;
  result.next = 'Terkonfirmasi';
  result.target = sign * target;
  return result;
}

function scanSide(bars, sign, aligned) {
  const { highs, lows } = pivots(bars);
  let best = { step: 1, tags: [], next: 'Menunggu sweep' };
  for (let i = bars.length - 1; i >= Math.max(14, bars.length - lookback); i--) {
    const candidate = setup(bars, sign, highs, lows, i);
    if (candidate && candidate.step > best.step && aligned(candidate.sweep)) best = candidate;
    if (best.step === 6) break;
  }
  best.tags.push(...pullbacks(bars, highs, lows, sign));
  return best;
}

export function analyse(bars, stocks, cutoff) {
  const recent = bars.slice(-160);
  const reflected = recent.map(mirror);
  const result = {};
  for (const hours of [1, 4]) {
    const higher = higherBars(bars, hours, stocks, cutoff);
    const context = trend(higher);
    if (context.bias === 'bull' || context.bias === 'bear') {
      const bull = context.bias === 'bull';
      // The higher-timeframe bias must already have existed before the sweep.
      const aligned = time => trend(higher.filter(bar => bar.end <= time)).bias === context.bias;
      const match = scanSide(bull ? recent : reflected, bull ? 1 : -1, aligned);
      const tags = context.bos ? [...match.tags, 'BOS'] : match.tags;
      result[hours] = { ...context, ...match, tags };
    } else {
      result[hours] = { ...context, step: 0, tags: context.change ? [context.change] : [], next: context.bias === 'unknown' ? 'Swing belum cukup' : 'Sideways / bias batal' };
    }
  }
  return result;
}
