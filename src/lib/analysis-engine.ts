/**
 * ============================================================================
 * INSTITUTIONAL OPTION CHAIN INTELLIGENCE ENGINE
 * ============================================================================
 *
 * MARKET LOGIC FOUNDATION
 * -----------------------
 * Option sellers (institutions) are the dominant force in F&O markets.
 * They sell options at strikes where they believe price will NOT reach.
 *
 *   Put sellers build positions BELOW CMP → they defend these as SUPPORT
 *   Call sellers build positions ABOVE CMP → they defend these as RESISTANCE
 *
 * When sellers accumulate OI at a strike, they have economic incentive to
 * defend it — if price breaches their strike, they face unlimited loss.
 * This creates a self-fulfilling barrier.
 *
 * SMART MONEY CONCEPTS (SMC) INTEGRATION
 * ---------------------------------------
 * Institutional order flow leaves footprints in the option chain:
 *   - Sudden OI buildup = institutional order block
 *   - OI unwinding + price move = stop hunt / liquidity sweep
 *   - Shift of OI from one strike to another = level migration
 *   - Bid/Ask imbalance = institutional accumulation/distribution
 *
 * The engine uses these footprints (not indicator math) to find where
 * institutions are positioned and where price is likely to react.
 *
 * DYNAMIC CENTER LOGIC
 * --------------------
 * The exact S/R level is NOT always at the strike price. Institutions
 * sell options with premium, meaning their break-even is:
 *   Put seller break-even = Strike − Premium received
 *   Call seller break-even = Strike + Premium received
 *
 * Price typically reverses between the strike and the break-even point,
 * not exactly at the strike. The dynamic center captures this reality.
 *
 * ============================================================================
 */

import type {
  UpstoxOptionChainRow, OptionChainRow, SupportLevel, ResistanceLevel,
  Alert, ScoringWeights, StockAnalysis, MarketData, PriceConfirmation,
  ExpectedMove, StraddlePremium, OIPivots, InstitutionalActivity,
  OIMigration, MigrationEvent, IVSkew,
} from "./types";
import {
  DEFAULT_SUPPORT_WEIGHTS, DEFAULT_RESISTANCE_WEIGHTS,
  getSupportStatus, getResistanceStatus,
} from "./scoring-config";

// ============================================================================
// CONFIGURATION
// ============================================================================
const CONFIG = {
  STRIKES_ABOVE: 3,
  STRIKES_BELOW: 3,
  BUYING_PRESSURE_RATIO: 1.3,
  SELLING_PRESSURE_RATIO: 1.3,
  CONFIDENCE_WEIGHTS: {
    optionChain: 0.45,
    priceAction: 0.25,
    volume: 0.15,
    liquidity: 0.15,
  },
  // Zone width: percentage of strike gap. Adaptive.
  ZONE_TIGHT: 0.30,   // when OI is heavily concentrated at one strike
  ZONE_WIDE: 0.55,    // when OI is spread across neighbours
};

// ============================================================================
// 1. BUILD OPTION CHAIN
// ============================================================================
function buildChain(data: UpstoxOptionChainRow[], spot: number): OptionChainRow[] {
  if (!data.length) return [];
  let atm = data[0].strike_price;
  let best = Math.abs(spot - atm);
  for (const r of data) {
    const d = Math.abs(spot - r.strike_price);
    if (d < best) { best = d; atm = r.strike_price; }
  }
  return data.map(r => ({
    strikePrice: r.strike_price,
    callOi: r.call_options?.market_data?.oi ?? 0,
    putOi: r.put_options?.market_data?.oi ?? 0,
    callChangeOi: (r.call_options?.market_data?.oi ?? 0) - (r.call_options?.market_data?.prev_oi ?? 0),
    putChangeOi: (r.put_options?.market_data?.oi ?? 0) - (r.put_options?.market_data?.prev_oi ?? 0),
    callLtp: r.call_options?.market_data?.ltp ?? 0,
    putLtp: r.put_options?.market_data?.ltp ?? 0,
    callVolume: r.call_options?.market_data?.volume ?? 0,
    putVolume: r.put_options?.market_data?.volume ?? 0,
    callIv: r.call_options?.option_greeks?.iv ?? 0,
    putIv: r.put_options?.option_greeks?.iv ?? 0,
    pcr: r.pcr ?? 0,
    isAtm: r.strike_price === atm,
  })).sort((a, b) => a.strikePrice - b.strikePrice);
}

// ============================================================================
// 2. FIND IMMEDIATE STRIKES
// ============================================================================
function findImmediateStrikes(chain: OptionChainRow[], spot: number) {
  const sorted = [...chain].sort((a, b) => a.strikePrice - b.strikePrice);
  if (!sorted.length) return { above: [] as OptionChainRow[], below: [] as OptionChainRow[] };

  // Find ATM index
  let ai = 0, bd = Math.abs(sorted[0].strikePrice - spot);
  for (let i = 1; i < sorted.length; i++) {
    const d = Math.abs(sorted[i].strikePrice - spot);
    if (d < bd) { bd = d; ai = i; }
  }

  // Collect strikes strictly below spot, starting from nearest
  const below: OptionChainRow[] = [];
  for (let i = ai; i >= 0 && below.length < CONFIG.STRIKES_BELOW; i--) {
    if (sorted[i].strikePrice < spot) below.push(sorted[i]);
    else if (sorted[i].strikePrice <= spot && below.length === 0) below.push(sorted[i]);
  }

  const above: OptionChainRow[] = [];
  for (let i = ai; i < sorted.length && above.length < CONFIG.STRIKES_ABOVE; i++) {
    if (sorted[i].strikePrice > spot) above.push(sorted[i]);
    else if (sorted[i].strikePrice >= spot && above.length === 0) above.push(sorted[i]);
  }

  return { above, below };
}

// ============================================================================
// 3. DETECT STRIKE GAP
// ============================================================================
function getStrikeGap(chain: OptionChainRow[]): number {
  if (chain.length < 2) return 50;
  const sorted = [...chain].sort((a, b) => a.strikePrice - b.strikePrice);
  const gaps: number[] = [];
  for (let i = 1; i < Math.min(sorted.length, 20); i++) {
    gaps.push(sorted[i].strikePrice - sorted[i - 1].strikePrice);
  }
  // Mode of gaps (most common) is the real strike interval
  const freq = new Map<number, number>();
  for (const g of gaps) freq.set(g, (freq.get(g) ?? 0) + 1);
  let modeGap = gaps[0], modeCount = 0;
  for (const [g, c] of freq) { if (c > modeCount) { modeGap = g; modeCount = c; } }
  return modeGap;
}

