export interface UpstoxMarketData {
  ltp: number;
  volume: number;
  oi: number;
  close_price: number;
  bid_price: number;
  bid_qty: number;
  ask_price: number;
  ask_qty: number;
  prev_oi: number;
}

export interface UpstoxOptionGreeks {
  vega: number;
  theta: number;
  gamma: number;
  delta: number;
  iv: number;
  pop: number;
}

export interface UpstoxOptionData {
  instrument_key: string;
  market_data: UpstoxMarketData;
  option_greeks: UpstoxOptionGreeks;
}

export interface UpstoxOptionChainRow {
  expiry: string;
  pcr: number;
  strike_price: number;
  underlying_key: string;
  underlying_spot_price: number;
  call_options: UpstoxOptionData;
  put_options: UpstoxOptionData;
}

export interface OptionChainRow {
  strikePrice: number;
  callOi: number;
  putOi: number;
  callChangeOi: number;
  putChangeOi: number;
  callLtp: number;
  putLtp: number;
  callVolume: number;
  putVolume: number;
  callIv: number;
  putIv: number;
  pcr: number;
  isAtm: boolean;
}

export interface SupportLevel {
  level: number;
  strike: number;
  center: number;
  zoneStart: number;
  zoneEnd: number;
  institutionalStrike: number;
  strength: number;
  confidence: number;
  status: string;
  putOi: number;
  changeInPutOi: number;
  clusterStrikes: number[];
  freshWritingConcentration: number;
  priceConfirmation: PriceConfirmation;
  distanceFromSpot: number;
  distancePercent: number;
  isImmediate: boolean;
}

export interface ResistanceLevel {
  level: number;
  strike: number;
  center: number;
  zoneStart: number;
  zoneEnd: number;
  institutionalStrike: number;
  strength: number;
  confidence: number;
  status: string;
  callOi: number;
  changeInCallOi: number;
  clusterStrikes: number[];
  freshWritingConcentration: number;
  priceConfirmation: PriceConfirmation;
  distanceFromSpot: number;
  distancePercent: number;
  isImmediate: boolean;
}

export interface PriceConfirmation {
  rejectionCount: number;
  bounceCount: number;
  buyingPressure: number;
  sellingPressure: number;
  volumeConfirmation: boolean;
  liquiditySupport: boolean;
  priceAcceptance: boolean;
  exactLevel: number;
}

export interface MarketData {
  ltp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  bidPrice: number;
  askPrice: number;
  bidQty: number;
  askQty: number;
  totalBuyQty: number;
  totalSellQty: number;
}

export interface ExpectedMove {
  upsideTarget: number;
  upsidePoints: number;
  upsidePercent: number;
  upsideZoneStart: number;
  upsideZoneEnd: number;
  upsideProbability: number;
  downsideTarget: number;
  downsidePoints: number;
  downsidePercent: number;
  downsideZoneStart: number;
  downsideZoneEnd: number;
  downsideProbability: number;
  riskRewardRatio: number;
  riskRewardLabel: string;
  rangeHigh: number;
  rangeLow: number;
  rangeWidth: number;
  rangeWidthPercent: number;
  bias: "bullish" | "bearish" | "neutral";
  biasStrength: number;
  biasReason: string;
  maxPainStrike: number;
  distanceToMaxPain: number;
  distanceToMaxPainPercent: number;
}

export interface Alert {
  id: string;
  type: string;
  message: string;
  severity: "info" | "warning" | "critical" | "success";
  timestamp: string;
}

// ============================================================================
// NEW: Feature 2 - Straddle Premium Tracker
// ============================================================================
export interface StraddlePremium {
  atmStrike: number;
  callLtp: number;
  putLtp: number;
  totalPremium: number;
  expectedMovePercent: number;
  expectedMovePoints: number;
  upperBreakeven: number;
  lowerBreakeven: number;
  ivSignal: "expanding" | "contracting" | "stable";
  atmCallIv: number;
  atmPutIv: number;
}

// ============================================================================
// NEW: Feature 3 - OI Pivot Levels
// ============================================================================
export interface OIPivots {
  putOiWeightedAvg: number;
  callOiWeightedAvg: number;
  combinedPivot: number;
  spotVsPivot: "above" | "below" | "at";
  pivotDistance: number;
  pivotDistancePercent: number;
}

// ============================================================================
// NEW: Feature 4 - Institutional Activity Score
// ============================================================================
export interface InstitutionalActivity {
  score: number;            // 0-100 composite
  oiChangeIntensity: number;
  pcrShift: number;
  freshWritingRatio: number;
  unwindingRatio: number;
  volumeActivity: number;
  ivPercentile: number;
  verdict: string;
}

