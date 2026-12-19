import { NextResponse } from "next/server";
import { spotifyErrorResponse, spotifyFetch } from "@/lib/spotify";

type SpotifyError = { status?: number; message?: string };
type SpotifyPlaylistsPage = {
  items?: unknown[];
  next?: string | null;
  total?: number;
  limit?: number;
  offset?: number;
  error?: SpotifyError;
};

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);

  const limitRaw = Number(searchParams.get("limit") ?? "50");
  const offsetRaw = Number(searchParams.get("offset") ?? "0");

  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 50) : 50;
  const offset = Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0;

  try {
    const data = await spotifyFetch<SpotifyPlaylistsPage>(
      `/v1/me/playlists?limit=${limit}&offset=${offset}`
    );

    return NextResponse.json({
      items: data.items ?? [],
      total: data.total ?? 0,
      limit: data.limit ?? limit,
      offset: data.offset ?? offset,
      next: data.next ?? null,
    });
  } catch (e: unknown) {
    return spotifyErrorResponse(e, "Spotify playlists request failed");
  }
}