// ============================================================================
// 4. DYNAMIC CENTER CALCULATION
//
// The center shifts the S/R level from the raw strike using:
//
// A) Break-even adjustment
//    Put sellers break-even = Strike − Premium. So effective support is
//    between (Strike − Premium) and Strike. We place center at
//    Strike − (Premium × adjustmentFactor).
//    For support: center shifts UP toward spot (sellers' cushion zone)
//    For resistance: center shifts DOWN toward spot
//
//    adjustmentFactor scales with moneyness: ATM options have high
//    time value so the shift is larger; deep OTM options have small
//    premiums so the shift is minimal. This is automatic because
//    we multiply by premium which is already small for OTM.
//
// B) Fresh writing pull
//    If OI is increasing today, institutions are actively positioning.
//    The center gravitates slightly toward spot because fresh sellers
//    are setting up their defense closer to the current price.
//
// C) Neighbour gravity
//    If the adjacent strike has significant OI, the effective barrier
//    stretches across both strikes. Center shifts toward the neighbour
//    proportionally to the neighbour's OI weight. Capped to prevent
//    overshooting.
//
// All adjustments are capped to ±40% of the strike gap so the center
// always stays within a reasonable distance of the original strike.
// ============================================================================
function calcDynamicCenter(
  row: OptionChainRow,
  neighbours: OptionChainRow[],
  spot: number,
  type: "support" | "resistance",
  gap: number,
): { center: number; zoneStart: number; zoneEnd: number } {
  const strike = row.strikePrice;
  const isSup = type === "support";
  const oi = isSup ? row.putOi : row.callOi;
  const chgOi = isSup ? row.putChangeOi : row.callChangeOi;
  const ltp = isSup ? row.putLtp : row.callLtp;

  const maxShift = gap * 0.40;
  let center = strike;

  // A) Break-even adjustment
  //    Only apply when OI exists and option has meaningful premium
  if (ltp > 0 && oi > 0) {
    // Cap premium-based shift: for deep ITM options, premium is mostly
    // intrinsic value which doesn't represent the buffer. Only use
    // the portion that is likely time value (rough estimate: min of
    // premium and 50% of strike gap).
    const effectivePremium = Math.min(ltp, gap * 0.5);
    const shift = effectivePremium * 0.20; // 20% of time-value portion
    center += isSup ? shift : -shift;
  }

  // B) Fresh writing pull — new positions drag center toward spot
  if (chgOi > 0 && oi > 0) {
    const freshRatio = Math.min(chgOi / oi, 1.0);
    const pull = freshRatio * maxShift * 0.12;
    center += isSup ? pull : -pull;
  }

  // C) Neighbour gravity
  if (oi > 0) {
    for (const nb of neighbours) {
      const nbOi = isSup ? nb.putOi : nb.callOi;
      if (nbOi <= 0) continue;
      const w = nbOi / (oi + nbOi);
      const dir = nb.strikePrice - strike;
      const pull = dir * w * 0.12;
      center += Math.max(-maxShift * 0.3, Math.min(maxShift * 0.3, pull));
    }
  }

  // Clamp total drift
  center = Math.max(strike - maxShift, Math.min(strike + maxShift, center));

  // Zone width: tighter when this strike dominates, wider when spread
  const allNbOi = neighbours.map(n => isSup ? n.putOi : n.callOi);
  const maxNbOi = Math.max(oi, ...allNbOi, 1);
  const concentration = oi / maxNbOi; // 0-1 where 1 = this strike dominates
  const zoneFactor = CONFIG.ZONE_WIDE - concentration * (CONFIG.ZONE_WIDE - CONFIG.ZONE_TIGHT);
  const halfZone = (gap * zoneFactor) / 2;

  return {
    center: Math.round(center * 100) / 100,
    zoneStart: Math.round((center - halfZone) * 100) / 100,
    zoneEnd: Math.round((center + halfZone) * 100) / 100,
  };
}

// ============================================================================
// 5. STRENGTH CALCULATION
//
// Strength measures how strong the OI wall is at this strike relative to
// the entire chain. Score 0-100.
//
// Sub-scores (each 0-100):
//   totalOiScore: this strike's OI vs the max OI across all relevant strikes
//   changeOiScore: today's positive change vs the max positive change
//   concentrationScore: this OI vs average of its immediate neighbours
//     (score > 50 when it dominates neighbours = strong focal point)
//   stabilityScore: continuous ramp based on OI vs chain average
//   freshWritingScore: ratio of today's new positions to total OI
// ============================================================================
function calcStrength(
  row: OptionChainRow,
  allRows: OptionChainRow[],
  neighbours: OptionChainRow[],
  type: "support" | "resistance",
  weights: ScoringWeights,
): number {
  const isSup = type === "support";
  const oi = isSup ? row.putOi : row.callOi;
  const chg = isSup ? row.putChangeOi : row.callChangeOi;
  const allOi = allRows.map(r => isSup ? r.putOi : r.callOi);
  const maxOi = Math.max(...allOi, 1);
  const avgOi = allOi.reduce((s, v) => s + v, 0) / (allOi.length || 1);

  const totalOiScore = (oi / maxOi) * 100;

  // Change score: normalise against the max positive change in the chain
  const allChg = allRows.map(r => isSup ? r.putChangeOi : r.callChangeOi);
  const maxPosChg = Math.max(...allChg.filter(c => c > 0), 1);
  const changeOiScore = chg > 0 ? Math.min(100, (chg / maxPosChg) * 100) : 0;

  // Concentration vs neighbours
  const nbOi = neighbours.map(n => isSup ? n.putOi : n.callOi);
  const avgNb = nbOi.length > 0 ? nbOi.reduce((s, v) => s + v, 0) / nbOi.length : avgOi;
  const concentrationScore = avgNb > 0
    ? Math.min(100, (oi / avgNb) * 50)
    : (oi > 0 ? 50 : 0);

  // Stability: smooth ramp. 100 when oi >= 2× average
  const stabilityScore = avgOi > 0 ? Math.min(100, (oi / (avgOi * 2)) * 100) : 0;

  // Fresh writing
  const freshWritingScore = (oi > 0 && chg > 0) ? Math.min(100, (chg / oi) * 100) : 0;

  const raw =
    totalOiScore * weights.totalOi +
    changeOiScore * weights.changeInOi +
    concentrationScore * weights.oiConcentration +
    stabilityScore * weights.stability +
    freshWritingScore * weights.freshWriting;

  return Math.min(Math.max(Math.round(raw), 0), 100);
}

