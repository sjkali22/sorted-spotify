import { NextResponse } from "next/server";
import { getSpotifyToken } from "@/lib/auth";

type ErrorBody = {
  error?: {
    message?: string;
    // "QUOTA_EXCEEDED" on a 429 when the developer account's API quota is used up (July 2026)
    reason?: string;
  };
  message?: string;
};

export type SpotifyApiError = {
  status: number;
  message: string;
  retryAfter?: number;
};

function makeError(status: number, message: string, retryAfter?: number): SpotifyApiError {
  const err: SpotifyApiError = { status, message };
  if (status === 429 && typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0) {
    err.retryAfter = Math.floor(retryAfter);
  }
  return err;
}

export function isSpotifyApiError(error: unknown): error is SpotifyApiError {
  if (!error || typeof error !== "object") return false;

  const candidate = error as Partial<SpotifyApiError>;
  return typeof candidate.status === "number" && typeof candidate.message === "string";
}

function parseRetryAfterSeconds(res: Response): number | undefined {
  const ra = res.headers.get("retry-after");
  if (!ra) return undefined;

  const n = Number(ra);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);

  const t = Date.parse(ra);
  if (Number.isFinite(t)) {
    const diff = t - Date.now();
    if (diff > 0) return Math.ceil(diff / 1000);
  }

  return undefined;
}

async function safeJson(res: Response): Promise<unknown> {
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) {
    try {
      const text = await res.text();
      return text ? { message: text } : {};
    } catch {
      return {};
    }
  }

  try {
    return await res.json();
  } catch {
    return {};
  }
}

function getErrorMessage(data: unknown, status: number) {
  if (!data || typeof data !== "object") {
    return `Spotify API error (${status})`;
  }

  const body = data as ErrorBody;
  return body.error?.message ?? body.message ?? `Spotify API error (${status})`;
}

function getThrownMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "";
}

export type SpotifyAuth = {
  accessToken: string;
  // Scopes the user granted, space-separated
  scope: string;
};

// The signed-in user's Spotify access token and scopes. Throws a SpotifyApiError (401) when
// nobody is signed in or the sign-in has expired.
export async function getSpotifyAuth(): Promise<SpotifyAuth> {
  const token = await getSpotifyToken();
  if (token?.error === "RefreshTokenExpired") {
    throw makeError(401, "Your Spotify sign-in has expired. Please sign in again.");
  }

  if (!token?.accessToken) throw makeError(401, "Not authenticated");
  return { accessToken: token.accessToken, scope: token.scope ?? "" };
}

// Calls the Spotify Web API. Pass `accessToken` when making several calls in one request, so the
// token is read (and, near expiry, renewed) once instead of per call.
export async function spotifyFetch<T>(
  path: string,
  init?: RequestInit & { accessToken?: string }
): Promise<T> {
  const { accessToken: givenToken, ...requestInit } = init ?? {};
  const accessToken = givenToken ?? (await getSpotifyAuth()).accessToken;

  let res: Response;
  try {
    res = await fetch(`https://api.spotify.com${path}`, {
      ...requestInit,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        ...(requestInit.headers ?? {}),
      },
      cache: "no-store",
    });
  } catch (error: unknown) {
    const message = getThrownMessage(error);
    throw makeError(502, `Failed to reach Spotify API${message ? `: ${message}` : ""}`);
  }

  if (res.status === 429) {
    const retryAfter = parseRetryAfterSeconds(res) ?? 30;
    const body = (await safeJson(res)) as ErrorBody;
    const message =
      body.error?.reason === "QUOTA_EXCEEDED"
        ? "This app has used up its Spotify API quota for now"
        : "Spotify rate limit reached";
    throw makeError(429, message, retryAfter);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const data = await safeJson(res);

  if (!res.ok) {
    throw makeError(res.status, getErrorMessage(data, res.status));
  }

  return data as T;
}

// Turns an error thrown in a route into its JSON response. A 429 carries `retryAfter` (seconds)
// in the body and a Retry-After header, which the pages use to wait before retrying.
export function spotifyErrorResponse(error: unknown, fallbackMessage: string) {
  if (isSpotifyApiError(error)) {
    if (error.status === 429) {
      const retryAfter = error.retryAfter ?? 30;
      return NextResponse.json(
        { error: error.message, retryAfter },
        { status: 429, headers: { "retry-after": String(retryAfter) } }
      );
    }

    return NextResponse.json({ error: error.message }, { status: error.status });
  }

  const message = getThrownMessage(error);
  return NextResponse.json(
    { error: message ? `${fallbackMessage}: ${message}` : fallbackMessage },
    { status: 500 }
  );
}

// Accepts a playlist id, a spotify:playlist: URI or an open.spotify.com link, and returns the id.
export function normalizePlaylistId(input: string | undefined) {
  if (!input) return null;

  const urlMatch = input.match(/open\.spotify\.com\/playlist\/([0-9A-Za-z]+)/);
  if (urlMatch?.[1]) return urlMatch[1];

  const uriMatch = input.match(/^spotify:playlist:([0-9A-Za-z]+)$/);
  if (uriMatch?.[1]) return uriMatch[1];

  if (/^[0-9A-Za-z]+$/.test(input)) return input;

  return null;
}
