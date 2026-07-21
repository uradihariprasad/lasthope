/**
 * ============================================================================
 * INSTITUTIONAL LIQUIDITY INTELLIGENCE ENGINE
 * ============================================================================
 *
 * This module is a CONFIRMATION LAYER that sits on top of the existing
 * Option Chain S/R engine. It never replaces the existing analysis.
 *
 * HOW IT WORKS:
 *
 * 1. The OI engine detects S/R zones from option chain positioning.
 * 2. This engine reads live bid/ask market depth data and determines:
 *    - Are buyers actually defending the support zone?
 *    - Are sellers actually defending the resistance zone?
 *    - Is liquidity building (walls getting thicker)?
 *    - Is liquidity drying (walls getting thinner)?
 *    - Is absorption happening (one side absorbing the other)?
 *
 * 3. The final confidence blends:
 *    - 70% from the existing OI engine (primary signal)
 *    - 30% from this liquidity engine (confirmation signal)
 *
 * MARKET LOGIC:
 *
 * Bid/Ask data reveals real-time order flow:
 *   - If bid qty >> ask qty near support → buyers defending → support confirmed
 *   - If ask qty >> bid qty near resistance → sellers defending → resistance confirmed
 *   - If large bid qty but price still falling → buyer absorption failing → breakdown risk
 *   - If large ask qty but price still rising → seller absorption failing → breakout risk
 *   - If bid qty suddenly drops → liquidity withdrawal → support weakening
 *   - If ask qty suddenly drops → liquidity withdrawal → resistance weakening
 *
 * ============================================================================
 */

import type {
  MarketData,
  MarketDepthData,
  MarketDepthLevel,
  LiquidityIntelligence,
  AbsorptionStatus,
  WithdrawalStatus,
  SupportLevel,
  ResistanceLevel,
} from "./types";

// ============================================================================
// CONFIGURATION
// ============================================================================
const LIQ_CONFIG = {
  // Blend weights: how much the liquidity engine influences final confidence
  OI_ENGINE_WEIGHT: 0.70,        // 70% from existing OI engine
  LIQUIDITY_ENGINE_WEIGHT: 0.30, // 30% from liquidity engine
  
  // Imbalance thresholds
  STRONG_BUYER_THRESHOLD: 0.30,  // 30% more bids than asks = strong buyers
  STRONG_SELLER_THRESHOLD: 0.30, // 30% more asks than bids = strong sellers
  
  // Absorption: price must not move more than this % while orders accumulate
  ABSORPTION_PRICE_TOLERANCE: 0.002, // 0.2% price tolerance
  
  // Depth score: how to weight each level (8 levels)
  DEPTH_LEVEL_WEIGHTS: [0.22, 0.17, 0.14, 0.12, 0.10, 0.10, 0.08, 0.07],
  DEPTH_LEVELS: 8,
};

// ============================================================================
// 1. BID STRENGTH
// bidStrength = bidQty / (bidQty + askQty) × 100
// 50 = balanced, 80+ = strong buyers, 20- = strong sellers
// ============================================================================
function calculateBidStrength(mkt: MarketData, depth: MarketDepthData): number {
  // Use total book depth (all 5 levels) not just L1
  const totalBid = depth.totalBuyQty || mkt.totalBuyQty || mkt.bidQty || 0;
  const totalAsk = depth.totalSellQty || mkt.totalSellQty || mkt.askQty || 0;
  const total = totalBid + totalAsk;
  if (total === 0) return 50; // No data = neutral
  return Math.round((totalBid / total) * 100);
}

// ============================================================================
// 2. ASK STRENGTH
// askStrength = askQty / (bidQty + askQty) × 100
// ============================================================================
function calculateAskStrength(mkt: MarketData, depth: MarketDepthData): number {
  const totalBid = depth.totalBuyQty || mkt.totalBuyQty || mkt.bidQty || 0;
  const totalAsk = depth.totalSellQty || mkt.totalSellQty || mkt.askQty || 0;
  const total = totalBid + totalAsk;
  if (total === 0) return 50;
  return Math.round((totalAsk / total) * 100);
}

// ============================================================================
// 3. LIQUIDITY IMBALANCE
// (bidQty - askQty) / (bidQty + askQty) × 100
// Returns -100 (strong sellers) to +100 (strong buyers)
// ============================================================================
function calculateLiquidityImbalance(mkt: MarketData, depth: MarketDepthData): number {
  const totalBid = depth.totalBuyQty || mkt.totalBuyQty || mkt.bidQty || 0;
  const totalAsk = depth.totalSellQty || mkt.totalSellQty || mkt.askQty || 0;
  const total = totalBid + totalAsk;
  if (total === 0) return 0;
  return Math.round(((totalBid - totalAsk) / total) * 100);
}

