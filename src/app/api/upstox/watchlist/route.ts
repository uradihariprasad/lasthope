import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { userWatchlist } from "@/db/schema";
import { eq } from "drizzle-orm";
import { findStock } from "@/lib/fno-instruments";

export async function GET() {
  try {
    const items = await db.select().from(userWatchlist);
    return NextResponse.json({ items });
  } catch {
    return NextResponse.json({ items: [] });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { symbol, action } = body;

    if (!symbol) {
      return NextResponse.json({ error: "Symbol required" }, { status: 400 });
    }

    if (action === "remove") {
      await db.delete(userWatchlist).where(eq(userWatchlist.symbol, symbol.toUpperCase()));
      return NextResponse.json({ success: true, action: "removed" });
    }

    const stock = findStock(symbol);
    if (!stock) {
      return NextResponse.json({ error: "Stock not found" }, { status: 404 });
    }

    // Upsert
    const existing = await db.select().from(userWatchlist).where(eq(userWatchlist.symbol, stock.symbol));
    if (existing.length === 0) {
      await db.insert(userWatchlist).values({
        symbol: stock.symbol,
        instrumentKey: stock.instrumentKey,
      });
    }

    return NextResponse.json({ success: true, action: "added" });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed" },
      { status: 500 }
    );
  }
}
