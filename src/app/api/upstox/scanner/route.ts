import { NextRequest, NextResponse } from "next/server";
import { FNO_STOCKS } from "@/lib/fno-instruments";

/**
 * AI Institutional Momentum Scanner
 *
 * Architecture:
 *   1. Batch-fetch full market quotes for all F&O stocks (50 per request,
 *      Upstox allows up to 500 instrument keys per call).
 *   2. For each stock compute Bull Score, Bear Score, Trend Quality,
 *      AI Confidence using ONLY live market data: OHLC, volume, bid/ask depth.
 *   3. Return top 10 bullish + top 10 bearish sorted by AI Confidence.
 *
 * OI-based analysis is NOT done here (would require 180+ separate option
 * chain API calls and hit rate limits). Instead, the "Explain" button on
 * each stock triggers a per-stock option chain fetch on demand.
 */

// ============================================================================
// TYPES
// ============================================================================
interface ScanStock {
  symbol: string;
  name: string;
  instrumentKey: string;
  ltp: number;
  change: number;
  changePct: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  totalBuyQty: number;
  totalSellQty: number;
  bullScore: number;
  bearScore: number;
  trendQuality: number;
  aiConfidence: number;
  trendStage: string;
  signal: string;
  signalColor: string;
  reasons: string[];
}

// ============================================================================
// MOMENTUM ENGINE
// ============================================================================

