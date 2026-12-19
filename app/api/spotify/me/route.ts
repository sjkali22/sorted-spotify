import { NextResponse } from "next/server";
import { spotifyErrorResponse, spotifyFetch } from "@/lib/spotify";

type SpotifyMe = {
  id: string;
  display_name: string | null;
  email?: string;
  product?: string;
  images?: { url: string; height: number | null; width: number | null }[];
};

export async function GET() {
  try {
    const me = await spotifyFetch<SpotifyMe>("/v1/me");
    return NextResponse.json(me);
  } catch (error: unknown) {
    return spotifyErrorResponse(error, "Spotify profile request failed");
  }
}
