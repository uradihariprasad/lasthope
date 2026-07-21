import type { ScoringWeights } from "./types";

export const DEFAULT_SUPPORT_WEIGHTS: ScoringWeights = {
  totalOi: 0.30,
  changeInOi: 0.25,
  oiConcentration: 0.20,
  stability: 0.10,
  freshWriting: 0.15,
};

export const DEFAULT_RESISTANCE_WEIGHTS: ScoringWeights = {
  totalOi: 0.30,
  changeInOi: 0.25,
  oiConcentration: 0.20,
  stability: 0.10,
  freshWriting: 0.15,
};

/**
 * Status is a multi-dimensional assessment:
 *   1. How strong is the OI wall (strength)?
 *   2. Is the wall growing or shrinking (changeInOi)?
 *   3. Is price approaching or has it already tested the zone?
 *
 * The changeInOi direction is the most important real-time signal.
 * Positive change = option writers adding MORE positions = they are
 * defending that level harder. Negative = they are unwinding = wall crumbling.
 */
export function getSupportStatus(strength: number, changeInOi: number): string {
  if (strength >= 80) {
    if (changeInOi > 0) return "Strong Support";
    if (changeInOi < 0) return "Support Weakening";
    return "Stable Support";
  }
  if (strength >= 60) {
    if (changeInOi > 0) return "Support Strengthening";
    if (changeInOi < 0) return "Support Weakening";
    return "Stable Support";
  }
  if (strength >= 40) {
    if (changeInOi > 0) return "Support Building";
    if (changeInOi < 0) return "Support Breakdown Risk";
    return "Weak Support";
  }
  if (strength >= 20) {
    return "Support Breakdown Risk";
  }
  return "Broken Support";
}

export function getResistanceStatus(strength: number, changeInOi: number): string {
  if (strength >= 80) {
    if (changeInOi > 0) return "Strong Resistance";
    if (changeInOi < 0) return "Resistance Weakening";
    return "Stable Resistance";
  }
  if (strength >= 60) {
    if (changeInOi > 0) return "Resistance Strengthening";
    if (changeInOi < 0) return "Resistance Weakening";
    return "Stable Resistance";
  }
  if (strength >= 40) {
    if (changeInOi > 0) return "Resistance Building";
    if (changeInOi < 0) return "Breakout Probability Increasing";
    return "Weak Resistance";
  }
  if (strength >= 20) {
    return "Breakout Probability Increasing";
  }
  return "Broken Resistance";
}
