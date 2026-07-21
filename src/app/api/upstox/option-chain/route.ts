import { NextRequest, NextResponse } from "next/server";
import { analyzeOptionChain } from "@/lib/analysis-engine";
import { findStock } from "@/lib/fno-instruments";
import { db } from "@/db";
import {
  supportHistory,
  resistanceHistory,
  alertHistory,
  oiHistory,
} from "@/db/schema";
import type { MarketData } from "@/lib/types";
import { analyzeLiquidity, buildMarketDepth } from "@/lib/liquidity-engine";
import { gunzipSync } from "zlib";

// ============================================================================
// DYNAMIC INSTRUMENT RESOLVER
// ============================================================================

interface UpstoxInstrumentEntry {
  instrument_key: string;
  trading_symbol: string;
  name: string;
  exchange: string;
  instrument_type: string;
}

let instrumentMap: Map<string, string> | null = null;
let mapTimestamp = 0;
const MAP_TTL = 24 * 60 * 60 * 1000; // 24 hours

async function resolveInstrumentKey(symbol: string): Promise<string | null> {
  try {
    // Build/use cached map of trading_symbol -> instrument_key
    if (!instrumentMap || Date.now() - mapTimestamp > MAP_TTL) {
      const resp = await fetch(
        "https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz",
        { headers: { Accept: "application/gzip" } }
      );
      if (resp.ok) {
        const buffer = Buffer.from(await resp.arrayBuffer());
        const decompressed = gunzipSync(buffer);
        const instruments: UpstoxInstrumentEntry[] = JSON.parse(decompressed.toString());
        
        instrumentMap = new Map();
        for (const inst of instruments) {
          if (inst.instrument_type === "EQ" || inst.instrument_type === "EQUITY") {
            instrumentMap.set(inst.trading_symbol.toUpperCase(), inst.instrument_key);
          }
        }
        mapTimestamp = Date.now();
      }
    }

    if (instrumentMap) {
      const key = instrumentMap.get(symbol.toUpperCase());
      if (key) return key;
    }
    return null;
  } catch (err) {
    console.error("Error resolving instrument key:", err);
    return null;
  }
}

async function getExpiryDates(instrumentKey: string, accessToken: string): Promise<string[]> {
  try {
    const url = `https://api.upstox.com/v2/option/contract?instrument_key=${encodeURIComponent(instrumentKey)}`;
    const data = await upstoxFetchWithRetry(url, accessToken, 2);
    if (data.status === "success" && Array.isArray(data.data)) {
      const expiries = new Set<string>();
      for (const contract of data.data as Array<{ expiry?: string }>) {
        if (contract.expiry) expiries.add(contract.expiry);
      }
      return Array.from(expiries).sort();
    }
    return [];
  } catch { return []; }
}

