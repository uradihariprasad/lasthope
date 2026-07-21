"use client";

import { useState, useEffect, useCallback, useRef } from "react";

interface ScanStock {
  symbol: string; name: string; ltp: number; change: number; changePct: number;
  volume: number; totalBuyQty: number; totalSellQty: number;
  bullScore: number; bearScore: number; trendQuality: number; aiConfidence: number;
  trendStage: string; signal: string; signalColor: string; reasons: string[];
}
interface ScanResult { bullish: ScanStock[]; bearish: ScanStock[]; totalScanned: number; timestamp: string; }
interface Props { accessToken: string; onSelectStock: (sym: string) => void; }

function Badge({ text, color }: { text: string; color: string }) {
  const c = color === "green" ? "bg-green-500/20 text-green-400 border-green-500/30"
    : color === "red" ? "bg-red-500/20 text-red-400 border-red-500/30"
    : color === "blue" ? "bg-blue-500/20 text-blue-400 border-blue-500/30"
    : "bg-yellow-500/20 text-yellow-400 border-yellow-500/30";
  return <span className={`text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${c}`}>{text}</span>;
}

function ConfBar({ value, color }: { value: number; color: string }) {
  return (
    <div className="w-12 sm:w-16 h-1.5 bg-[#0a0e17] rounded-full overflow-hidden">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, value)}%` }} />
    </div>
  );
}

function ExplainModal({ stock, onClose }: { stock: ScanStock; onClose: () => void }) {
  const isBull = stock.bullScore > stock.bearScore;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={onClose}>
      <div className="bg-[#111827] border border-[#1e293b] rounded-xl max-w-md w-full max-h-[80vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className={`px-4 py-3 border-b border-[#1e293b] flex items-center justify-between ${isBull ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
          <div>
            <h3 className="text-sm font-bold text-white">{stock.symbol} — AI Analysis</h3>
            <p className="text-[10px] text-gray-400">{stock.name}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-lg">✕</button>
        </div>
        <div className="p-4 space-y-3">
          {/* Scores */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[#0a0e17] rounded-lg p-3 text-center">
              <p className="text-[10px] text-gray-500">Bull Score</p>
              <p className="text-xl font-bold text-green-400">{stock.bullScore}</p>
            </div>
            <div className="bg-[#0a0e17] rounded-lg p-3 text-center">
              <p className="text-[10px] text-gray-500">Bear Score</p>
              <p className="text-xl font-bold text-red-400">{stock.bearScore}</p>
            </div>
            <div className="bg-[#0a0e17] rounded-lg p-3 text-center">
              <p className="text-[10px] text-gray-500">Trend Quality</p>
              <p className="text-xl font-bold text-blue-400">{stock.trendQuality}</p>
            </div>
            <div className="bg-[#0a0e17] rounded-lg p-3 text-center">
              <p className="text-[10px] text-gray-500">AI Confidence</p>
              <p className={`text-xl font-bold ${stock.aiConfidence >= 65 ? (isBull ? 'text-green-400' : 'text-red-400') : 'text-yellow-400'}`}>{stock.aiConfidence}%</p>
            </div>
          </div>
          {/* Details */}
          <div className="bg-[#0a0e17] rounded-lg p-3 space-y-2">
            <div className="flex justify-between text-xs"><span className="text-gray-500">LTP</span><span className="text-white">₹{stock.ltp.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
            <div className="flex justify-between text-xs"><span className="text-gray-500">Change</span><span className={stock.changePct >= 0 ? 'text-green-400' : 'text-red-400'}>{stock.changePct >= 0 ? '+' : ''}{stock.changePct.toFixed(2)}%</span></div>
            <div className="flex justify-between text-xs"><span className="text-gray-500">Volume</span><span className="text-white">{stock.volume.toLocaleString()}</span></div>
            <div className="flex justify-between text-xs"><span className="text-gray-500">Buy Qty</span><span className="text-green-400">{stock.totalBuyQty.toLocaleString()}</span></div>
            <div className="flex justify-between text-xs"><span className="text-gray-500">Sell Qty</span><span className="text-red-400">{stock.totalSellQty.toLocaleString()}</span></div>
            <div className="flex justify-between text-xs"><span className="text-gray-500">Bid/Ask Ratio</span><span className="text-white">{stock.totalSellQty > 0 ? (stock.totalBuyQty / stock.totalSellQty).toFixed(2) : '—'}×</span></div>
            <div className="flex justify-between text-xs"><span className="text-gray-500">Stage</span><span className="text-white">{stock.trendStage}</span></div>
            <div className="flex justify-between text-xs"><span className="text-gray-500">Signal</span><Badge text={stock.signal} color={stock.signalColor} /></div>
          </div>
          {/* Reasons */}
          {stock.reasons.length > 0 && (
            <div className="bg-[#0a0e17] rounded-lg p-3">
              <p className="text-[10px] text-gray-500 uppercase mb-2">AI Reasoning</p>
              <ul className="space-y-1">
                {stock.reasons.map((r, i) => (
                  <li key={i} className="text-xs text-gray-300 flex items-start gap-1.5">
                    <span className={`mt-0.5 ${isBull ? 'text-green-400' : 'text-red-400'}`}>•</span>{r}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="px-4 pb-4">
          <button onClick={() => { onClose(); }} className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg">
            View Full Option Chain Analysis →
          </button>
        </div>
      </div>
    </div>
  );
}

type FilterType = "all" | "strong_bull" | "strong_bear" | "breakout" | "breakdown" | "high_liq";

export default function MomentumScanner({ accessToken, onSelectStock }: Props) {
  const [data, setData] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastScan, setLastScan] = useState<Date | null>(null);
  const [explainStock, setExplainStock] = useState<ScanStock | null>(null);
  const [filter, setFilter] = useState<FilterType>("all");
  const [searchQ, setSearchQ] = useState("");
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const runScan = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const resp = await fetch(`/api/upstox/scanner?token=${encodeURIComponent(accessToken)}`, {
        headers: { "X-Upstox-Token": accessToken },
      });
      const text = await resp.text();
      if (text.startsWith("<!")) throw new Error("Upstox temporarily unavailable");
      const json = JSON.parse(text);
      if (!resp.ok) throw new Error(json.error || "Scan failed");
      setData(json);
      setLastScan(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Scan failed");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => { runScan(); }, [runScan]);

  // Auto-refresh every 60 seconds
  useEffect(() => {
    intervalRef.current = setInterval(runScan, 60000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [runScan]);

  const applyFilter = (stocks: ScanStock[], isBull: boolean) => {
    let filtered = [...stocks];
    if (searchQ.trim()) {
      const q = searchQ.toUpperCase();
      filtered = filtered.filter(s => s.symbol.includes(q) || s.name.toUpperCase().includes(q));
    }
    switch (filter) {
      case "strong_bull": return isBull ? filtered.filter(s => s.aiConfidence >= 65) : [];
      case "strong_bear": return isBull ? [] : filtered.filter(s => s.aiConfidence >= 65);
      case "breakout": return isBull ? filtered.filter(s => s.trendStage.includes("Breakout") || s.aiConfidence >= 70) : [];
      case "breakdown": return isBull ? [] : filtered.filter(s => s.trendStage.includes("Breakdown") || s.aiConfidence >= 70);
      case "high_liq": return filtered.filter(s => (s.totalBuyQty + s.totalSellQty) > 0);
      default: return filtered;
    }
  };

  const StockTable = ({ stocks, isBull }: { stocks: ScanStock[]; isBull: boolean }) => (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="text-[9px] sm:text-[10px] text-gray-500 border-b border-[#1e293b]/50 uppercase">
            <th className="px-1.5 sm:px-2 py-1.5 w-6">#</th>
            <th className="px-1.5 sm:px-2 py-1.5">Stock</th>
            <th className="px-1.5 sm:px-2 py-1.5 text-right">Price</th>
            <th className="px-1.5 sm:px-2 py-1.5 text-center">{isBull ? 'Bull' : 'Bear'}</th>
            <th className="px-1.5 sm:px-2 py-1.5 text-center hidden sm:table-cell">Quality</th>
            <th className="px-1.5 sm:px-2 py-1.5 text-center">AI%</th>
            <th className="px-1.5 sm:px-2 py-1.5 text-center hidden md:table-cell">Stage</th>
            <th className="px-1.5 sm:px-2 py-1.5 text-center">Signal</th>
            <th className="px-1.5 sm:px-2 py-1.5 w-8"></th>
          </tr>
        </thead>
        <tbody>
          {stocks.length === 0 && (
            <tr><td colSpan={9} className="text-center py-6 text-xs text-gray-500">No stocks match filter</td></tr>
          )}
          {stocks.map((s, i) => (
            <tr key={s.symbol}
              className="border-b border-[#1e293b]/30 hover:bg-[#1e293b]/20 cursor-pointer transition-colors"
              onClick={() => onSelectStock(s.symbol)}
            >
              <td className="px-1.5 sm:px-2 py-1.5 sm:py-2 text-[10px] text-gray-500">{i + 1}</td>
              <td className="px-1.5 sm:px-2 py-1.5 sm:py-2">
                <span className="text-[11px] sm:text-xs font-semibold text-white">{s.symbol}</span>
              </td>
              <td className="px-1.5 sm:px-2 py-1.5 sm:py-2 text-right">
                <div className="text-[11px] sm:text-xs text-white">₹{s.ltp.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                <div className={`text-[9px] sm:text-[10px] ${s.changePct >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                  {s.changePct >= 0 ? '+' : ''}{s.changePct.toFixed(2)}%
                </div>
              </td>
              <td className="px-1.5 sm:px-2 py-1.5 sm:py-2 text-center">
                <span className={`text-[11px] sm:text-xs font-bold ${isBull ? 'text-green-400' : 'text-red-400'}`}>
                  {isBull ? s.bullScore : s.bearScore}
                </span>
              </td>
              <td className="px-1.5 sm:px-2 py-1.5 sm:py-2 text-center hidden sm:table-cell">
                <span className="text-[10px] text-blue-400">{s.trendQuality}</span>
              </td>
              <td className="px-1.5 sm:px-2 py-1.5 sm:py-2 text-center">
                <div className={`text-[11px] sm:text-xs font-bold ${s.aiConfidence >= 65 ? (isBull ? 'text-green-400' : 'text-red-400') : 'text-yellow-400'}`}>
                  {s.aiConfidence}%
                </div>
                <ConfBar value={s.aiConfidence} color={isBull ? 'bg-green-500' : 'bg-red-500'} />
              </td>
              <td className="px-1.5 sm:px-2 py-1.5 sm:py-2 text-[9px] sm:text-[10px] text-gray-400 hidden md:table-cell">{s.trendStage}</td>
              <td className="px-1.5 sm:px-2 py-1.5 sm:py-2 text-center">
                <Badge text={s.signal} color={s.signalColor} />
              </td>
              <td className="px-1.5 sm:px-2 py-1.5 sm:py-2">
                <button
                  onClick={(e) => { e.stopPropagation(); setExplainStock(s); }}
                  className="text-[9px] text-blue-400 hover:text-blue-300 underline"
                >
                  Why?
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const bullFiltered = data ? applyFilter(data.bullish, true) : [];
  const bearFiltered = data ? applyFilter(data.bearish, false) : [];

  return (
    <>
      {explainStock && (
        <ExplainModal
          stock={explainStock}
          onClose={() => setExplainStock(null)}
        />
      )}

      <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden mb-3 sm:mb-4">
        {/* Header */}
        <div className="px-3 sm:px-4 py-2.5 border-b border-[#1e293b] bg-gradient-to-r from-blue-600/15 to-purple-600/15">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-lg">🔥</span>
              <div>
                <h2 className="text-xs sm:text-sm font-bold text-white">AI Institutional Momentum Scanner</h2>
                <p className="text-[9px] sm:text-[10px] text-gray-400">
                  {data ? `${data.totalScanned} stocks scanned` : "Initializing..."}
                  {lastScan && ` • ${lastScan.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}
                  <span className="text-green-400 ml-1">● Auto-refresh 60s</span>
                </p>
              </div>
            </div>
            <button onClick={runScan} disabled={loading}
              className="text-[10px] sm:text-xs px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50 flex items-center gap-1 shrink-0">
              {loading ? <><div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"/>Scanning...</> : "⟳ Scan"}
            </button>
          </div>

          {/* Filters + Search */}
          <div className="flex items-center gap-1.5 mt-2 flex-wrap">
            <input
              type="text" value={searchQ} onChange={e => setSearchQ(e.target.value)}
              placeholder="Search stock..."
              className="px-2 py-1 bg-[#0a0e17] border border-[#2d3a4e] rounded text-[10px] text-white placeholder-gray-500 w-24 sm:w-32 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {([
              ["all", "All"],
              ["strong_bull", "🟢 Strong Bull"],
              ["strong_bear", "🔴 Strong Bear"],
              ["breakout", "⬆ Breakout"],
              ["breakdown", "⬇ Breakdown"],
              ["high_liq", "💧 High Liq"],
            ] as [FilterType, string][]).map(([key, label]) => (
              <button key={key} onClick={() => setFilter(key)}
                className={`text-[9px] sm:text-[10px] px-1.5 sm:px-2 py-0.5 sm:py-1 rounded transition-colors ${
                  filter === key ? 'bg-blue-600 text-white' : 'bg-[#0a0e17] text-gray-400 hover:text-white border border-[#2d3a4e]'
                }`}
              >{label}</button>
            ))}
          </div>
        </div>

        {error && <div className="px-3 py-2 bg-red-500/10 text-red-400 text-[10px] sm:text-xs">{error}</div>}

        {loading && !data && (
          <div className="flex items-center justify-center py-12 gap-3">
            <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"/>
            <span className="text-xs sm:text-sm text-gray-400">Scanning 180+ F&O stocks...</span>
          </div>
        )}

        {data && (
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#1e293b]">
            {/* Bullish */}
            <div>
              <div className="px-3 py-1.5 bg-green-500/10 border-b border-[#1e293b] flex items-center gap-2">
                <span className="text-sm">📈</span>
                <span className="text-[10px] sm:text-xs font-bold text-green-400">BULLISH MOMENTUM</span>
                <span className="text-[9px] text-gray-500 ml-auto">{bullFiltered.length} stocks</span>
              </div>
              <StockTable stocks={bullFiltered} isBull={true} />
            </div>
            {/* Bearish */}
            <div>
              <div className="px-3 py-1.5 bg-red-500/10 border-b border-[#1e293b] flex items-center gap-2">
                <span className="text-sm">📉</span>
                <span className="text-[10px] sm:text-xs font-bold text-red-400">BEARISH MOMENTUM</span>
                <span className="text-[9px] text-gray-500 ml-auto">{bearFiltered.length} stocks</span>
              </div>
              <StockTable stocks={bearFiltered} isBull={false} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