// ============================================================================
// 4. MULTI-LEVEL MARKET DEPTH SCORE
// Analyzes all 5 levels of market depth to create a quality score.
// Considers: quantity distribution across levels, bid/ask balance per level,
// and whether orders are concentrated at L1 (spoofing risk) or spread (genuine).
// ============================================================================
function calculateDepthScore(depth: MarketDepthData): number {
  const weights = LIQ_CONFIG.DEPTH_LEVEL_WEIGHTS;
  
  if (depth.buy.length === 0 && depth.sell.length === 0) return 50;
  
  let weightedBidScore = 0;
  let weightedAskScore = 0;
  let totalWeight = 0;
  
  const maxLevels = Math.max(depth.buy.length, depth.sell.length);
  
  for (let i = 0; i < Math.min(maxLevels, LIQ_CONFIG.DEPTH_LEVELS); i++) {
    const w = weights[i] ?? 0.05;
    const bidQty = depth.buy[i]?.quantity ?? 0;
    const askQty = depth.sell[i]?.quantity ?? 0;
    const levelTotal = bidQty + askQty;
    
    if (levelTotal > 0) {
      // Score each level: how balanced or skewed is it
      const bidRatio = bidQty / levelTotal;
      weightedBidScore += bidRatio * w * 100;
      weightedAskScore += (1 - bidRatio) * w * 100;
      totalWeight += w;
    }
  }
  
  if (totalWeight === 0) return 50;
  
  // Normalize
  const normalizedBid = weightedBidScore / totalWeight;
  const normalizedAsk = weightedAskScore / totalWeight;
  
  // Depth quality: penalize if orders are only at L1 (potential spoofing)
  const l1BidQty = depth.buy[0]?.quantity ?? 0;
  const l1AskQty = depth.sell[0]?.quantity ?? 0;
  const l1Concentration = (l1BidQty + l1AskQty) / Math.max(depth.totalBuyQty + depth.totalSellQty, 1);
  
  // If >80% of orders at L1, reduce score (spoofing risk)
  const concentrationPenalty = l1Concentration > 0.8 ? 0.7 : l1Concentration > 0.6 ? 0.85 : 1.0;
  
  // Score is the strength of the dominant side, adjusted for concentration
  const dominantScore = Math.max(normalizedBid, normalizedAsk);
  return Math.round(dominantScore * concentrationPenalty);
}

// ============================================================================
// 5. ABSORPTION DETECTION
// 
// Buyer Absorption: Large SELL orders hitting the book, but price NOT falling.
//   This means buyers are absorbing all selling pressure → support strengthening.
//
// Seller Absorption: Large BUY orders hitting the book, but price NOT rising.
//   This means sellers are absorbing all buying pressure → resistance strengthening.
//
// Detection uses: ask qty dominance + stable/rising price (buyer absorption)
//                 bid qty dominance + stable/falling price (seller absorption)
// ============================================================================
function detectAbsorption(mkt: MarketData, depth: MarketDepthData): AbsorptionStatus {
  const totalBid = depth.totalBuyQty || mkt.totalBuyQty || mkt.bidQty || 0;
  const totalAsk = depth.totalSellQty || mkt.totalSellQty || mkt.askQty || 0;
  const total = totalBid + totalAsk;
  
  const result: AbsorptionStatus = {
    buyerAbsorption: false,
    sellerAbsorption: false,
    absorptionSide: "none",
    intensity: 0,
    description: "No absorption detected",
  };
  
  if (total === 0 || mkt.ltp <= 0) return result;
  
  const imbalance = (totalBid - totalAsk) / total;
  const priceVsOpen = mkt.open > 0 ? (mkt.ltp - mkt.open) / mkt.open : 0;
  const priceVsClose = mkt.close > 0 ? (mkt.ltp - mkt.close) / mkt.close : 0;
  const priceTolerance = LIQ_CONFIG.ABSORPTION_PRICE_TOLERANCE;
  
  // Buyer Absorption: sellers dominate book but price not falling
  // askQty > bidQty significantly, but price stable or rising
  if (imbalance < -LIQ_CONFIG.STRONG_SELLER_THRESHOLD) {
    // Sellers dominate the book
    if (priceVsClose >= -priceTolerance) {
      // Price holding or rising despite sell pressure
      result.buyerAbsorption = true;
      result.absorptionSide = "buyers";
      result.intensity = Math.min(100, Math.round(Math.abs(imbalance) * 150));
      result.description = "Buyers absorbing heavy selling — support being defended";
    }
  }
  
  // Seller Absorption: buyers dominate book but price not rising
  if (imbalance > LIQ_CONFIG.STRONG_BUYER_THRESHOLD) {
    if (priceVsClose <= priceTolerance) {
      result.sellerAbsorption = true;
      result.absorptionSide = "sellers";
      result.intensity = Math.min(100, Math.round(Math.abs(imbalance) * 150));
      result.description = "Sellers absorbing heavy buying — resistance being defended";
    }
  }
  
  return result;
}

