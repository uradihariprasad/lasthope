"use client";

import type { StraddlePremium, OIPivots, InstitutionalActivity, OIMigration, IVSkew } from "@/lib/types";

interface AdvancedAnalyticsProps {
  straddlePremium: StraddlePremium;
  oiPivots: OIPivots;
  institutionalActivity: InstitutionalActivity;
  oiMigration: OIMigration;
  ivSkew: IVSkew;
  currentPrice: number;
}

function MigrationBadge({ sig }: { sig: string }) {
  const c = sig === "high" ? "bg-red-500/20 text-red-400" : sig === "medium" ? "bg-yellow-500/20 text-yellow-400" : "bg-gray-500/20 text-gray-400";
  return <span className={`text-[10px] px-1.5 py-0.5 rounded ${c}`}>{sig}</span>;
}

function SkewBar({ value, max, color }: { value: number; max: number; color: string }) {
  const w = max > 0 ? Math.min(100, (Math.abs(value) / max) * 100) : 0;
  return (
    <div className="h-1.5 bg-[#0a0e17] rounded-full overflow-hidden">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${w}%` }} />
    </div>
  );
}

export default function AdvancedAnalytics({
  straddlePremium, oiPivots, institutionalActivity, oiMigration, ivSkew, currentPrice,
}: AdvancedAnalyticsProps) {
  const sp = straddlePremium;
  const ia = institutionalActivity;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Row 1: Straddle + OI Pivots + Activity Score */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        {/* Straddle Premium Tracker */}
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1e293b] bg-purple-500/10">
            <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">📐 Straddle Premium</h3>
          </div>
          <div className="p-3 space-y-2">
            <div className="text-center">
              <p className="text-2xl font-bold text-white">₹{sp.totalPremium.toFixed(2)}</p>
              <p className="text-[10px] text-gray-500">ATM {sp.atmStrike} | Call ₹{sp.callLtp.toFixed(2)} + Put ₹{sp.putLtp.toFixed(2)}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="bg-[#0a0e17] rounded-lg py-1.5">
                <p className="text-[10px] text-gray-500">Expected Move</p>
                <p className="text-sm font-bold text-blue-400">±{sp.expectedMovePercent}%</p>
                <p className="text-[10px] text-gray-500">₹{sp.expectedMovePoints}</p>
              </div>
              <div className="bg-[#0a0e17] rounded-lg py-1.5">
                <p className="text-[10px] text-gray-500">IV Signal</p>
                <p className={`text-sm font-bold ${sp.ivSignal === "expanding" ? "text-red-400" : sp.ivSignal === "contracting" ? "text-green-400" : "text-yellow-400"}`}>
                  {sp.ivSignal === "expanding" ? "↑ Expanding" : sp.ivSignal === "contracting" ? "↓ Contracting" : "→ Stable"}
                </p>
              </div>
            </div>
            <div className="flex justify-between text-[10px] text-gray-500">
              <span>Lower BE: ₹{sp.lowerBreakeven.toFixed(0)}</span>
              <span>Upper BE: ₹{sp.upperBreakeven.toFixed(0)}</span>
            </div>
          </div>
        </div>

        {/* OI Pivot Levels */}
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1e293b] bg-cyan-500/10">
            <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">⚖️ OI Pivots</h3>
          </div>
          <div className="p-3 space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Put OI Pivot</span>
              <span className="text-sm font-bold text-green-400">₹{oiPivots.putOiWeightedAvg.toFixed(0)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Call OI Pivot</span>
              <span className="text-sm font-bold text-red-400">₹{oiPivots.callOiWeightedAvg.toFixed(0)}</span>
            </div>
            <div className="h-px bg-[#1e293b]" />
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Combined Pivot</span>
              <span className="text-sm font-bold text-yellow-400">₹{oiPivots.combinedPivot.toFixed(0)}</span>
            </div>
            <div className="bg-[#0a0e17] rounded-lg p-2 text-center">
              <p className="text-[10px] text-gray-500">Spot vs Pivot</p>
              <p className={`text-sm font-bold ${oiPivots.spotVsPivot === "above" ? "text-green-400" : oiPivots.spotVsPivot === "below" ? "text-red-400" : "text-yellow-400"}`}>
                {oiPivots.spotVsPivot === "above" ? "↑ Above" : oiPivots.spotVsPivot === "below" ? "↓ Below" : "≈ At"} Pivot
                <span className="text-[10px] text-gray-500 ml-1">({oiPivots.pivotDistancePercent}%)</span>
              </p>
            </div>
          </div>
        </div>

        {/* Institutional Activity Score */}
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1e293b] bg-orange-500/10">
            <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">🏛️ Institutional Activity</h3>
          </div>
          <div className="p-3">
            <div className="text-center mb-3">
              <p className={`text-3xl font-bold ${ia.score >= 60 ? "text-green-400" : ia.score >= 35 ? "text-yellow-400" : "text-gray-400"}`}>{ia.score}</p>
              <p className={`text-xs font-semibold ${ia.score >= 60 ? "text-green-400" : ia.score >= 35 ? "text-yellow-400" : "text-gray-500"}`}>{ia.verdict}</p>
            </div>
            <div className="space-y-1.5">
              {[
                { label: "OI Change", value: ia.oiChangeIntensity, color: "bg-blue-500" },
                { label: "Fresh Writing", value: ia.freshWritingRatio, color: "bg-green-500" },
                { label: "Volume", value: ia.volumeActivity, color: "bg-purple-500" },
                { label: "IV Level", value: ia.ivPercentile, color: "bg-orange-500" },
                { label: "PCR Shift", value: ia.pcrShift, color: "bg-cyan-500" },
              ].map((item) => (
                <div key={item.label}>
                  <div className="flex justify-between text-[10px] mb-0.5">
                    <span className="text-gray-500">{item.label}</span>
                    <span className="text-gray-400">{item.value}%</span>
                  </div>
                  <div className="h-1 bg-[#0a0e17] rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${item.color}`} style={{ width: `${item.value}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: OI Migration + IV Skew */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {/* OI Migration */}
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1e293b] bg-blue-500/10">
            <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">🔄 OI Migration</h3>
          </div>
          <div className="p-3 space-y-3">
            {oiMigration.putMigration ? (
              <div className="bg-[#0a0e17] rounded-lg p-3">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-green-400 font-semibold uppercase">Put OI Shift</span>
                  <MigrationBadge sig={oiMigration.putMigration.significance} />
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-gray-400">₹{oiMigration.putMigration.fromStrike}</span>
                  <span className={oiMigration.putMigration.direction === "up" ? "text-green-400" : "text-red-400"}>
                    {oiMigration.putMigration.direction === "up" ? "→ ↑" : "→ ↓"}
                  </span>
                  <span className="text-white font-bold">₹{oiMigration.putMigration.toStrike}</span>
                </div>
              </div>
            ) : (
              <div className="bg-[#0a0e17] rounded-lg p-3 text-center">
                <p className="text-xs text-gray-500">Put OI peak unchanged</p>
              </div>
            )}

            {oiMigration.callMigration ? (
              <div className="bg-[#0a0e17] rounded-lg p-3">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-red-400 font-semibold uppercase">Call OI Shift</span>
                  <MigrationBadge sig={oiMigration.callMigration.significance} />
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-gray-400">₹{oiMigration.callMigration.fromStrike}</span>
                  <span className={oiMigration.callMigration.direction === "up" ? "text-red-400" : "text-green-400"}>
                    {oiMigration.callMigration.direction === "up" ? "→ ↑" : "→ ↓"}
                  </span>
                  <span className="text-white font-bold">₹{oiMigration.callMigration.toStrike}</span>
                </div>
              </div>
            ) : (
              <div className="bg-[#0a0e17] rounded-lg p-3 text-center">
                <p className="text-xs text-gray-500">Call OI peak unchanged</p>
              </div>
            )}

            <p className="text-[10px] text-gray-400 leading-relaxed">{oiMigration.interpretation}</p>
          </div>
        </div>

        {/* IV Skew */}
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1e293b] bg-pink-500/10">
            <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">📊 IV Skew Analysis</h3>
          </div>
          <div className="p-3 space-y-3">
            <div className="text-center">
              <p className="text-[10px] text-gray-500">ATM IV</p>
              <p className="text-2xl font-bold text-white">{ivSkew.atmIv.toFixed(1)}%</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between text-[10px] mb-1">
                  <span className="text-green-400">Put Skew</span>
                  <span className="text-gray-400">{ivSkew.putSkew > 0 ? "+" : ""}{ivSkew.putSkew.toFixed(1)}</span>
                </div>
                <SkewBar value={ivSkew.putSkew} max={20} color="bg-green-500" />
              </div>
              <div>
                <div className="flex justify-between text-[10px] mb-1">
                  <span className="text-red-400">Call Skew</span>
                  <span className="text-gray-400">{ivSkew.callSkew > 0 ? "+" : ""}{ivSkew.callSkew.toFixed(1)}</span>
                </div>
                <SkewBar value={ivSkew.callSkew} max={20} color="bg-red-500" />
              </div>
            </div>
            <div className={`bg-[#0a0e17] rounded-lg p-2 text-center border ${
              ivSkew.skewDirection === "put_skew" ? "border-red-500/30" :
              ivSkew.skewDirection === "call_skew" ? "border-green-500/30" : "border-[#1e293b]"
            }`}>
              <p className={`text-xs font-semibold ${
                ivSkew.skewDirection === "put_skew" ? "text-red-400" :
                ivSkew.skewDirection === "call_skew" ? "text-green-400" : "text-yellow-400"
              }`}>
                {ivSkew.skewDirection === "put_skew" ? "⚠️ Put Skew (Bearish Fear)" :
                 ivSkew.skewDirection === "call_skew" ? "🚀 Call Skew (Bullish Fear)" : "⚖️ Neutral Skew"}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5">Intensity: {ivSkew.skewIntensity}%</p>
            </div>
            <p className="text-[10px] text-gray-400 leading-relaxed">{ivSkew.interpretation}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
