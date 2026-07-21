import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { accessToken } = body;

    if (!accessToken || typeof accessToken !== "string") {
      return NextResponse.json({ error: "Access token is required" }, { status: 400 });
    }

    const cleanToken = accessToken.trim();

    if (cleanToken.length < 10) {
      return NextResponse.json({ error: "Access token appears too short" }, { status: 400 });
    }

    // Try up to 3 times — Upstox sometimes returns HTML on first attempt
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch("https://api.upstox.com/v2/user/profile", {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${cleanToken}`,
          },
        });

        const text = await response.text();

        // HTML error page — transient, retry
        if (text.startsWith("<!") || text.toLowerCase().startsWith("<html")) {
          if (attempt < 2) {
            await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
            continue;
          }
          return NextResponse.json(
            { error: "Upstox API is temporarily unavailable. Please try again in a few seconds." },
            { status: 503 }
          );
        }

        // Try parsing JSON
        let data;
        try {
          data = JSON.parse(text);
        } catch {
          if (attempt < 2) {
            await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
            continue;
          }
          return NextResponse.json(
            { error: "Upstox returned an invalid response. Please try again." },
            { status: 502 }
          );
        }

        // Rate limited — retry
        if (response.status === 429) {
          if (attempt < 2) {
            await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
            continue;
          }
          return NextResponse.json(
            { error: "Rate limit exceeded. Please wait a moment and try again." },
            { status: 429 }
          );
        }

        // Auth error — don't retry
        if (response.status === 401) {
          return NextResponse.json(
            { error: data?.message || "Invalid or expired access token. Please generate a new token." },
            { status: 401 }
          );
        }

        // Other HTTP errors
        if (!response.ok) {
          return NextResponse.json(
            { error: data?.message || data?.error || `Upstox error (${response.status})` },
            { status: response.status }
          );
        }

        // Check Upstox status field
        if (data.status !== "success") {
          return NextResponse.json(
            { error: data.message || "Token validation failed" },
            { status: 401 }
          );
        }

        // Success
        return NextResponse.json({
          valid: true,
          user: data.data,
        });

      } catch (fetchErr) {
        // Network error — retry
        if (attempt < 2) {
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
          continue;
        }
        throw fetchErr;
      }
    }

    return NextResponse.json(
      { error: "Failed to reach Upstox API after multiple attempts. Please try again." },
      { status: 503 }
    );

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: `Connection failed: ${message}. Please check your internet and try again.` },
      { status: 500 }
    );
  }
}