// ============================================================================
// 6. LIQUIDITY WITHDRAWAL DETECTION
//
// Bid Withdrawal: bid qty low relative to ask + price falling
//   → Support liquidity drying up → breakdown risk
//
// Ask Withdrawal: ask qty low relative to bid + price rising
//   → Resistance liquidity drying up → breakout risk
// ============================================================================
function detectWithdrawal(mkt: MarketData, depth: MarketDepthData): WithdrawalStatus {
  const totalBid = depth.totalBuyQty || mkt.totalBuyQty || mkt.bidQty || 0;
  const totalAsk = depth.totalSellQty || mkt.totalSellQty || mkt.askQty || 0;
  const total = totalBid + totalAsk;
  
  const result: WithdrawalStatus = {
    bidWithdrawal: false,
    askWithdrawal: false,
    withdrawalSide: "none",
    intensity: 0,
    description: "Liquidity stable",
  };
  
  if (total === 0) return result;
  
  const bidRatio = totalBid / total;
  const askRatio = totalAsk / total;
  const priceDirection = mkt.close > 0 ? (mkt.ltp - mkt.close) / mkt.close : 0;
  
  // Bid withdrawal: very low bid qty + price falling
  if (bidRatio < 0.30 && priceDirection < -0.001) {
    result.bidWithdrawal = true;
    result.withdrawalSide = "bid";
    result.intensity = Math.min(100, Math.round((0.30 - bidRatio) * 300));
    result.description = "Bid liquidity drying — buyers retreating — support weakening";
  }
  
  // Ask withdrawal: very low ask qty + price rising
  if (askRatio < 0.30 && priceDirection > 0.001) {
    result.askWithdrawal = true;
    result.withdrawalSide = "ask";
    result.intensity = Math.min(100, Math.round((0.30 - askRatio) * 300));
    result.description = "Ask liquidity drying — sellers retreating — resistance weakening";
  }
  
  return result;
}

// ============================================================================
// 7. BREAKOUT / BREAKDOWN PROBABILITY
//
// Breakout (price breaks above resistance):
//   - Ask liquidity drying → sellers retreating
//   - Strong bid imbalance → buyers pushing
//   - Weak resistance OI
//
// Breakdown (price breaks below support):
//   - Bid liquidity drying → buyers retreating
//   - Strong ask imbalance → sellers pushing
//   - Weak support OI
// ============================================================================
function calculateBreakoutProbability(
  askStrength: number,
  imbalance: number,
  withdrawal: WithdrawalStatus,
  absorption: AbsorptionStatus,
  resistanceStrength: number,
): number {
  let prob = 20; // base probability
  
  // Ask liquidity weak → easier to break
  if (askStrength < 35) prob += 20;
  else if (askStrength < 45) prob += 10;
  
  // Strong buying imbalance → buyers pushing
  if (imbalance > 40) prob += 20;
  else if (imbalance > 20) prob += 10;
  
  // Ask withdrawal detected
  if (withdrawal.askWithdrawal) prob += 15 + Math.round(withdrawal.intensity * 0.1);
  
  // No seller absorption (sellers NOT defending)
  if (!absorption.sellerAbsorption) prob += 5;
  
  // Weak resistance OI
  if (resistanceStrength < 40) prob += 15;
  else if (resistanceStrength < 60) prob += 5;
  
  return Math.min(95, Math.max(5, prob));
}

function calculateBreakdownProbability(
  bidStrength: number,
  imbalance: number,
  withdrawal: WithdrawalStatus,
  absorption: AbsorptionStatus,
  supportStrength: number,
): number {
  let prob = 20;
  
  if (bidStrength < 35) prob += 20;
  else if (bidStrength < 45) prob += 10;
  
  if (imbalance < -40) prob += 20;
  else if (imbalance < -20) prob += 10;
  
  if (withdrawal.bidWithdrawal) prob += 15 + Math.round(withdrawal.intensity * 0.1);
  
  if (!absorption.buyerAbsorption) prob += 5;
  
  if (supportStrength < 40) prob += 15;
  else if (supportStrength < 60) prob += 5;
  
  return Math.min(95, Math.max(5, prob));
}