// ============================================================================
// NEW: Feature 5 - OI Migration Detection
// ============================================================================
export interface OIMigration {
  putMigration: MigrationEvent | null;
  callMigration: MigrationEvent | null;
  interpretation: string;
}

export interface MigrationEvent {
  fromStrike: number;
  toStrike: number;
  direction: "up" | "down";
  oiShifted: number;
  significance: "high" | "medium" | "low";
}

// ============================================================================
// NEW: Feature 7 - IV Skew Analysis
// ============================================================================
export interface IVSkew {
  atmIv: number;
  putSkew: number;   // avg Put IV for OTM puts − ATM IV
  callSkew: number;  // avg Call IV for OTM calls − ATM IV
  skewDirection: "put_skew" | "call_skew" | "neutral";
  skewIntensity: number;
  interpretation: string;
}

// ============================================================================
// Updated StockAnalysis with all new features
// ============================================================================
export interface StockAnalysis {
  symbol: string;
  currentPrice: number;
  priceChange: number;
  priceChangePercent: number;
  lastUpdated: string;
  marketStatus: string;
  optionChain: OptionChainRow[];
  supports: SupportLevel[];
  resistances: ResistanceLevel[];
  alerts: Alert[];
  pcr: number;
  atmStrike: number;
  totalCallOi: number;
  totalPutOi: number;
  totalCallChangeOi: number;
  totalPutChangeOi: number;
  expiryDate: string;
  expectedMove: ExpectedMove;
  // New features
  straddlePremium: StraddlePremium;
  oiPivots: OIPivots;
  institutionalActivity: InstitutionalActivity;
  oiMigration: OIMigration;
  ivSkew: IVSkew;
  liquidityIntelligence: LiquidityIntelligence;
}

// ============================================================================
// Liquidity Intelligence Engine Types
// ============================================================================
export interface MarketDepthLevel {
  price: number;
  quantity: number;
  orders: number;
}

export interface MarketDepthData {
  buy: MarketDepthLevel[];
  sell: MarketDepthLevel[];
  totalBuyQty: number;
  totalSellQty: number;
}

export interface LiquidityIntelligence {
  // Core metrics
  bidStrength: number;              // 0-100
  askStrength: number;              // 0-100
  liquidityImbalance: number;       // -100 (sellers) to +100 (buyers)
  depthScore: number;               // 0-100 multi-level depth quality
  
  // Detection signals
  absorptionStatus: AbsorptionStatus;
  withdrawalStatus: WithdrawalStatus;
  
  // Probabilities
  breakoutProbability: number;      // 0-100
  breakdownProbability: number;     // 0-100
  
  // Final confidence (combines OI engine + liquidity)
  supportLiquidityConfidence: number;   // 0-100
  resistanceLiquidityConfidence: number;// 0-100
  finalSupportConfidence: number;       // 0-100 blended
  finalResistanceConfidence: number;    // 0-100 blended
  
  // Labels
  supportVerdict: string;
  resistanceVerdict: string;
  aiDecision: string;
  
  // Depth breakdown
  depthBuyLevels: MarketDepthLevel[];
  depthSellLevels: MarketDepthLevel[];
}

export interface AbsorptionStatus {
  buyerAbsorption: boolean;         // large sell orders but price not falling
  sellerAbsorption: boolean;        // large buy orders but price not rising
  absorptionSide: "buyers" | "sellers" | "none";
  intensity: number;                // 0-100
  description: string;
}

export interface WithdrawalStatus {
  bidWithdrawal: boolean;           // bid qty dropping + price falling
  askWithdrawal: boolean;           // ask qty dropping + price rising
  withdrawalSide: "bid" | "ask" | "none";
  intensity: number;
  description: string;
}

export interface ScoringWeights {
  totalOi: number;
  changeInOi: number;
  oiConcentration: number;
  stability: number;
  freshWriting: number;
}

export interface FnoStock {
  symbol: string;
  name: string;
  instrumentKey: string;
}

// ============================================================================
// NEW: Feature 6 - Watchlist types
// ============================================================================
export interface WatchlistItem {
  symbol: string;
  instrumentKey: string;
  name: string;
  cmp: number;
  change: number;
  changePct: number;
  s1: number;
  r1: number;
  pcr: number;
  bias: "bullish" | "bearish" | "neutral";
  strength: number;
  activityScore: number;
  alertCount: number;
}