// ============================================================================
// 6. PRICE CONFIRMATION (SMC + Price Action)
//
// Once the OI-based zone is established, we check if live market price
// action CONFIRMS the level:
//
// - Rejection: today's high touched resistance zone but closed below → sellers defended
// - Bounce: today's low touched support zone but closed above → buyers defended
// - Buying pressure: bid volume > ask volume → institutional accumulation at support
// - Selling pressure: ask volume > bid volume → institutional distribution at resistance
// - Volume confirmation: non-zero volume during the session
// - Exact level: refined price within the zone using actual traded levels
//
// The exact level picks the real price where rejection/bounce happened
// (high/low of day) rather than a theoretical calculation. This is the
// SMC concept of "order block" — the exact candle where reversal occurs.
// ============================================================================
function analyzePrice(
  row: OptionChainRow,
  mkt: MarketData,
  spot: number,
  zs: number, ze: number,
  type: "support" | "resistance",
): PriceConfirmation {
  const isSup = type === "support";
  const pc: PriceConfirmation = {
    rejectionCount: 0, bounceCount: 0, buyingPressure: 0, sellingPressure: 0,
    volumeConfirmation: false, liquiditySupport: false, priceAcceptance: false,
    exactLevel: row.strikePrice,
  };

  const inZone = spot >= zs && spot <= ze;
  const nearZone = isSup ? spot <= ze * 1.015 : spot >= zs * 0.985;

  // Bid/Ask pressure — symmetric formulas
  const bidQ = mkt.bidQty || 0, askQ = mkt.askQty || 0;
  const totB = mkt.totalBuyQty || 0, totS = mkt.totalSellQty || 0;

  if (askQ > 0) {
    const r = bidQ / askQ;
    pc.buyingPressure = Math.min(100, Math.max(0,
      Math.round(((r - 1) / (CONFIG.BUYING_PRESSURE_RATIO - 1)) * 100)
    ));
  }
  if (bidQ > 0) {
    const r = askQ / bidQ;
    pc.sellingPressure = Math.min(100, Math.max(0,
      Math.round(((r - 1) / (CONFIG.SELLING_PRESSURE_RATIO - 1)) * 100)
    ));
  }
  // Blend total book
  if (totS > 0) {
    const bookBuy = Math.min(100, Math.max(0, Math.round(((totB / totS - 1) / (CONFIG.BUYING_PRESSURE_RATIO - 1)) * 100)));
    pc.buyingPressure = Math.round((pc.buyingPressure + bookBuy) / 2);
  }
  if (totB > 0) {
    const bookSell = Math.min(100, Math.max(0, Math.round(((totS / totB - 1) / (CONFIG.SELLING_PRESSURE_RATIO - 1)) * 100)));
    pc.sellingPressure = Math.round((pc.sellingPressure + bookSell) / 2);
  }

  // Liquidity
  pc.liquiditySupport = isSup
    ? (bidQ > 0 && askQ > 0 && bidQ / askQ >= CONFIG.BUYING_PRESSURE_RATIO)
    : (bidQ > 0 && askQ > 0 && askQ / bidQ >= CONFIG.SELLING_PRESSURE_RATIO);

  pc.volumeConfirmation = mkt.volume > 0;

  // Exact level detection using SMC order block logic
  if (inZone || nearZone) {
    if (isSup) {
      // Support: look for bounce from zone
      if (mkt.low >= zs && mkt.low <= ze) {
        // Price wicked into zone and held — this IS the order block
        pc.exactLevel = mkt.low;
        pc.bounceCount = 1;
        if (mkt.close > mkt.low) pc.bounceCount = 2; // Strong bounce (close above low)
      } else if (mkt.bidPrice > 0 && mkt.bidPrice >= zs && mkt.bidPrice <= ze) {
        pc.exactLevel = mkt.bidPrice;
      } else {
        // Price hasn't tested yet; estimate from zone
        pc.exactLevel = zs + (ze - zs) * 0.35;
      }
    } else {
      // Resistance: look for rejection from zone
      if (mkt.high >= zs && mkt.high <= ze) {
        pc.exactLevel = mkt.high;
        pc.rejectionCount = 1;
        if (mkt.close < mkt.high) pc.rejectionCount = 2;
      } else if (mkt.askPrice > 0 && mkt.askPrice >= zs && mkt.askPrice <= ze) {
        pc.exactLevel = mkt.askPrice;
      } else {
        pc.exactLevel = ze - (ze - zs) * 0.35;
      }
    }
    // Check for price acceptance (break through zone)
    if (isSup && mkt.close < zs) pc.priceAcceptance = true; // Broke support
    if (!isSup && mkt.close > ze) pc.priceAcceptance = true; // Broke resistance
  }

  pc.exactLevel = Math.round(pc.exactLevel * 100) / 100;
  return pc;
}

// ============================================================================
// 7. CONFIDENCE SCORE
//
// Confidence measures alignment between all signal sources:
//   OI positioning (primary) + Price action + Volume + Liquidity
//
// When all agree → high confidence → level is reliable
// When signals conflict → low confidence → level may fail
// ============================================================================
function calcConfidence(
  strength: number,
  pc: PriceConfirmation,
  type: "support" | "resistance",
): number {
  const w = CONFIG.CONFIDENCE_WEIGHTS;
  const isSup = type === "support";

  const oiConf = strength; // already 0-100

  let priceConf = 45; // neutral baseline
  if (isSup) {
    priceConf += pc.bounceCount * 12;
    priceConf += pc.buyingPressure * 0.25;
    priceConf -= pc.sellingPressure * 0.15;
    if (pc.priceAcceptance) priceConf -= 30; // Broke through = bad
  } else {
    priceConf += pc.rejectionCount * 12;
    priceConf += pc.sellingPressure * 0.25;
    priceConf -= pc.buyingPressure * 0.15;
    if (pc.priceAcceptance) priceConf -= 30;
  }
  priceConf = Math.min(100, Math.max(0, priceConf));

  const volConf = pc.volumeConfirmation ? 70 : 35;
  const liqConf = pc.liquiditySupport ? 85 : 45;

  return Math.min(100, Math.max(0, Math.round(
    oiConf * w.optionChain + priceConf * w.priceAction + volConf * w.volume + liqConf * w.liquidity
  )));
}

// ============================================================================
// 8. BUILD LOCAL NEIGHBOURHOOD FOR NORMALIZATION
//
// For S/R strength, we only compare against the IMMEDIATE neighbourhood
// (the strikes being analyzed + 2 buffer strikes beyond), NOT the entire chain.
//
// Why: A far-away strike might have 10M OI, but it's irrelevant to the
// immediate S/R detection. If S1 has 500K OI and S2 has 300K, S1 IS the
// strongest immediate support — it should score high even if some distant
// strike has 5M OI.
//
// The neighbourhood includes:
//   - All the immediate strikes (CONFIG.STRIKES_BELOW or ABOVE)
//   - 2 extra strikes beyond the last immediate (buffer context)
//   - The ATM strike (for reference)
// ============================================================================
function buildLocalNeighbourhood(
  chain: OptionChainRow[],
  immediateStrikes: OptionChainRow[],
  spot: number,
  type: "support" | "resistance",
): OptionChainRow[] {
  if (immediateStrikes.length === 0) return [];
  
  const sorted = [...chain].sort((a, b) => a.strikePrice - b.strikePrice);
  const immediateStrikePrices = new Set(immediateStrikes.map(s => s.strikePrice));
  
  // Find ATM
  const atmRow = sorted.reduce((best, cur) =>
    Math.abs(cur.strikePrice - spot) < Math.abs(best.strikePrice - spot) ? cur : best
  );
  
  // Find the outermost immediate strike
  const outerStrike = type === "support"
    ? Math.min(...immediateStrikes.map(s => s.strikePrice))
    : Math.max(...immediateStrikes.map(s => s.strikePrice));
  
  // Collect 2 buffer strikes beyond the outermost immediate
  const bufferStrikes: OptionChainRow[] = [];
  if (type === "support") {
    // Go further below
    for (const r of sorted) {
      if (r.strikePrice < outerStrike && !immediateStrikePrices.has(r.strikePrice)) {
        bufferStrikes.push(r);
      }
    }
    // Take nearest 2 below
    bufferStrikes.sort((a, b) => b.strikePrice - a.strikePrice);
  } else {
    // Go further above
    for (const r of sorted) {
      if (r.strikePrice > outerStrike && !immediateStrikePrices.has(r.strikePrice)) {
        bufferStrikes.push(r);
      }
    }
    bufferStrikes.sort((a, b) => a.strikePrice - b.strikePrice);
  }
  
  const neighbourhood = [
    ...immediateStrikes,
    ...bufferStrikes.slice(0, 2),
  ];
  
  // Add ATM if not already included
  if (!neighbourhood.some(r => r.strikePrice === atmRow.strikePrice)) {
    neighbourhood.push(atmRow);
  }
  
  return neighbourhood;
}