// ============================================================================
// 8. GENERATE VERDICT LABELS
// ============================================================================
function generateSupportVerdict(
  finalConf: number,
  absorption: AbsorptionStatus,
  withdrawal: WithdrawalStatus,
  bidStrength: number,
): string {
  if (withdrawal.bidWithdrawal) return "Support Weakening — Liquidity Drying";
  if (absorption.buyerAbsorption && finalConf >= 75) return "Support Confirmed — Buyers Absorbing Sellers";
  if (absorption.buyerAbsorption) return "Support Defended — Buyer Absorption Active";
  if (finalConf >= 80) return "Support Confirmed — Strong Bid Liquidity";
  if (finalConf >= 60) return "Support Stable — Adequate Liquidity";
  if (bidStrength < 35) return "Support At Risk — Bid Liquidity Weak";
  if (finalConf >= 40) return "Support Fragile — Monitor Closely";
  return "Support Unconfirmed — Insufficient Liquidity";
}

function generateResistanceVerdict(
  finalConf: number,
  absorption: AbsorptionStatus,
  withdrawal: WithdrawalStatus,
  askStrength: number,
): string {
  if (withdrawal.askWithdrawal) return "Resistance Weakening — Sellers Retreating";
  if (absorption.sellerAbsorption && finalConf >= 75) return "Resistance Confirmed — Sellers Absorbing Buyers";
  if (absorption.sellerAbsorption) return "Resistance Defended — Seller Absorption Active";
  if (finalConf >= 80) return "Resistance Confirmed — Strong Ask Liquidity";
  if (finalConf >= 60) return "Resistance Stable — Adequate Liquidity";
  if (askStrength < 35) return "Resistance At Risk — Ask Liquidity Weak";
  if (finalConf >= 40) return "Resistance Fragile — Monitor Closely";
  return "Resistance Unconfirmed — Insufficient Liquidity";
}

function generateAIDecision(
  imbalance: number,
  absorption: AbsorptionStatus,
  withdrawal: WithdrawalStatus,
  breakoutProb: number,
  breakdownProb: number,
  bidStrength: number,
  askStrength: number,
): string {
  const parts: string[] = [];
  
  // Imbalance signal
  if (imbalance > 30) parts.push("Buyers dominating order book");
  else if (imbalance < -30) parts.push("Sellers dominating order book");
  else parts.push("Order book balanced");
  
  // Absorption
  if (absorption.buyerAbsorption) parts.push("Buyer absorption active (support defended)");
  if (absorption.sellerAbsorption) parts.push("Seller absorption active (resistance defended)");
  
  // Withdrawal
  if (withdrawal.bidWithdrawal) parts.push("⚠ Bid liquidity withdrawing");
  if (withdrawal.askWithdrawal) parts.push("⚠ Ask liquidity withdrawing");
  
  // Probabilities
  if (breakoutProb >= 70) parts.push(`Breakout probability HIGH (${breakoutProb}%)`);
  else if (breakdownProb >= 70) parts.push(`Breakdown probability HIGH (${breakdownProb}%)`);
  
  // Bid/Ask strength
  if (bidStrength >= 65) parts.push("Strong bid support present");
  if (askStrength >= 65) parts.push("Strong ask resistance present");
  
  return parts.join(". ");
}