function analyzeMomentum(
  ltp: number, open: number, high: number, low: number, close: number,
  volume: number, totalBuyQty: number, totalSellQty: number,
): {
  bullScore: number; bearScore: number; trendQuality: number;
  aiConfidence: number; trendStage: string; signal: string;
  signalColor: string; reasons: string[];
} {
  let bull = 0, bear = 0;
  const reasons: string[] = [];
  const dayRange = high - low;
  const totalQty = totalBuyQty + totalSellQty;

  // ── 1. MARKET STRUCTURE (25 points) ─────────────────────────────
  // Higher high + higher low vs previous close = trend structure
  if (close > 0) {
    const hhFactor = (high - close) / close;  // how far above prev close
    const hlFactor = (low - close) / close;   // how far low is from prev close

    if (hhFactor > 0.005 && hlFactor > -0.002) {
      // Higher high AND higher low (or held)
      const pts = Math.min(25, Math.round(hhFactor * 1500));
      bull += pts;
      if (pts >= 15) reasons.push("Higher highs & higher lows");
    } else if (hhFactor > 0.002) {
      bull += Math.min(15, Math.round(hhFactor * 1000));
    }

    if (hhFactor < -0.002 && hlFactor < -0.005) {
      const pts = Math.min(25, Math.round(Math.abs(hlFactor) * 1500));
      bear += pts;
      if (pts >= 15) reasons.push("Lower highs & lower lows");
    } else if (hlFactor < -0.002) {
      bear += Math.min(15, Math.round(Math.abs(hlFactor) * 1000));
    }
  }

  // ── 2. PRICE ACTION — Candle Analysis (20 points) ──────────────
  if (dayRange > 0) {
    const bodyTop = Math.max(open, ltp);
    const bodyBot = Math.min(open, ltp);
    const upperWick = high - bodyTop;
    const lowerWick = bodyBot - low;
    const body = bodyTop - bodyBot;

    // Position in range: 1 = at high, 0 = at low
    const pos = (ltp - low) / dayRange;

    if (pos > 0.75) {
      const pts = Math.min(15, Math.round(pos * 18));
      bull += pts;
      reasons.push(`Closing near day's high (${Math.round(pos * 100)}%)`);
    } else if (pos < 0.25) {
      const pts = Math.min(15, Math.round((1 - pos) * 18));
      bear += pts;
      reasons.push(`Closing near day's low (${Math.round(pos * 100)}%)`);
    }

    // Rejection wicks
    if (lowerWick > body * 1.5 && ltp > open) {
      bull += 5;
      reasons.push("Bullish rejection wick");
    }
    if (upperWick > body * 1.5 && ltp < open) {
      bear += 5;
      reasons.push("Bearish rejection wick");
    }
  }

  // ── 3. LIQUIDITY — Bid/Ask Imbalance (25 points) ──────────────
  if (totalQty > 0) {
    const buyRatio = totalBuyQty / totalQty;
    const sellRatio = totalSellQty / totalQty;

    if (buyRatio > 0.62) {
      const pts = Math.min(25, Math.round((buyRatio - 0.5) * 200));
      bull += pts;
      reasons.push(`Bid dominance ${Math.round(buyRatio * 100)}%`);
    } else if (buyRatio > 0.55) {
      bull += Math.min(12, Math.round((buyRatio - 0.5) * 200));
    }

    if (sellRatio > 0.62) {
      const pts = Math.min(25, Math.round((sellRatio - 0.5) * 200));
      bear += pts;
      reasons.push(`Ask dominance ${Math.round(sellRatio * 100)}%`);
    } else if (sellRatio > 0.55) {
      bear += Math.min(12, Math.round((sellRatio - 0.5) * 200));
    }
  }

  // ── 4. PRICE CHANGE STRENGTH (15 points) ───────────────────────
  if (close > 0) {
    const pctChg = ((ltp - close) / close) * 100;
    if (pctChg > 0) {
      const pts = Math.min(15, Math.round(pctChg * 5));
      bull += pts;
      if (pctChg > 1.5) reasons.push(`Strong +${pctChg.toFixed(1)}% move`);
    } else {
      const pts = Math.min(15, Math.round(Math.abs(pctChg) * 5));
      bear += pts;
      if (pctChg < -1.5) reasons.push(`Strong ${pctChg.toFixed(1)}% move`);
    }
  }

  // ── 5. VOLUME CONFIRMATION (15 points) ─────────────────────────
  // Volume above 0 with directional move = confirmation
  if (volume > 0 && close > 0) {
    const pctChg = ((ltp - close) / close) * 100;
    if (pctChg > 0.3) {
      bull += 10;
      reasons.push("Volume supporting up move");
    } else if (pctChg < -0.3) {
      bear += 10;
      reasons.push("Volume supporting down move");
    }
    // Any significant volume adds 5 to the dominant side
    if (bull > bear) bull += 5;
    else if (bear > bull) bear += 5;
  }

  // ── CLAMP SCORES ───────────────────────────────────────────────
  bull = Math.min(100, Math.max(0, bull));
  bear = Math.min(100, Math.max(0, bear));

  // ── TREND QUALITY ──────────────────────────────────────────────
  // Measures how clean/consistent the momentum is
  // High when one side dominates clearly, low when mixed
  const dominance = Math.abs(bull - bear);
  const consistency = dominance > 0 ? Math.min(100, Math.round(dominance * 1.8)) : 0;

  // Liquidity quality: decent if total order qty is significant
  const liqQuality = totalQty > 0 ? Math.min(30, Math.round(Math.log10(totalQty) * 5)) : 0;

  // Volume quality
  const volQuality = volume > 0 ? Math.min(20, Math.round(Math.log10(volume) * 3)) : 0;

  const trendQuality = Math.min(100, Math.max(0, consistency + liqQuality + volQuality));

  // ── AI CONFIDENCE ──────────────────────────────────────────────
  const dominant = Math.max(bull, bear);
  const aiConfidence = Math.min(100, Math.max(0, Math.round(
    dominant * 0.45 + trendQuality * 0.35 + Math.min(dominance, 40) * 0.5
  )));

  // ── TREND STAGE ────────────────────────────────────────────────
  let trendStage: string;
  if (bull > bear) {
    if (aiConfidence >= 80) trendStage = "Strong Trend";
    else if (aiConfidence >= 65) trendStage = "Trend Continuation";
    else if (aiConfidence >= 50) trendStage = "Early Breakout";
    else if (aiConfidence >= 35) trendStage = "Accumulation";
    else trendStage = "Consolidation";
  } else if (bear > bull) {
    if (aiConfidence >= 80) trendStage = "Strong Bear";
    else if (aiConfidence >= 65) trendStage = "Trend Down";
    else if (aiConfidence >= 50) trendStage = "Early Breakdown";
    else if (aiConfidence >= 35) trendStage = "Distribution";
    else trendStage = "Consolidation";
  } else {
    trendStage = "Consolidation";
  }

  // ── SIGNAL ─────────────────────────────────────────────────────
  let signal: string, signalColor: string;
  if (bull > bear) {
    if (aiConfidence >= 75) { signal = "STRONG BUY"; signalColor = "green"; }
    else if (aiConfidence >= 55) { signal = "BUY"; signalColor = "green"; }
    else if (aiConfidence >= 40) { signal = "WATCHLIST"; signalColor = "blue"; }
    else { signal = "HOLD"; signalColor = "yellow"; }
  } else if (bear > bull) {
    if (aiConfidence >= 75) { signal = "STRONG SELL"; signalColor = "red"; }
    else if (aiConfidence >= 55) { signal = "SELL"; signalColor = "red"; }
    else if (aiConfidence >= 40) { signal = "WATCHLIST"; signalColor = "blue"; }
    else { signal = "HOLD"; signalColor = "yellow"; }
  } else {
    signal = "HOLD"; signalColor = "yellow";
  }

  return { bullScore: bull, bearScore: bear, trendQuality, aiConfidence, trendStage, signal, signalColor, reasons };
}