// ============================================================================
// 9. DETECT SUPPORTS
// ============================================================================
function detectSupports(
  chain: OptionChainRow[], spot: number, mkt: MarketData, weights: ScoringWeights,
): SupportLevel[] {
  const { below } = findImmediateStrikes(chain, spot);
  if (!below.length) return [];
  
  // Build local neighbourhood for normalization (only nearby strikes)
  const localRows = buildLocalNeighbourhood(chain, below, spot, "support")
    .filter(r => r.putOi > 0);
  const gap = getStrikeGap(chain);
  const levels: SupportLevel[] = [];

  for (let i = 0; i < below.length; i++) {
    const row = below[i];
    const nbs: OptionChainRow[] = [];
    if (i > 0) nbs.push(below[i - 1]);
    if (i < below.length - 1) nbs.push(below[i + 1]);

    const { center, zoneStart, zoneEnd } = calcDynamicCenter(row, nbs, spot, "support", gap);
    const strength = calcStrength(row, localRows, nbs, "support", weights);
    const pc = analyzePrice(row, mkt, spot, zoneStart, zoneEnd, "support");
    const confidence = calcConfidence(strength, pc, "support");
    const fresh = row.putOi > 0 ? Math.round((Math.max(0, row.putChangeOi) / row.putOi) * 100) : 0;
    const dist = Math.round((spot - row.strikePrice) * 100) / 100;
    const distPct = spot > 0 ? Math.round((dist / spot) * 10000) / 100 : 0;

    levels.push({
      level: i + 1,
      strike: row.strikePrice,
      center, zoneStart, zoneEnd,
      institutionalStrike: row.strikePrice,
      strength, confidence,
      status: getSupportStatus(strength, row.putChangeOi),
      putOi: row.putOi, changeInPutOi: row.putChangeOi,
      clusterStrikes: [row.strikePrice],
      freshWritingConcentration: fresh,
      priceConfirmation: pc,
      distanceFromSpot: dist, distancePercent: distPct,
      isImmediate: i === 0,
    });
  }
  return levels;
}

// ============================================================================
// 10. DETECT RESISTANCES
// ============================================================================
function detectResistances(
  chain: OptionChainRow[], spot: number, mkt: MarketData, weights: ScoringWeights,
): ResistanceLevel[] {
  const { above } = findImmediateStrikes(chain, spot);
  if (!above.length) return [];
  
  // Build local neighbourhood for normalization (only nearby strikes)
  const localRows = buildLocalNeighbourhood(chain, above, spot, "resistance")
    .filter(r => r.callOi > 0);
  const gap = getStrikeGap(chain);
  const levels: ResistanceLevel[] = [];

  for (let i = 0; i < above.length; i++) {
    const row = above[i];
    const nbs: OptionChainRow[] = [];
    if (i > 0) nbs.push(above[i - 1]);
    if (i < above.length - 1) nbs.push(above[i + 1]);

    const { center, zoneStart, zoneEnd } = calcDynamicCenter(row, nbs, spot, "resistance", gap);
    const strength = calcStrength(row, localRows, nbs, "resistance", weights);
    const pc = analyzePrice(row, mkt, spot, zoneStart, zoneEnd, "resistance");
    const confidence = calcConfidence(strength, pc, "resistance");
    const fresh = row.callOi > 0 ? Math.round((Math.max(0, row.callChangeOi) / row.callOi) * 100) : 0;
    const dist = Math.round((row.strikePrice - spot) * 100) / 100;
    const distPct = spot > 0 ? Math.round((dist / spot) * 10000) / 100 : 0;

    levels.push({
      level: i + 1,
      strike: row.strikePrice,
      center, zoneStart, zoneEnd,
      institutionalStrike: row.strikePrice,
      strength, confidence,
      status: getResistanceStatus(strength, row.callChangeOi),
      callOi: row.callOi, changeInCallOi: row.callChangeOi,
      clusterStrikes: [row.strikePrice],
      freshWritingConcentration: fresh,
      priceConfirmation: pc,
      distanceFromSpot: dist, distancePercent: distPct,
      isImmediate: i === 0,
    });
  }
  return levels;
}