async function upstoxFetchWithRetry(
  url: string,
  accessToken: string,
  maxRetries: number = 2,
): Promise<Record<string, unknown>> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const resp = await fetch(url, {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const text = await resp.text();
      // HTML error page = transient Upstox issue, retry
      if (text.startsWith("<!") || text.startsWith("<html") || text.startsWith("<HTML")) {
        if (attempt < maxRetries) { await new Promise(r => setTimeout(r, 800 * (attempt + 1))); continue; }
        throw new Error("Upstox API is temporarily unavailable. Please try again in a few seconds.");
      }
      let data;
      try { data = JSON.parse(text); } catch {
        if (attempt < maxRetries) { await new Promise(r => setTimeout(r, 800 * (attempt + 1))); continue; }
        throw new Error(`Invalid response from Upstox: ${text.substring(0, 80)}`);
      }
      if (resp.status === 429) {
        if (attempt < maxRetries) { await new Promise(r => setTimeout(r, 1500 * (attempt + 1))); continue; }
        throw new Error("Rate limit exceeded. Please wait and try again.");
      }
      if (resp.status === 401) throw new Error("Access token invalid or expired. Please login again.");
      if (!resp.ok) throw new Error(`Upstox error (${resp.status}): ${data?.message || data?.error || text.substring(0, 100)}`);
      return data as Record<string, unknown>;
    } catch (err) {
      if (attempt >= maxRetries) throw err;
      await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw new Error("Upstox API request failed after retries");
}

async function fetchOptionChain(instrumentKey: string, expiryDate: string, accessToken: string): Promise<unknown[]> {
  const url = `https://api.upstox.com/v2/option/chain?instrument_key=${encodeURIComponent(instrumentKey)}&expiry_date=${encodeURIComponent(expiryDate)}`;
  const data = await upstoxFetchWithRetry(url, accessToken);
  if (data.status !== "success") throw new Error(`Upstox: ${(data.message as string) || (data.status as string) || "Unknown error"}`);
  return (data.data as unknown[]) ?? [];
}

async function fetchMarketQuote(instrumentKey: string, accessToken: string): Promise<Record<string, unknown> | null> {
  try {
    const url = `https://api.upstox.com/v2/market-quote/quotes?instrument_key=${encodeURIComponent(instrumentKey)}`;
    const data = await upstoxFetchWithRetry(url, accessToken, 1);
    if (data.status === "success" && data.data) {
      const inner = data.data as Record<string, Record<string, unknown>>;
      const keys = Object.keys(inner);
      if (keys.length > 0) return inner[keys[0]];
    }
    return null;
  } catch { return null; }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get("symbol");
    const expiryParam = searchParams.get("expiry");
    // Support token via query param as fallback
    const tokenFromQuery = searchParams.get("token");
    
    // Try multiple header variations (headers are case-insensitive but some environments differ)
    const accessToken = 
      request.headers.get("x-upstox-token") || 
      request.headers.get("X-Upstox-Token") ||
      request.headers.get("X-UPSTOX-TOKEN") ||
      tokenFromQuery;

    if (!symbol) {
      return NextResponse.json({ error: "Symbol is required" }, { status: 400 });
    }

    if (!accessToken) {
      return NextResponse.json(
        { error: "Access token is required. Please login again." },
        { status: 401 }
      );
    }

    let stock = findStock(symbol);
    
    // If stock not in hardcoded list, try dynamic resolve
    if (!stock) {
      const dynamicKey = await resolveInstrumentKey(symbol);
      if (dynamicKey) {
        stock = { symbol: symbol.toUpperCase(), name: symbol.toUpperCase(), instrumentKey: dynamicKey };
      } else {
        return NextResponse.json(
          { error: `Stock '${symbol}' not found. Try searching with exact NSE symbol.` },
          { status: 404 }
        );
      }
    }

    let expiryDate = expiryParam;
    let allExpiries: string[] = [];
    let usedInstrumentKey = stock.instrumentKey;

    // Try to get expiry dates with the hardcoded key first
    allExpiries = await getExpiryDates(usedInstrumentKey, accessToken);
    
    // If no expiries found, try resolving instrument key dynamically
    if (allExpiries.length === 0) {
      const dynamicKey = await resolveInstrumentKey(stock.symbol);
      if (dynamicKey && dynamicKey !== usedInstrumentKey) {
        usedInstrumentKey = dynamicKey;
        allExpiries = await getExpiryDates(usedInstrumentKey, accessToken);
      }
    }
    
    if (allExpiries.length === 0) {
      return NextResponse.json(
        { error: `No F&O contracts found for ${stock.symbol}. This stock may not have active options or the instrument key may be incorrect.` },
        { status: 404 }
      );
    }

    if (!expiryDate) {
      expiryDate = allExpiries[0];
    }

    const rawChain = await fetchOptionChain(
      usedInstrumentKey,
      expiryDate,
      accessToken
    );

    if (!rawChain || rawChain.length === 0) {
      return NextResponse.json({ error: "No option chain data returned" }, { status: 404 });
    }

    // Fetch market quote for price/volume/liquidity data
    const quote = await fetchMarketQuote(usedInstrumentKey, accessToken);
    
    // Helper to safely read nested quote fields
    const q = (key: string) => (quote as Record<string, unknown>)?.[key];
    const qn = (key: string) => (q(key) as number) ?? 0;
    const ohlc = (q("ohlc") ?? {}) as Record<string, number>;
    const depthObj = (q("depth") ?? {}) as { buy?: Array<Record<string, number>>; sell?: Array<Record<string, number>> };
    
    let marketData: MarketData | undefined;
    if (quote) {
      const firstRaw = rawChain[0] as Record<string, unknown> | undefined;
      const spotFallback = (firstRaw?.underlying_spot_price as number) ?? 0;
      const ltp = qn("last_price") || spotFallback;
      marketData = {
        ltp,
        open: ohlc.open ?? ltp,
        high: ohlc.high ?? ltp,
        low: ohlc.low ?? ltp,
        close: ohlc.close ?? ltp,
        volume: qn("volume"),
        bidPrice: depthObj.buy?.[0]?.price ?? ltp,
        askPrice: depthObj.sell?.[0]?.price ?? ltp,
        bidQty: depthObj.buy?.[0]?.quantity ?? 0,
        askQty: depthObj.sell?.[0]?.quantity ?? 0,
        totalBuyQty: qn("total_buy_quantity") || (depthObj.buy ?? []).reduce((s: number, b) => s + (b.quantity ?? 0), 0),
        totalSellQty: qn("total_sell_quantity") || (depthObj.sell ?? []).reduce((s: number, b) => s + (b.quantity ?? 0), 0),
      };
    }

    // Run analysis
    const analysis = analyzeOptionChain(rawChain as import("@/lib/types").UpstoxOptionChainRow[], stock.symbol, undefined, undefined, marketData);

    if (quote) {
      analysis.priceChange = qn("net_change");
      analysis.priceChangePercent = qn("percentage_change");
      if (qn("last_price")) analysis.currentPrice = qn("last_price");
    }

    // Liquidity Intelligence
    const depth = buildMarketDepth(quote);
    const mktForLiq: MarketData = marketData ?? {
      ltp: analysis.currentPrice, open: analysis.currentPrice,
      high: analysis.currentPrice, low: analysis.currentPrice,
      close: analysis.currentPrice, volume: 0,
      bidPrice: 0, askPrice: 0, bidQty: 0, askQty: 0,
      totalBuyQty: 0, totalSellQty: 0,
    };
    analysis.liquidityIntelligence = analyzeLiquidity(mktForLiq, depth, analysis.supports, analysis.resistances);

    try {
      for (const s of analysis.supports) {
        await db.insert(supportHistory).values({
          symbol: stock.symbol,
          level: s.level,
          strikePrice: s.center,
          strength: s.strength,
          status: s.status,
          putOi: s.putOi,
          changeInPutOi: s.changeInPutOi,
        });
      }
      for (const r of analysis.resistances) {
        await db.insert(resistanceHistory).values({
          symbol: stock.symbol,
          level: r.level,
          strikePrice: r.center,
          strength: r.strength,
          status: r.status,
          callOi: r.callOi,
          changeInCallOi: r.changeInCallOi,
        });
      }
      for (const a of analysis.alerts) {
        await db.insert(alertHistory).values({
          symbol: stock.symbol,
          alertType: a.type,
          message: a.message,
          severity: a.severity,
          data: { timestamp: a.timestamp },
        });
      }
      const topStrikes = analysis.optionChain
        .filter((r) => r.callOi > 0 || r.putOi > 0)
        .sort((a, b) => (b.callOi + b.putOi) - (a.callOi + a.putOi))
        .slice(0, 20);
      for (const row of topStrikes) {
        await db.insert(oiHistory).values({
          symbol: stock.symbol,
          strikePrice: row.strikePrice,
          callOi: row.callOi,
          putOi: row.putOi,
          callChangeOi: row.callChangeOi,
          putChangeOi: row.putChangeOi,
          callLtp: row.callLtp,
          putLtp: row.putLtp,
          callVolume: row.callVolume,
          putVolume: row.putVolume,
        });
      }
    } catch {
      // DB writes are non-critical; log silently
    }

    return NextResponse.json({
      ...analysis,
      availableExpiries: allExpiries,
      instrumentKey: stock.instrumentKey,
      stockName: stock.name,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: "Failed to fetch option chain", details: message },
      { status: 500 }
    );
  }
}