// ============================================================================
// API HANDLER
// ============================================================================
export async function GET(request: NextRequest) {
  try {
    const accessToken =
      request.headers.get("x-upstox-token") ||
      new URL(request.url).searchParams.get("token");

    if (!accessToken) {
      return NextResponse.json({ error: "Access token required" }, { status: 401 });
    }

    const allStocks = FNO_STOCKS.filter(s =>
      s.instrumentKey.startsWith("NSE_EQ") ||
      s.instrumentKey.startsWith("NSE_INDEX") ||
      s.instrumentKey.startsWith("BSE_INDEX")
    );

    const results: ScanStock[] = [];
    const chunkSize = 45; // safe batch size

    for (let c = 0; c < allStocks.length; c += chunkSize) {
      const chunk = allStocks.slice(c, c + chunkSize);
      const keys = chunk.map(s => s.instrumentKey).join(",");

      try {
        const url = `https://api.upstox.com/v2/market-quote/quotes?instrument_key=${encodeURIComponent(keys)}`;
        const resp = await fetch(url, {
          headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
        });
        const text = await resp.text();
        if (text.startsWith("<!") || text.startsWith("<html")) continue;

        let parsed;
        try { parsed = JSON.parse(text); } catch { continue; }
        if (parsed.status !== "success" || !parsed.data) continue;

        const quotes = parsed.data as Record<string, Record<string, unknown>>;

        for (const stock of chunk) {
          const q = quotes[stock.instrumentKey];
          if (!q) continue;

          const ltp = (q.last_price as number) ?? 0;
          if (ltp <= 0) continue;

          const ohlc = (q.ohlc ?? {}) as Record<string, number>;
          const close = ohlc.close ?? ltp;
          const open = ohlc.open ?? ltp;
          const high = ohlc.high ?? ltp;
          const low = ohlc.low ?? ltp;
          const volume = (q.volume as number) ?? 0;
          const totalBuyQty = (q.total_buy_quantity as number) ?? 0;
          const totalSellQty = (q.total_sell_quantity as number) ?? 0;
          const change = Math.round((ltp - close) * 100) / 100;
          const changePct = close > 0 ? Math.round(((ltp - close) / close) * 10000) / 100 : 0;

          const analysis = analyzeMomentum(ltp, open, high, low, close, volume, totalBuyQty, totalSellQty);

          results.push({
            symbol: stock.symbol,
            name: stock.name,
            instrumentKey: stock.instrumentKey,
            ltp, change, changePct, open, high, low, close, volume,
            totalBuyQty, totalSellQty,
            ...analysis,
          });
        }
      } catch { /* skip chunk */ }

      if (c + chunkSize < allStocks.length) {
        await new Promise(r => setTimeout(r, 150));
      }
    }

    // Sort by AI Confidence
    const bullish = results
      .filter(r => r.bullScore > r.bearScore && r.aiConfidence >= 35)
      .sort((a, b) => b.aiConfidence - a.aiConfidence)
      .slice(0, 10);
    const bearish = results
      .filter(r => r.bearScore > r.bullScore && r.aiConfidence >= 35)
      .sort((a, b) => b.aiConfidence - a.aiConfidence)
      .slice(0, 10);

    return NextResponse.json({
      bullish, bearish,
      totalScanned: results.length,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Scanner failed" },
      { status: 500 }
    );
  }
}