// ============================================================================
// 10. ALERTS
// ============================================================================
function generateAlerts(
  sups: SupportLevel[], ress: ResistanceLevel[],
): Alert[] {
  const alerts: Alert[] = [];
  const now = new Date().toISOString();
  const is = sups.find(s => s.isImmediate);
  const ir = ress.find(r => r.isImmediate);

  if (is && is.strength >= 65) {
    alerts.push({ id: `is-${Date.now()}`, type: "Immediate Support", severity: "success", timestamp: now,
      message: `Support at ₹${is.center.toFixed(2)} (Strike ₹${is.strike}, Str ${is.strength}%, Conf ${is.confidence}%)` });
  }
  if (ir && ir.strength >= 65) {
    alerts.push({ id: `ir-${Date.now()}`, type: "Immediate Resistance", severity: "info", timestamp: now,
      message: `Resistance at ₹${ir.center.toFixed(2)} (Strike ₹${ir.strike}, Str ${ir.strength}%, Conf ${ir.confidence}%)` });
  }
  for (const s of sups.slice(0, 2)) {
    if (s.freshWritingConcentration > 8) {
      alerts.push({ id: `sf-${s.strike}-${Date.now()}`, type: "Fresh Put Writing", severity: "success", timestamp: now,
        message: `Put writing ${s.freshWritingConcentration}% at ₹${s.strike} → support strengthening` });
    }
    if (s.changeInPutOi < 0 && s.putOi > 0 && Math.abs(s.changeInPutOi) > s.putOi * 0.08) {
      alerts.push({ id: `su-${s.strike}-${Date.now()}`, type: "Put Unwinding", severity: "warning", timestamp: now,
        message: `Put unwinding at ₹${s.strike} (${s.changeInPutOi.toLocaleString()}) → support weakening` });
    }
    if (s.priceConfirmation.bounceCount >= 2) {
      alerts.push({ id: `sb-${s.strike}-${Date.now()}`, type: "Price Bounce", severity: "success", timestamp: now,
        message: `Strong bounce from support zone ₹${s.zoneStart.toFixed(0)}-${s.zoneEnd.toFixed(0)}` });
    }
  }
  for (const r of ress.slice(0, 2)) {
    if (r.freshWritingConcentration > 8) {
      alerts.push({ id: `rf-${r.strike}-${Date.now()}`, type: "Fresh Call Writing", severity: "info", timestamp: now,
        message: `Call writing ${r.freshWritingConcentration}% at ₹${r.strike} → resistance strengthening` });
    }
    if (r.changeInCallOi < 0 && r.callOi > 0 && Math.abs(r.changeInCallOi) > r.callOi * 0.08) {
      alerts.push({ id: `ru-${r.strike}-${Date.now()}`, type: "Call Unwinding", severity: "warning", timestamp: now,
        message: `Call unwinding at ₹${r.strike} (${r.changeInCallOi.toLocaleString()}) → resistance weakening` });
    }
    if (r.priceConfirmation.rejectionCount >= 2) {
      alerts.push({ id: `rr-${r.strike}-${Date.now()}`, type: "Price Rejection", severity: "info", timestamp: now,
        message: `Strong rejection from resistance zone ₹${r.zoneStart.toFixed(0)}-${r.zoneEnd.toFixed(0)}` });
    }
  }
  if (is && is.strength < 35) {
    alerts.push({ id: `bd-${Date.now()}`, type: "Breakdown Risk", severity: "critical", timestamp: now,
      message: `Immediate support ₹${is.strike} weak (${is.strength}%) — breakdown risk` });
  }
  if (ir && ir.strength < 35) {
    alerts.push({ id: `bo-${Date.now()}`, type: "Breakout Probability", severity: "critical", timestamp: now,
      message: `Immediate resistance ₹${ir.strike} weak (${ir.strength}%) — breakout possible` });
  }
  if (is && is.priceConfirmation.priceAcceptance) {
    alerts.push({ id: `bda-${Date.now()}`, type: "Support Broken", severity: "critical", timestamp: now,
      message: `Price closed below support zone ₹${is.zoneStart.toFixed(0)} — breakdown confirmed` });
  }
  if (ir && ir.priceConfirmation.priceAcceptance) {
    alerts.push({ id: `boa-${Date.now()}`, type: "Resistance Broken", severity: "critical", timestamp: now,
      message: `Price closed above resistance zone ₹${ir.zoneEnd.toFixed(0)} — breakout confirmed` });
  }
  return alerts;
}

// ============================================================================
// 11. MAX PAIN
// ============================================================================
function calcMaxPain(chain: OptionChainRow[]): number {
  if (!chain.length) return 0;
  let minPain = Infinity, mp = chain[0].strikePrice;
  for (const c of chain) {
    const S = c.strikePrice;
    let pain = 0;
    for (const r of chain) {
      if (r.strikePrice < S) pain += (S - r.strikePrice) * r.callOi;
      if (r.strikePrice > S) pain += (r.strikePrice - S) * r.putOi;
    }
    if (pain < minPain) { minPain = pain; mp = S; }
  }
  return mp;
}

// ============================================================================
// 12. EXPECTED MOVE
// ============================================================================
function calcExpectedMove(
  spot: number, sups: SupportLevel[], ress: ResistanceLevel[],
  chain: OptionChainRow[], pcr: number,
): ExpectedMove {
  const ns = sups[0], nr = ress[0];
  const ut = nr?.center ?? spot * 1.02;
  const up = Math.round((ut - spot) * 100) / 100;
  const upPct = spot > 0 ? Math.round((up / spot) * 10000) / 100 : 0;
  const dt = ns?.center ?? spot * 0.98;
  const dp = Math.round((spot - dt) * 100) / 100;
  const dpPct = spot > 0 ? Math.round((dp / spot) * 10000) / 100 : 0;
  const rStr = nr?.strength ?? 50, sStr = ns?.strength ?? 50;
  const upProb = Math.min(95, Math.max(5, Math.round(100 - rStr * 0.6 + (pcr > 1 ? 8 : -4))));
  const dnProb = Math.min(95, Math.max(5, Math.round(100 - sStr * 0.6 + (pcr < 1 ? 8 : -4))));
  const risk = dp > 0 ? dp : 1, reward = up > 0 ? up : 1;
  const rr = Math.round((reward / risk) * 100) / 100;
  let rrLabel: string;
  if (rr >= 3) rrLabel = "Excellent"; else if (rr >= 2) rrLabel = "Good";
  else if (rr >= 1.5) rrLabel = "Fair"; else if (rr >= 1) rrLabel = "Neutral";
  else rrLabel = "Unfavorable";
  const rh = nr?.center ?? spot * 1.02, rl = ns?.center ?? spot * 0.98;
  const rw = Math.round((rh - rl) * 100) / 100;

  // Bias
  const reasons: string[] = [];
  const bs = { bullish: 0, bearish: 0, neutral: 0 };
  if (pcr > 1.15) { bs.bullish += 28; reasons.push(`PCR ${pcr.toFixed(2)} bullish`); }
  else if (pcr < 0.85) { bs.bearish += 28; reasons.push(`PCR ${pcr.toFixed(2)} bearish`); }
  else bs.neutral += 18;
  if (sStr > rStr + 12) { bs.bullish += 22; reasons.push("Support stronger"); }
  else if (rStr > sStr + 12) { bs.bearish += 22; reasons.push("Resistance stronger"); }
  else bs.neutral += 12;
  const sf = ns?.freshWritingConcentration ?? 0, rf = nr?.freshWritingConcentration ?? 0;
  if (sf > rf + 3) { bs.bullish += 18; reasons.push("Put writing dominates"); }
  else if (rf > sf + 3) { bs.bearish += 18; reasons.push("Call writing dominates"); }
  const dS = ns?.distanceFromSpot ?? spot * 0.02, dR = nr?.distanceFromSpot ?? spot * 0.02;
  if (dR > 0 && dS < dR * 0.65) { bs.bullish += 14; reasons.push("Near support"); }
  else if (dS > 0 && dR < dS * 0.65) { bs.bearish += 14; reasons.push("Near resistance"); }
  // OI change momentum
  const totalPutChg = chain.reduce((s, r) => s + r.putChangeOi, 0);
  const totalCallChg = chain.reduce((s, r) => s + r.callChangeOi, 0);
  if (totalPutChg > totalCallChg * 1.3) { bs.bullish += 10; reasons.push("More put addition"); }
  else if (totalCallChg > totalPutChg * 1.3) { bs.bearish += 10; reasons.push("More call addition"); }

  let bias: "bullish" | "bearish" | "neutral", biasStr: number;
  if (bs.bullish > bs.bearish && bs.bullish > bs.neutral) { bias = "bullish"; biasStr = bs.bullish; }
  else if (bs.bearish > bs.bullish && bs.bearish > bs.neutral) { bias = "bearish"; biasStr = bs.bearish; }
  else { bias = "neutral"; biasStr = bs.neutral; }

  const mp = calcMaxPain(chain);
  const dmp = Math.round((mp - spot) * 100) / 100;

  return {
    upsideTarget: Math.round(ut * 100) / 100, upsidePoints: up, upsidePercent: upPct,
    upsideZoneStart: Math.round((nr?.zoneStart ?? ut * 0.99) * 100) / 100,
    upsideZoneEnd: Math.round((nr?.zoneEnd ?? ut * 1.01) * 100) / 100,
    upsideProbability: upProb,
    downsideTarget: Math.round(dt * 100) / 100, downsidePoints: dp, downsidePercent: dpPct,
    downsideZoneStart: Math.round((ns?.zoneStart ?? dt * 0.99) * 100) / 100,
    downsideZoneEnd: Math.round((ns?.zoneEnd ?? dt * 1.01) * 100) / 100,
    downsideProbability: dnProb,
    riskRewardRatio: rr, riskRewardLabel: rrLabel,
    rangeHigh: Math.round(rh * 100) / 100, rangeLow: Math.round(rl * 100) / 100,
    rangeWidth: rw, rangeWidthPercent: spot > 0 ? Math.round((rw / spot) * 10000) / 100 : 0,
    bias, biasStrength: biasStr, biasReason: reasons.length > 0 ? reasons.join(", ") : "Mixed signals",
    maxPainStrike: mp, distanceToMaxPain: dmp,
    distanceToMaxPainPercent: spot > 0 ? Math.round((dmp / spot) * 10000) / 100 : 0,
  };
}

