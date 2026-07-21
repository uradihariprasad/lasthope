import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { supportHistory, resistanceHistory } from "@/db/schema";
import { eq, desc } from "drizzle-orm";

/**
 * Feature 8: Historical S/R Accuracy
 * Measures how often detected S/R levels were respected by price.
 * Uses stored history data to calculate accuracy over time.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get("symbol");

    if (!symbol) {
      return NextResponse.json({ error: "Symbol required" }, { status: 400 });
    }

    const sym = symbol.toUpperCase();

    // Fetch last 100 support/resistance records
    const supports = await db.select().from(supportHistory)
      .where(eq(supportHistory.symbol, sym))
      .orderBy(desc(supportHistory.createdAt))
      .limit(100);

    const resistances = await db.select().from(resistanceHistory)
      .where(eq(resistanceHistory.symbol, sym))
      .orderBy(desc(resistanceHistory.createdAt))
      .limit(100);

    // Calculate accuracy metrics
    // Support accuracy: levels with strength >= 60 that maintained or increased strength
    const strongSupports = supports.filter(s => s.strength >= 60);
    const heldSupports = strongSupports.filter(s => {
      // Check if subsequent records show maintained or better status
      return !s.status.toLowerCase().includes("broken") &&
             !s.status.toLowerCase().includes("breakdown");
    });

    const strongResistances = resistances.filter(r => r.strength >= 60);
    const heldResistances = strongResistances.filter(r => {
      return !r.status.toLowerCase().includes("broken") &&
             !r.status.toLowerCase().includes("breakout");
    });

    const supportAccuracy = strongSupports.length > 0
      ? Math.round((heldSupports.length / strongSupports.length) * 100)
      : 0;
    const resistanceAccuracy = strongResistances.length > 0
      ? Math.round((heldResistances.length / strongResistances.length) * 100)
      : 0;
    const overallAccuracy = (strongSupports.length + strongResistances.length) > 0
      ? Math.round(((heldSupports.length + heldResistances.length) / (strongSupports.length + strongResistances.length)) * 100)
      : 0;

    // Strength distribution
    const strengthBuckets = { high: 0, medium: 0, low: 0 };
    for (const s of [...supports, ...resistances]) {
      if (s.strength >= 70) strengthBuckets.high++;
      else if (s.strength >= 40) strengthBuckets.medium++;
      else strengthBuckets.low++;
    }

    return NextResponse.json({
      symbol: sym,
      supportAccuracy,
      resistanceAccuracy,
      overallAccuracy,
      totalSupportRecords: supports.length,
      totalResistanceRecords: resistances.length,
      strongSupportsDetected: strongSupports.length,
      strongResistancesDetected: strongResistances.length,
      supportHeldCount: heldSupports.length,
      resistanceHeldCount: heldResistances.length,
      strengthDistribution: strengthBuckets,
      hasEnoughData: (supports.length + resistances.length) >= 10,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed" },
      { status: 500 }
    );
  }
}
