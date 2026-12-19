import { NextResponse } from "next/server";
import { isSpotifyApiError, spotifyFetch } from "@/lib/spotify";

type TimeRange = "short_term" | "medium_term" | "long_term";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);

    const type = searchParams.get("type") === "tracks" ? "tracks" : "artists";

    const timeRangeRaw = searchParams.get("time_range") ?? "short_term";
    const time_range: TimeRange =
      timeRangeRaw === "short_term" || timeRangeRaw === "medium_term" || timeRangeRaw === "long_term"
        ? timeRangeRaw
        : "short_term";

    const limitRaw = Number(searchParams.get("limit") ?? 20);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 50) : 20;

    // One call per request. This route used to fetch each artist separately to fill in genres,
    // up to 20 extra calls per Stats page load. Nothing displays genres, and since July 2026
    // every call counts against a quota shared by the whole developer account.
    const data = await spotifyFetch<{ items: unknown[] }>(
      `/v1/me/top/${type}?time_range=${encodeURIComponent(time_range)}&limit=${limit}`
    );

    return NextResponse.json(data);
  } catch (error: unknown) {
    if (isSpotifyApiError(error)) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    const message = error instanceof Error && error.message ? error.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