// ============================================================================
// FEATURE 2: STRADDLE PREMIUM TRACKER
// ATM straddle premium = Call LTP + Put LTP at ATM strike
// Expected move = straddle premium as % of spot
// IV Signal: based on absolute IV level relative to typical range
//   Indian equities: <20% = low/contracting, 20-35% = stable, >35% = expanding
// ============================================================================
function calcStraddlePremium(chain: OptionChainRow[], spot: number): StraddlePremium {
  const atmRow = chain.find(r => r.isAtm);
  const callLtp = atmRow?.callLtp ?? 0;
  const putLtp = atmRow?.putLtp ?? 0;
  const totalPremium = Math.round((callLtp + putLtp) * 100) / 100;
  const strike = atmRow?.strikePrice ?? spot;
  const expectedMovePercent = spot > 0 ? Math.round((totalPremium / spot) * 10000) / 100 : 0;
  const upperBreakeven = Math.round((strike + totalPremium) * 100) / 100;
  const lowerBreakeven = Math.round((strike - totalPremium) * 100) / 100;
  const atmCallIv = atmRow?.callIv ?? 0;
  const atmPutIv = atmRow?.putIv ?? 0;
  const avgIv = (atmCallIv + atmPutIv) / 2;
  // IV signal based on absolute IV level
  let ivSignal: "expanding" | "contracting" | "stable" = "stable";
  if (avgIv > 35) ivSignal = "expanding";
  else if (avgIv > 0 && avgIv < 18) ivSignal = "contracting";
  return {
    atmStrike: strike, callLtp, putLtp, totalPremium,
    expectedMovePercent, expectedMovePoints: totalPremium,
    upperBreakeven, lowerBreakeven, ivSignal,
    atmCallIv: Math.round(atmCallIv * 100) / 100,
    atmPutIv: Math.round(atmPutIv * 100) / 100,
  };
}

// ============================================================================
// FEATURE 3: OI PIVOT LEVELS
// Put OI weighted avg = where the bulk of put OI is = institutional support centre
// Call OI weighted avg = where the bulk of call OI is = institutional resistance centre
// Combined pivot = midpoint between put pivot and call pivot (the balance point)
// ============================================================================
function calcOIPivots(chain: OptionChainRow[], spot: number): OIPivots {
  let putWS = 0, putT = 0, callWS = 0, callT = 0;
  for (const r of chain) {
    if (r.putOi > 0) { putWS += r.strikePrice * r.putOi; putT += r.putOi; }
    if (r.callOi > 0) { callWS += r.strikePrice * r.callOi; callT += r.callOi; }
  }
  const putAvg = putT > 0 ? Math.round((putWS / putT) * 100) / 100 : spot;
  const callAvg = callT > 0 ? Math.round((callWS / callT) * 100) / 100 : spot;
  // Combined pivot = midpoint between put and call pivot (not OI-weighted mix)
  // This represents the market's equilibrium point
  const combined = Math.round(((putAvg + callAvg) / 2) * 100) / 100;
  const pivotDist = Math.round((spot - combined) * 100) / 100;
  const pivotDistPct = spot > 0 ? Math.round((pivotDist / spot) * 10000) / 100 : 0;
  let spotVsPivot: "above" | "below" | "at" = "at";
  if (Math.abs(pivotDistPct) < 0.15) spotVsPivot = "at";
  else if (pivotDist > 0) spotVsPivot = "above";
  else spotVsPivot = "below";
  return {
    putOiWeightedAvg: putAvg, callOiWeightedAvg: callAvg,
    combinedPivot: combined, spotVsPivot,
    pivotDistance: pivotDist, pivotDistancePercent: pivotDistPct,
  };
}

// ============================================================================
// FEATURE 4: INSTITUTIONAL ACTIVITY SCORE
// Composite 0-100 score measuring how active institutions are TODAY.
//
// Sub-scores:
//   oiChangeIntensity — absolute OI change as % of total OI (capped at 50%
//     is very active, mapped to 0-100 scale via ×200)
//   pcrShift — how far PCR deviates from 1.0 (deviation × 150, capped)
//   freshWritingRatio — net new OI added today vs total OI (not vs unwinding)
//     This avoids the old bug where positive and negative cancel out to ~50%
//   volumeActivity — total volume / total OI × 10, capped at 100
//     Old formula saturated immediately; now 10:1 volume:OI = 100
//   ivPercentile — ATM IV mapped to percentile (15=low, 25=mid, 40+=high)
// ============================================================================
function calcInstitutionalActivity(chain: OptionChainRow[], _spot: number, pcr: number): InstitutionalActivity {
  const totalOi = chain.reduce((s, r) => s + r.callOi + r.putOi, 0);
  const totalAbsChange = chain.reduce((s, r) => s + Math.abs(r.callChangeOi) + Math.abs(r.putChangeOi), 0);
  const totalVolume = chain.reduce((s, r) => s + r.callVolume + r.putVolume, 0);
  const netNewOi = chain.reduce((s, r) => s + Math.max(0, r.callChangeOi) + Math.max(0, r.putChangeOi), 0);

  // OI change intensity: total absolute change vs total OI
  // 10% change = moderate (score 50), 20%+ = very high (score 100)
  const oiChangeIntensity = totalOi > 0
    ? Math.min(100, Math.round((totalAbsChange / totalOi) * 500))
    : 0;

  // PCR shift from equilibrium
  // PCR of 0.7 or 1.3 = 30% deviation = score 45
  // PCR of 0.5 or 1.5 = 50% deviation = score 75
  const pcrShift = Math.min(100, Math.round(Math.abs(pcr - 1.0) * 150));

  // Fresh writing ratio: new OI as % of total OI (not vs unwinding)
  // 5% fresh = score 50, 10%+ = score 100
  const freshWritingRatio = totalOi > 0
    ? Math.min(100, Math.round((netNewOi / totalOi) * 1000))
    : 0;
  const unwindingRatio = Math.max(0, 100 - freshWritingRatio);

  // Volume activity: volume / OI ratio
  // Liquid stock: volume 5× OI = score 50, 10×+ = score 100
  const volumeActivity = totalOi > 0
    ? Math.min(100, Math.round((totalVolume / totalOi) * 10))
    : (totalVolume > 0 ? 50 : 0);

  // IV percentile using ATM IV
  // Indian equity options: <15% = very low, 15-25 = normal, 25-40 = elevated, >40 = extreme
  const atmRow = chain.find(r => r.isAtm);
  const atmIv = ((atmRow?.callIv ?? 0) + (atmRow?.putIv ?? 0)) / 2;
  let ivPercentile: number;
  if (atmIv <= 0) ivPercentile = 0;
  else if (atmIv <= 15) ivPercentile = Math.round((atmIv / 15) * 25);        // 0-25
  else if (atmIv <= 25) ivPercentile = 25 + Math.round(((atmIv - 15) / 10) * 25); // 25-50
  else if (atmIv <= 40) ivPercentile = 50 + Math.round(((atmIv - 25) / 15) * 30); // 50-80
  else ivPercentile = Math.min(100, 80 + Math.round(((atmIv - 40) / 20) * 20));   // 80-100

  // Composite score
  const score = Math.min(100, Math.max(0, Math.round(
    oiChangeIntensity * 0.30 +
    freshWritingRatio * 0.25 +
    volumeActivity * 0.20 +
    ivPercentile * 0.15 +
    pcrShift * 0.10
  )));

  let verdict: string;
  if (score >= 70) verdict = "Very High Activity";
  else if (score >= 50) verdict = "High Activity";
  else if (score >= 30) verdict = "Moderate Activity";
  else if (score >= 10) verdict = "Low Activity";
  else verdict = "Very Low Activity";

  return {
    score, oiChangeIntensity, pcrShift, freshWritingRatio,
    unwindingRatio, volumeActivity, ivPercentile, verdict,
  };
}

