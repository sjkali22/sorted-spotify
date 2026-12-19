import { NextResponse } from "next/server";
import { normalizePlaylistId, spotifyErrorResponse, spotifyFetch } from "@/lib/spotify";

type RawSpotifyArtist = {
  name?: string | null;
};

type RawSpotifyAlbum = {
  name?: string | null;
  release_date?: string | null;
};

type RawSpotifyShow = {
  name?: string | null;
};

type RawSpotifyItem = {
  type?: string | null;
  uri?: string | null;
  name?: string | null;
  duration_ms?: number | null;
  track_number?: number | null;
  artists?: RawSpotifyArtist[] | null;
  album?: RawSpotifyAlbum | null;
  show?: RawSpotifyShow | null;
  release_date?: string | null;
};

type RawPlaylistItem = {
  added_at?: string | null;
  is_local?: boolean;
  item?: RawSpotifyItem | null;
  track?: RawSpotifyItem | null;
};

type RawPlaylistItemsResponse = {
  items?: RawPlaylistItem[];
  total?: number;
  limit?: number;
  offset?: number;
  next?: string | null;
};

function normalizeTrack(track: RawSpotifyItem | null | undefined) {
  if (!track) return null;

  const type = track.type === "episode" ? "episode" : "track";
  const albumName =
    type === "episode"
      ? typeof track.show?.name === "string"
        ? track.show.name
        : ""
      : typeof track.album?.name === "string"
      ? track.album.name
      : "";

  const releaseDate =
    type === "episode"
      ? typeof track.release_date === "string"
        ? track.release_date
        : ""
      : typeof track.album?.release_date === "string"
      ? track.album.release_date
      : "";

  return {
    type,
    uri: typeof track.uri === "string" ? track.uri : null,
    name: typeof track.name === "string" ? track.name : "",
    duration_ms: typeof track.duration_ms === "number" ? track.duration_ms : 0,
    track_number: typeof track.track_number === "number" ? track.track_number : 0,
    artists: Array.isArray(track.artists)
      ? track.artists.map((artist) => ({
          name: typeof artist?.name === "string" ? artist.name : "",
        }))
      : [],
    album: {
      name: albumName,
      release_date: releaseDate,
    },
  };
}

function normalizePlaylistItem(item: RawPlaylistItem) {
  // Spotify renamed a playlist item's `track` to `item` in February 2026; accept either.
  const source = item.item ?? item.track ?? null;

  return {
    added_at: typeof item.added_at === "string" ? item.added_at : null,
    is_local: Boolean(item.is_local),
    track: normalizeTrack(source),
  };
}

const ITEM_FIELDS = "type,uri,name,duration_ms,track_number,release_date,artists(name),album(name,release_date),show(name)";
const FIELDS = `items(added_at,is_local,item(${ITEM_FIELDS}),track(${ITEM_FIELDS})),total,limit,offset,next`;

export async function GET(
  req: Request,
  ctx: { params: Promise<{ playlistID: string }> }
) {
  const { playlistID: rawPlaylistId } = await ctx.params;
  const playlistID = normalizePlaylistId(rawPlaylistId);

  if (!playlistID) {
    return NextResponse.json(
      { error: `Invalid playlist id received: "${String(rawPlaylistId)}"` },
      { status: 400 }
    );
  }

  const { searchParams } = new URL(req.url);
  const limitValue = Number(searchParams.get("limit") ?? "50");
  const offsetValue = Number(searchParams.get("offset") ?? "0");

  const limit = Number.isFinite(limitValue) ? Math.min(Math.max(limitValue, 1), 50) : 50;
  const offset = Number.isFinite(offsetValue) ? Math.max(offsetValue, 0) : 0;

  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    market: "from_token",
    additional_types: "track,episode",
    fields: FIELDS,
  });

  try {
    const data = await spotifyFetch<RawPlaylistItemsResponse>(
      `/v1/playlists/${encodeURIComponent(playlistID)}/items?${query}`
    );

    return NextResponse.json({
      items: (data.items ?? []).map(normalizePlaylistItem),
      total: Number(data.total ?? 0),
      limit: Number(data.limit ?? limit),
      offset: Number(data.offset ?? offset),
      next: typeof data.next === "string" ? data.next : null,
    });
  } catch (error: unknown) {
    return spotifyErrorResponse(error, "Spotify playlist items request failed");
  }
}