// ============================================================================
// MAIN EXPORT: ANALYZE LIQUIDITY
// ============================================================================
export function analyzeLiquidity(
  mkt: MarketData,
  depth: MarketDepthData,
  supports: SupportLevel[],
  resistances: ResistanceLevel[],
): LiquidityIntelligence {
  
  // Core calculations
  const bidStrength = calculateBidStrength(mkt, depth);
  const askStrength = calculateAskStrength(mkt, depth);
  const liquidityImbalance = calculateLiquidityImbalance(mkt, depth);
  const depthScore = calculateDepthScore(depth);
  
  // Detection
  const absorptionStatus = detectAbsorption(mkt, depth);
  const withdrawalStatus = detectWithdrawal(mkt, depth);
  
  // Get existing engine confidence for blending
  const existingSupportConf = supports[0]?.confidence ?? 50;
  const existingResistanceConf = resistances[0]?.confidence ?? 50;
  const supportOiStrength = supports[0]?.strength ?? 50;
  const resistanceOiStrength = resistances[0]?.strength ?? 50;
  
  // Probabilities
  const breakoutProbability = calculateBreakoutProbability(
    askStrength, liquidityImbalance, withdrawalStatus, absorptionStatus, resistanceOiStrength
  );
  const breakdownProbability = calculateBreakdownProbability(
    bidStrength, liquidityImbalance, withdrawalStatus, absorptionStatus, supportOiStrength
  );
  
  // Liquidity-specific confidence
  // For support: high bid strength + buyer absorption → high confidence
  let supportLiqConf = 50;
  supportLiqConf += (bidStrength - 50) * 0.6;  // bid strength contribution
  if (absorptionStatus.buyerAbsorption) supportLiqConf += 15;
  if (withdrawalStatus.bidWithdrawal) supportLiqConf -= 20;
  supportLiqConf += (depthScore - 50) * 0.2;
  supportLiqConf = Math.min(100, Math.max(0, Math.round(supportLiqConf)));
  
  // For resistance: high ask strength + seller absorption → high confidence
  let resistanceLiqConf = 50;
  resistanceLiqConf += (askStrength - 50) * 0.6;
  if (absorptionStatus.sellerAbsorption) resistanceLiqConf += 15;
  if (withdrawalStatus.askWithdrawal) resistanceLiqConf -= 20;
  resistanceLiqConf += (depthScore - 50) * 0.2;
  resistanceLiqConf = Math.min(100, Math.max(0, Math.round(resistanceLiqConf)));
  
  // BLEND: 70% existing OI engine + 30% liquidity engine
  const finalSupportConf = Math.round(
    existingSupportConf * LIQ_CONFIG.OI_ENGINE_WEIGHT +
    supportLiqConf * LIQ_CONFIG.LIQUIDITY_ENGINE_WEIGHT
  );
  const finalResistanceConf = Math.round(
    existingResistanceConf * LIQ_CONFIG.OI_ENGINE_WEIGHT +
    resistanceLiqConf * LIQ_CONFIG.LIQUIDITY_ENGINE_WEIGHT
  );
  
  // Generate verdicts
  const supportVerdict = generateSupportVerdict(finalSupportConf, absorptionStatus, withdrawalStatus, bidStrength);
  const resistanceVerdict = generateResistanceVerdict(finalResistanceConf, absorptionStatus, withdrawalStatus, askStrength);
  const aiDecision = generateAIDecision(liquidityImbalance, absorptionStatus, withdrawalStatus, breakoutProbability, breakdownProbability, bidStrength, askStrength);
  
  return {
    bidStrength,
    askStrength,
    liquidityImbalance,
    depthScore,
    absorptionStatus,
    withdrawalStatus,
    breakoutProbability,
    breakdownProbability,
    supportLiquidityConfidence: supportLiqConf,
    resistanceLiquidityConfidence: resistanceLiqConf,
    finalSupportConfidence: finalSupportConf,
    finalResistanceConfidence: finalResistanceConf,
    supportVerdict,
    resistanceVerdict,
    aiDecision,
    depthBuyLevels: depth.buy,
    depthSellLevels: depth.sell,
  };
}

/**
 * Build MarketDepthData from Upstox quote response.
 * Upstox provides depth.buy[] and depth.sell[] with {price, quantity, orders}.
 */
export function buildMarketDepth(quote: Record<string, unknown> | null): MarketDepthData {
  const empty: MarketDepthData = {
    buy: [], sell: [], totalBuyQty: 0, totalSellQty: 0,
  };
  if (!quote) return empty;
  
  const depthData = quote.depth as { buy?: Array<{price?:number;quantity?:number;orders?:number}>; sell?: Array<{price?:number;quantity?:number;orders?:number}> } | undefined;
  if (!depthData) return empty;
  
  const buy: MarketDepthLevel[] = (depthData.buy ?? []).map(b => ({
    price: b.price ?? 0, quantity: b.quantity ?? 0, orders: b.orders ?? 0,
  })).filter(b => b.quantity > 0);
  
  const sell: MarketDepthLevel[] = (depthData.sell ?? []).map(s => ({
    price: s.price ?? 0, quantity: s.quantity ?? 0, orders: s.orders ?? 0,
  })).filter(s => s.quantity > 0);
  
  const totalBuyQty = (quote.total_buy_quantity as number) ?? buy.reduce((s, b) => s + b.quantity, 0);
  const totalSellQty = (quote.total_sell_quantity as number) ?? sell.reduce((s, b) => s + b.quantity, 0);
  
  return { buy, sell, totalBuyQty, totalSellQty };
}