// ============================================================================
// FEATURE 5: OI MIGRATION DETECTION
// Compares where the peak OI was yesterday (prev_oi) vs where it is now.
// prev_oi = oi − changeOi (Upstox gives oi and prev_oi; changeOi = oi − prev_oi)
//
// Significance is based on the fresh OI buildup at the NEW peak strike
// (its change in OI), not the difference between old and new max values.
// ============================================================================
function calcOIMigration(chain: OptionChainRow[], _spot: number): OIMigration {
  let maxPutOi = 0, maxPutStrike = 0;
  let maxPrevPutOi = 0, maxPrevPutStrike = 0;
  let maxCallOi = 0, maxCallStrike = 0;
  let maxPrevCallOi = 0, maxPrevCallStrike = 0;

  for (const r of chain) {
    const prevPut = Math.max(0, r.putOi - r.putChangeOi);
    const prevCall = Math.max(0, r.callOi - r.callChangeOi);
    if (r.putOi > maxPutOi) { maxPutOi = r.putOi; maxPutStrike = r.strikePrice; }
    if (prevPut > maxPrevPutOi) { maxPrevPutOi = prevPut; maxPrevPutStrike = r.strikePrice; }
    if (r.callOi > maxCallOi) { maxCallOi = r.callOi; maxCallStrike = r.strikePrice; }
    if (prevCall > maxPrevCallOi) { maxPrevCallOi = prevCall; maxPrevCallStrike = r.strikePrice; }
  }

  // Helper: get change OI at a specific strike
  const getChangeOi = (strike: number, type: "put" | "call") => {
    const row = chain.find(r => r.strikePrice === strike);
    if (!row) return 0;
    return type === "put" ? row.putChangeOi : row.callChangeOi;
  };

  let putMigration: MigrationEvent | null = null;
  if (maxPrevPutStrike > 0 && maxPutStrike !== maxPrevPutStrike) {
    const dir = maxPutStrike > maxPrevPutStrike ? "up" : "down";
    // OI shifted = fresh OI added at new peak
    const freshAtNew = Math.max(0, getChangeOi(maxPutStrike, "put"));
    const sig = freshAtNew > maxPrevPutOi * 0.2 ? "high"
      : freshAtNew > maxPrevPutOi * 0.05 ? "medium" : "low";
    putMigration = {
      fromStrike: maxPrevPutStrike, toStrike: maxPutStrike,
      direction: dir, oiShifted: freshAtNew, significance: sig,
    };
  }

  let callMigration: MigrationEvent | null = null;
  if (maxPrevCallStrike > 0 && maxCallStrike !== maxPrevCallStrike) {
    const dir = maxCallStrike > maxPrevCallStrike ? "up" : "down";
    const freshAtNew = Math.max(0, getChangeOi(maxCallStrike, "call"));
    const sig = freshAtNew > maxPrevCallOi * 0.2 ? "high"
      : freshAtNew > maxPrevCallOi * 0.05 ? "medium" : "low";
    callMigration = {
      fromStrike: maxPrevCallStrike, toStrike: maxCallStrike,
      direction: dir, oiShifted: freshAtNew, significance: sig,
    };
  }

  const parts: string[] = [];
  if (putMigration) {
    parts.push(`Support wall shifted ${putMigration.direction} from ₹${putMigration.fromStrike} → ₹${putMigration.toStrike} (+${putMigration.oiShifted.toLocaleString()} fresh OI, ${putMigration.significance})`);
  }
  if (callMigration) {
    parts.push(`Resistance wall shifted ${callMigration.direction} from ₹${callMigration.fromStrike} → ₹${callMigration.toStrike} (+${callMigration.oiShifted.toLocaleString()} fresh OI, ${callMigration.significance})`);
  }
  if (putMigration?.direction === "up" && callMigration?.direction === "up") {
    parts.push("→ Bullish: both walls moving up");
  } else if (putMigration?.direction === "down" && callMigration?.direction === "down") {
    parts.push("→ Bearish: both walls moving down");
  } else if (putMigration?.direction === "up" && callMigration?.direction === "down") {
    parts.push("→ Range narrowing: squeeze possible");
  } else if (putMigration?.direction === "down" && callMigration?.direction === "up") {
    parts.push("→ Range expanding: breakout expected");
  }
  if (!putMigration && !callMigration) parts.push("No OI migration — peak levels stable since previous session");

  return { putMigration, callMigration, interpretation: parts.join(". ") };
}

