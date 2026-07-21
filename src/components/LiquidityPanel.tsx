"use client";

import type { LiquidityIntelligence, SupportLevel, ResistanceLevel } from "@/lib/types";

interface LiquidityPanelProps {
  liq: LiquidityIntelligence;
  supports: SupportLevel[];
  resistances: ResistanceLevel[];
}

function Bar({ value, max, color, label, showValue }: { value: number; max: number; color: string; label: string; showValue?: string }) {
  const w = max > 0 ? Math.min(100, Math.max(0, (Math.abs(value) / max) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-[10px] mb-0.5">
        <span className="text-gray-500">{label}</span>
        <span className="text-gray-400">{showValue ?? `${value}%`}</span>
      </div>
      <div className="h-1.5 bg-[#0a0e17] rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${w}%` }} />
      </div>
    </div>
  );
}

function ImbalanceBar({ value }: { value: number }) {
  const pos = ((value + 100) / 200) * 100;
  return (
    <div className="relative h-3 bg-[#0a0e17] rounded-full overflow-hidden">
      <div className="absolute inset-y-0 left-1/2 w-px bg-gray-600 z-10" />
      {value > 0 ? (
        <div className="absolute inset-y-0 bg-green-500/60 rounded-r-full" style={{ left: '50%', width: `${value / 2}%` }} />
      ) : (
        <div className="absolute inset-y-0 bg-red-500/60 rounded-l-full" style={{ right: '50%', width: `${Math.abs(value) / 2}%` }} />
      )}
      <div className="absolute inset-y-0 w-2 h-2 bg-white rounded-full top-1/2 z-20" style={{ left: `${pos}%`, transform: 'translate(-50%, -50%)' }} />
    </div>
  );
}

export default function LiquidityPanel({ liq, supports, resistances }: LiquidityPanelProps) {
  const {
    bidStrength, askStrength, liquidityImbalance, depthScore,
    absorptionStatus, withdrawalStatus,
    breakoutProbability, breakdownProbability,
    supportLiquidityConfidence, resistanceLiquidityConfidence,
    finalSupportConfidence, finalResistanceConfidence,
    supportVerdict, resistanceVerdict, aiDecision,
    depthBuyLevels, depthSellLevels,
  } = liq;

  const immSupport = supports.find(s => s.isImmediate) ?? supports[0];
  const immResistance = resistances.find(r => r.isImmediate) ?? resistances[0];

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* AI Decision Banner */}
      <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
        <div className="px-3 py-2 border-b border-[#1e293b] bg-gradient-to-r from-cyan-500/10 to-blue-500/10">
          <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">🧠 AI Liquidity Decision</h3>
        </div>
        <div className="p-3">
          <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">{aiDecision}</p>
        </div>
      </div>

      {/* Row 1: Core Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl p-3 text-center">
          <p className="text-[10px] text-gray-500 mb-1">Bid Strength</p>
          <p className={`text-xl font-bold ${bidStrength >= 60 ? 'text-green-400' : bidStrength <= 40 ? 'text-red-400' : 'text-yellow-400'}`}>{bidStrength}%</p>
          <p className="text-[10px] text-gray-500">{bidStrength >= 60 ? 'Buyers Strong' : bidStrength <= 40 ? 'Buyers Weak' : 'Balanced'}</p>
        </div>
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl p-3 text-center">
          <p className="text-[10px] text-gray-500 mb-1">Ask Strength</p>
          <p className={`text-xl font-bold ${askStrength >= 60 ? 'text-red-400' : askStrength <= 40 ? 'text-green-400' : 'text-yellow-400'}`}>{askStrength}%</p>
          <p className="text-[10px] text-gray-500">{askStrength >= 60 ? 'Sellers Strong' : askStrength <= 40 ? 'Sellers Weak' : 'Balanced'}</p>
        </div>
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl p-3 text-center">
          <p className="text-[10px] text-gray-500 mb-1">Depth Score</p>
          <p className={`text-xl font-bold ${depthScore >= 60 ? 'text-blue-400' : depthScore <= 40 ? 'text-gray-400' : 'text-yellow-400'}`}>{depthScore}</p>
          <p className="text-[10px] text-gray-500">{depthScore >= 60 ? 'Deep Book' : depthScore <= 40 ? 'Thin Book' : 'Normal'}</p>
        </div>
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl p-3">
          <p className="text-[10px] text-gray-500 mb-1.5">Liquidity Imbalance</p>
          <ImbalanceBar value={liquidityImbalance} />
          <div className="flex justify-between text-[10px] text-gray-500 mt-1">
            <span>Sellers</span>
            <span className={liquidityImbalance > 10 ? 'text-green-400' : liquidityImbalance < -10 ? 'text-red-400' : 'text-yellow-400'}>
              {liquidityImbalance > 0 ? '+' : ''}{liquidityImbalance}%
            </span>
            <span>Buyers</span>
          </div>
        </div>
      </div>

      {/* Row 2: Detection + Probabilities */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Absorption & Withdrawal */}
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1e293b] bg-purple-500/10">
            <h3 className="text-xs font-semibold text-white">📡 Order Flow Detection</h3>
          </div>
          <div className="p-3 space-y-2">
            <div className={`rounded-lg p-2 border ${
              absorptionStatus.absorptionSide !== 'none'
                ? (absorptionStatus.absorptionSide === 'buyers' ? 'bg-green-500/10 border-green-500/30' : 'bg-red-500/10 border-red-500/30')
                : 'bg-[#0a0e17] border-[#1e293b]'
            }`}>
              <p className="text-[10px] text-gray-500 uppercase mb-1">Absorption</p>
              <p className={`text-xs font-semibold ${absorptionStatus.absorptionSide === 'buyers' ? 'text-green-400' : absorptionStatus.absorptionSide === 'sellers' ? 'text-red-400' : 'text-gray-400'}`}>
                {absorptionStatus.description}
              </p>
              {absorptionStatus.intensity > 0 && (
                <Bar value={absorptionStatus.intensity} max={100} color={absorptionStatus.absorptionSide === 'buyers' ? 'bg-green-500' : 'bg-red-500'} label="Intensity" />
              )}
            </div>
            <div className={`rounded-lg p-2 border ${
              withdrawalStatus.withdrawalSide !== 'none' ? 'bg-orange-500/10 border-orange-500/30' : 'bg-[#0a0e17] border-[#1e293b]'
            }`}>
              <p className="text-[10px] text-gray-500 uppercase mb-1">Liquidity Status</p>
              <p className={`text-xs font-semibold ${withdrawalStatus.withdrawalSide !== 'none' ? 'text-orange-400' : 'text-gray-400'}`}>
                {withdrawalStatus.description}
              </p>
              {withdrawalStatus.intensity > 0 && (
                <Bar value={withdrawalStatus.intensity} max={100} color="bg-orange-500" label="Intensity" />
              )}
            </div>
          </div>
        </div>

        {/* Breakout / Breakdown */}
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1e293b] bg-orange-500/10">
            <h3 className="text-xs font-semibold text-white">⚡ Break Probabilities</h3>
          </div>
          <div className="p-3 space-y-3">
            <div>
              <div className="flex justify-between text-[10px] mb-1">
                <span className="text-green-400 font-semibold">Breakout ↑</span>
                <span className={breakoutProbability >= 60 ? 'text-green-400 font-bold' : 'text-gray-400'}>{breakoutProbability}%</span>
              </div>
              <div className="h-2 bg-[#0a0e17] rounded-full overflow-hidden">
                <div className={`h-full rounded-full ${breakoutProbability >= 70 ? 'bg-green-500' : breakoutProbability >= 50 ? 'bg-yellow-500' : 'bg-gray-600'}`} style={{ width: `${breakoutProbability}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-[10px] mb-1">
                <span className="text-red-400 font-semibold">Breakdown ↓</span>
                <span className={breakdownProbability >= 60 ? 'text-red-400 font-bold' : 'text-gray-400'}>{breakdownProbability}%</span>
              </div>
              <div className="h-2 bg-[#0a0e17] rounded-full overflow-hidden">
                <div className={`h-full rounded-full ${breakdownProbability >= 70 ? 'bg-red-500' : breakdownProbability >= 50 ? 'bg-yellow-500' : 'bg-gray-600'}`} style={{ width: `${breakdownProbability}%` }} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: S/R Confidence with Strike Prices */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Support Confidence */}
        <div className={`bg-[#111827] border rounded-xl overflow-hidden ${finalSupportConfidence >= 70 ? 'border-green-500/30' : finalSupportConfidence >= 50 ? 'border-yellow-500/30' : 'border-red-500/30'}`}>
          <div className="px-3 py-2 border-b border-[#1e293b] bg-green-500/10 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-white">↓ Support Confidence</h3>
            {immSupport && (
              <span className="text-[10px] font-bold text-green-400 bg-green-500/20 px-2 py-0.5 rounded">
                Strike ₹{immSupport.strike.toLocaleString()}
              </span>
            )}
          </div>
          <div className="p-3 space-y-2">
            {/* Strike & Center info */}
            {immSupport && (
              <div className="bg-[#0a0e17] rounded-lg p-2 flex items-center justify-between">
                <div>
                  <p className="text-[10px] text-gray-500">Dynamic Center</p>
                  <p className="text-sm font-bold text-green-400">₹{immSupport.center.toFixed(2)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-gray-500">Zone</p>
                  <p className="text-[10px] text-gray-400">₹{immSupport.zoneStart.toFixed(0)} – ₹{immSupport.zoneEnd.toFixed(0)}</p>
                </div>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-gray-500">OI Engine</span>
              <span className="text-sm font-bold text-green-400">{immSupport?.confidence ?? 50}%</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-gray-500">Liquidity Engine</span>
              <span className="text-sm font-bold text-blue-400">{supportLiquidityConfidence}%</span>
            </div>
            <div className="h-px bg-[#1e293b]" />
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-gray-500 font-semibold">BLENDED (70/30)</span>
              <span className={`text-lg font-bold ${finalSupportConfidence >= 70 ? 'text-green-400' : finalSupportConfidence >= 50 ? 'text-yellow-400' : 'text-red-400'}`}>{finalSupportConfidence}%</span>
            </div>
            <p className={`text-[10px] font-semibold px-2 py-1 rounded text-center ${
              finalSupportConfidence >= 70 ? 'bg-green-500/20 text-green-400' :
              finalSupportConfidence >= 50 ? 'bg-yellow-500/20 text-yellow-400' :
              'bg-red-500/20 text-red-400'
            }`}>{supportVerdict}</p>
            {/* Additional support levels */}
            {supports.length > 1 && (
              <div className="border-t border-[#1e293b] pt-2 space-y-1">
                {supports.slice(1).map(s => (
                  <div key={s.strike} className="flex items-center justify-between text-[10px]">
                    <span className="text-gray-500">S{s.level} ₹{s.strike.toLocaleString()}</span>
                    <span className="text-gray-400">Center ₹{s.center.toFixed(0)}</span>
                    <span className={`font-semibold ${s.strength >= 60 ? 'text-green-400' : s.strength >= 40 ? 'text-yellow-400' : 'text-red-400'}`}>{s.strength}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Resistance Confidence */}
        <div className={`bg-[#111827] border rounded-xl overflow-hidden ${finalResistanceConfidence >= 70 ? 'border-red-500/30' : finalResistanceConfidence >= 50 ? 'border-yellow-500/30' : 'border-green-500/30'}`}>
          <div className="px-3 py-2 border-b border-[#1e293b] bg-red-500/10 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-white">↑ Resistance Confidence</h3>
            {immResistance && (
              <span className="text-[10px] font-bold text-red-400 bg-red-500/20 px-2 py-0.5 rounded">
                Strike ₹{immResistance.strike.toLocaleString()}
              </span>
            )}
          </div>
          <div className="p-3 space-y-2">
            {/* Strike & Center info */}
            {immResistance && (
              <div className="bg-[#0a0e17] rounded-lg p-2 flex items-center justify-between">
                <div>
                  <p className="text-[10px] text-gray-500">Dynamic Center</p>
                  <p className="text-sm font-bold text-red-400">₹{immResistance.center.toFixed(2)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-gray-500">Zone</p>
                  <p className="text-[10px] text-gray-400">₹{immResistance.zoneStart.toFixed(0)} – ₹{immResistance.zoneEnd.toFixed(0)}</p>
                </div>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-gray-500">OI Engine</span>
              <span className="text-sm font-bold text-red-400">{immResistance?.confidence ?? 50}%</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-gray-500">Liquidity Engine</span>
              <span className="text-sm font-bold text-blue-400">{resistanceLiquidityConfidence}%</span>
            </div>
            <div className="h-px bg-[#1e293b]" />
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-gray-500 font-semibold">BLENDED (70/30)</span>
              <span className={`text-lg font-bold ${finalResistanceConfidence >= 70 ? 'text-red-400' : finalResistanceConfidence >= 50 ? 'text-yellow-400' : 'text-green-400'}`}>{finalResistanceConfidence}%</span>
            </div>
            <p className={`text-[10px] font-semibold px-2 py-1 rounded text-center ${
              finalResistanceConfidence >= 70 ? 'bg-red-500/20 text-red-400' :
              finalResistanceConfidence >= 50 ? 'bg-yellow-500/20 text-yellow-400' :
              'bg-green-500/20 text-green-400'
            }`}>{resistanceVerdict}</p>
            {/* Additional resistance levels */}
            {resistances.length > 1 && (
              <div className="border-t border-[#1e293b] pt-2 space-y-1">
                {resistances.slice(1).map(r => (
                  <div key={r.strike} className="flex items-center justify-between text-[10px]">
                    <span className="text-gray-500">R{r.level} ₹{r.strike.toLocaleString()}</span>
                    <span className="text-gray-400">Center ₹{r.center.toFixed(0)}</span>
                    <span className={`font-semibold ${r.strength >= 60 ? 'text-red-400' : r.strength >= 40 ? 'text-yellow-400' : 'text-green-400'}`}>{r.strength}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 4: Market Depth 8 Levels */}
      {(depthBuyLevels.length > 0 || depthSellLevels.length > 0) && (
        <div className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1e293b] bg-indigo-500/10 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-white">📊 Market Depth (8 Levels)</h3>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="text-green-400">Total Bid: {depthBuyLevels.reduce((s, l) => s + l.quantity, 0).toLocaleString()}</span>
              <span className="text-red-400">Total Ask: {depthSellLevels.reduce((s, l) => s + l.quantity, 0).toLocaleString()}</span>
            </div>
          </div>
          <div className="p-3">
            <div className="grid grid-cols-2 gap-4">
              {/* Buy Side */}
              <div>
                <p className="text-[10px] text-green-400 font-semibold uppercase mb-2">Bid (Buy Orders)</p>
                <div className="space-y-1">
                  {depthBuyLevels.slice(0, 8).map((lvl, i) => {
                    const maxQty = Math.max(...depthBuyLevels.slice(0, 8).map(l => l.quantity), 1);
                    return (
                      <div key={i} className="flex items-center gap-1 text-[10px]">
                        <span className="text-gray-500 w-5 shrink-0">L{i + 1}</span>
                        <span className="text-gray-300 w-16 sm:w-20 shrink-0">₹{lvl.price.toFixed(2)}</span>
                        <div className="flex-1 h-1.5 bg-[#0a0e17] rounded-full overflow-hidden">
                          <div className="h-full bg-green-500/60 rounded-full transition-all" style={{ width: `${(lvl.quantity / maxQty) * 100}%` }} />
                        </div>
                        <span className="text-green-400 w-14 sm:w-16 text-right shrink-0">{lvl.quantity.toLocaleString()}</span>
                      </div>
                    );
                  })}
                  {depthBuyLevels.length === 0 && <p className="text-[10px] text-gray-600">No bid data</p>}
                </div>
              </div>
              {/* Sell Side */}
              <div>
                <p className="text-[10px] text-red-400 font-semibold uppercase mb-2">Ask (Sell Orders)</p>
                <div className="space-y-1">
                  {depthSellLevels.slice(0, 8).map((lvl, i) => {
                    const maxQty = Math.max(...depthSellLevels.slice(0, 8).map(l => l.quantity), 1);
                    return (
                      <div key={i} className="flex items-center gap-1 text-[10px]">
                        <span className="text-gray-500 w-5 shrink-0">L{i + 1}</span>
                        <span className="text-gray-300 w-16 sm:w-20 shrink-0">₹{lvl.price.toFixed(2)}</span>
                        <div className="flex-1 h-1.5 bg-[#0a0e17] rounded-full overflow-hidden">
                          <div className="h-full bg-red-500/60 rounded-full transition-all" style={{ width: `${(lvl.quantity / maxQty) * 100}%` }} />
                        </div>
                        <span className="text-red-400 w-14 sm:w-16 text-right shrink-0">{lvl.quantity.toLocaleString()}</span>
                      </div>
                    );
                  })}
                  {depthSellLevels.length === 0 && <p className="text-[10px] text-gray-600">No ask data</p>}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
