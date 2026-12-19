import { NextResponse } from "next/server";
import {
  getSpotifyAuth,
  isSpotifyApiError,
  normalizePlaylistId,
  spotifyErrorResponse,
  spotifyFetch,
} from "@/lib/spotify";

// Spotify accepts at most 100 URIs per playlist write.
const CHUNK_SIZE = 100;

// On a 429, wait for Spotify's Retry-After and try the same chunk again, but only if the wait is
// short. A long wait would hold the request open; the error is returned instead.
const MAX_RATE_LIMIT_RETRIES = 2;
const MAX_RETRY_WAIT_SECONDS = 10;

function chunk<T>(items: T[], size: number) {
  const out: T[][] = [];

  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }

  return out;
}

function isPlaylistItemUri(uri: string) {
  return uri.startsWith("spotify:track:") || uri.startsWith("spotify:episode:");
}

function hasModifyScope(scope: string) {
  const granted = new Set(scope.split(/\s+/).filter(Boolean));
  return granted.has("playlist-modify-public") || granted.has("playlist-modify-private");
}

function buildForbiddenMessage(scope: string, spotifyMessage?: string) {
  if (!hasModifyScope(scope)) {
    return "Spotify rejected the playlist update because the current session is missing playlist modify scope. Sign out and sign in again to grant playlist-modify-public and playlist-modify-private.";
  }

  if (spotifyMessage) {
    return `${spotifyMessage} Spotify only allows modifying playlists you own or can collaborate on.`;
  }

  return "Spotify rejected the playlist update. You can only modify playlists you own or can collaborate on.";
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function POST(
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

  const body = (await req.json().catch(() => null)) as { uris?: unknown } | null;
  const uris = Array.isArray(body?.uris)
    ? body.uris.filter((uri): uri is string => typeof uri === "string" && isPlaylistItemUri(uri))
    : [];

  if (uris.length === 0) {
    return NextResponse.json({ error: "No playlist item URIs were provided." }, { status: 400 });
  }

  let scope = "";
  let written = 0;

  try {
    const auth = await getSpotifyAuth();
    scope = auth.scope;

    const path = `/v1/playlists/${encodeURIComponent(playlistID)}/items`;

    async function write(method: "PUT" | "POST", chunkUris: string[]) {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await spotifyFetch<{ snapshot_id?: string } | undefined>(path, {
            method,
            accessToken: auth.accessToken,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uris: chunkUris }),
          });
        } catch (error: unknown) {
          const wait = isSpotifyApiError(error) && error.status === 429 ? error.retryAfter ?? 1 : null;
          if (wait === null || wait > MAX_RETRY_WAIT_SECONDS || attempt >= MAX_RATE_LIMIT_RETRIES) {
            throw error;
          }
          await sleep(wait * 1000);
        }
      }
    }

    // PUT replaces the playlist's items with the first chunk; POST appends the rest in order.
    let snapshotId: string | undefined;
    for (const [index, chunkUris] of chunk(uris, CHUNK_SIZE).entries()) {
      const result = await write(index === 0 ? "PUT" : "POST", chunkUris);
      snapshotId = result?.snapshot_id ?? snapshotId;
      written += chunkUris.length;
    }

    return NextResponse.json({
      ok: true,
      snapshot_id: snapshotId ?? null,
      total: uris.length,
    });
  } catch (error: unknown) {
    // Once the first write has gone through, the playlist only holds the items written so far.
    // `written` tells the page it was a partial write; resending the full list rewrites the
    // playlist from the start, which the page does before showing this message.
    if (written > 0) {
      const reason = isSpotifyApiError(error) ? error.message : "Spotify playlist update failed";
      return NextResponse.json(
        {
          error: `${reason}. The playlist was only partly rewritten: it now holds the first ${written} of its ${uris.length} items, and the rest are missing from it.`,
          written,
          total: uris.length,
        },
        { status: isSpotifyApiError(error) ? error.status : 502 }
      );
    }

    if (isSpotifyApiError(error) && error.status === 403) {
      return NextResponse.json({ error: buildForbiddenMessage(scope, error.message) }, { status: 403 });
    }

    return spotifyErrorResponse(error, "Spotify playlist update failed");
  }
}