// ============================================================================
// FEATURE 7: IV SKEW ANALYSIS
// Compare average OTM Put IV vs average OTM Call IV at equal distances from ATM.
// Use RELATIVE skew (percentage difference from ATM IV, not absolute points)
// because Indian stocks have IVs from 15% to 80%+, making absolute thresholds useless.
//
// Skew direction tells you where the FEAR is:
//   Put skew = institutions buying puts for downside protection = bearish hedging
//   Call skew = institutions buying calls for upside exposure = bullish fear/FOMO
// ============================================================================
function calcIVSkew(chain: OptionChainRow[], spot: number): IVSkew {
  const atmRow = chain.find(r => r.isAtm);
  const atmStrike = atmRow?.strikePrice ?? spot;
  const atmCallIv = atmRow?.callIv ?? 0;
  const atmPutIv = atmRow?.putIv ?? 0;
  const atmIv = (atmCallIv + atmPutIv) / 2;

  // Collect OTM IVs near ATM (nearest 3 on each side for tighter comparison)
  const sorted = [...chain].sort((a, b) => a.strikePrice - b.strikePrice);
  const putIvs: number[] = [];
  const callIvs: number[] = [];

  for (const r of sorted) {
    if (r.strikePrice < atmStrike && r.putIv > 0 && r.putOi > 0) putIvs.push(r.putIv);
    if (r.strikePrice > atmStrike && r.callIv > 0 && r.callOi > 0) callIvs.push(r.callIv);
  }

  // Nearest 3 OTM on each side (closest to ATM)
  const nearPutIvs = putIvs.slice(-3);
  const nearCallIvs = callIvs.slice(0, 3);

  const avgPutIv = nearPutIvs.length > 0 ? nearPutIvs.reduce((s, v) => s + v, 0) / nearPutIvs.length : atmIv;
  const avgCallIv = nearCallIvs.length > 0 ? nearCallIvs.reduce((s, v) => s + v, 0) / nearCallIvs.length : atmIv;

  // Absolute skew (points above/below ATM IV)
  const putSkew = Math.round((avgPutIv - atmIv) * 100) / 100;
  const callSkew = Math.round((avgCallIv - atmIv) * 100) / 100;

  // Relative skew (% difference from ATM IV) — this is scale-independent
  const relPutSkew = atmIv > 0 ? (avgPutIv - atmIv) / atmIv * 100 : 0;
  const relCallSkew = atmIv > 0 ? (avgCallIv - atmIv) / atmIv * 100 : 0;
  const relDiff = relPutSkew - relCallSkew;

  // Direction: >5% relative difference is meaningful
  let skewDirection: "put_skew" | "call_skew" | "neutral" = "neutral";
  if (relDiff > 5) skewDirection = "put_skew";
  else if (relDiff < -5) skewDirection = "call_skew";

  // Intensity: 0-100 based on relative difference
  const skewIntensity = Math.min(100, Math.round(Math.abs(relDiff) * 3));

  let interpretation: string;
  if (skewDirection === "put_skew") {
    interpretation = `OTM Put IV ${relPutSkew.toFixed(1)}% above ATM (avg ${avgPutIv.toFixed(1)}% vs ATM ${atmIv.toFixed(1)}%) — downside protection demand (bearish hedging)`;
  } else if (skewDirection === "call_skew") {
    interpretation = `OTM Call IV ${Math.abs(relCallSkew).toFixed(1)}% above ATM (avg ${avgCallIv.toFixed(1)}% vs ATM ${atmIv.toFixed(1)}%) — upside demand (bullish hedging)`;
  } else {
    interpretation = `IV balanced — Put avg ${avgPutIv.toFixed(1)}%, Call avg ${avgCallIv.toFixed(1)}%, ATM ${atmIv.toFixed(1)}%. No directional fear`;
  }

  return {
    atmIv: Math.round(atmIv * 100) / 100,
    putSkew, callSkew, skewDirection, skewIntensity, interpretation,
  };
}

// ============================================================================
// MAIN EXPORT
// ============================================================================
export function analyzeOptionChain(
  rawData: UpstoxOptionChainRow[],
  symbol: string,
  supW: ScoringWeights = DEFAULT_SUPPORT_WEIGHTS,
  resW: ScoringWeights = DEFAULT_RESISTANCE_WEIGHTS,
  marketData?: MarketData,
): StockAnalysis {
  if (!rawData?.length) throw new Error("No option chain data available");

  const spot = rawData[0].underlying_spot_price;
  const expiry = rawData[0].expiry;
  const chain = buildChain(rawData, spot);
  const atm = chain.find(r => r.isAtm)?.strikePrice ?? spot;

  const mkt: MarketData = marketData ?? {
    ltp: spot, open: spot, high: spot, low: spot, close: spot, volume: 0,
    bidPrice: spot * 0.999, askPrice: spot * 1.001, bidQty: 0, askQty: 0,
    totalBuyQty: 0, totalSellQty: 0,
  };

  const supports = detectSupports(chain, spot, mkt, supW);
  const resistances = detectResistances(chain, spot, mkt, resW);
  const alerts = generateAlerts(supports, resistances);

  const totalCallOi = chain.reduce((s, r) => s + r.callOi, 0);
  const totalPutOi = chain.reduce((s, r) => s + r.putOi, 0);
  const pcr = totalCallOi > 0 ? totalPutOi / totalCallOi : 0;
  const expectedMove = calcExpectedMove(spot, supports, resistances, chain, pcr);

  // New features
  const straddlePremium = calcStraddlePremium(chain, spot);
  const oiPivots = calcOIPivots(chain, spot);
  const institutionalActivity = calcInstitutionalActivity(chain, spot, pcr);
  const oiMigration = calcOIMigration(chain, spot);
  const ivSkew = calcIVSkew(chain, spot);

  return {
    symbol, currentPrice: spot, priceChange: 0, priceChangePercent: 0,
    lastUpdated: new Date().toISOString(),
    marketStatus: isMarketOpen() ? "Market Open" : "Market Closed",
    optionChain: chain, supports, resistances, alerts,
    pcr: Math.round(pcr * 100) / 100, atmStrike: atm,
    totalCallOi, totalPutOi,
    totalCallChangeOi: chain.reduce((s, r) => s + r.callChangeOi, 0),
    totalPutChangeOi: chain.reduce((s, r) => s + r.putChangeOi, 0),
    expiryDate: expiry, expectedMove,
    straddlePremium, oiPivots, institutionalActivity, oiMigration, ivSkew,
    // Liquidity is computed in the API route after market quote fetch
    // Default placeholder that gets overwritten
    liquidityIntelligence: {
      bidStrength: 50, askStrength: 50, liquidityImbalance: 0, depthScore: 50,
      absorptionStatus: { buyerAbsorption: false, sellerAbsorption: false, absorptionSide: "none" as const, intensity: 0, description: "Awaiting market depth data" },
      withdrawalStatus: { bidWithdrawal: false, askWithdrawal: false, withdrawalSide: "none" as const, intensity: 0, description: "Awaiting market depth data" },
      breakoutProbability: 20, breakdownProbability: 20,
      supportLiquidityConfidence: 50, resistanceLiquidityConfidence: 50,
      finalSupportConfidence: supports[0]?.confidence ?? 50,
      finalResistanceConfidence: resistances[0]?.confidence ?? 50,
      supportVerdict: "Awaiting depth data", resistanceVerdict: "Awaiting depth data",
      aiDecision: "Liquidity analysis requires market depth data",
      depthBuyLevels: [], depthSellLevels: [],
    },
  };
}

function isMarketOpen(): boolean {
  const now = new Date();
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const d = ist.getDay(), h = ist.getHours(), m = ist.getMinutes();
  const t = h * 60 + m;
  if (d === 0 || d === 6) return false;
  return t >= 555 && t <= 930; // 9:15–15:30 IST
}
