import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import type { NextAuthOptions } from "next-auth";
import { getToken, type JWT } from "next-auth/jwt";
import SpotifyProvider from "next-auth/providers/spotify";

// Renew the access token this long before it expires. The browser re-checks the session every
// 5 minutes (see app/providers.tsx), and only that check can save a renewed token to the
// session cookie, so renewing early means server routes never see an expired token.
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

const spotifyScope = [
  "user-read-email",
  "user-read-private",
  "user-top-read",
  "user-read-recently-played",
  "user-read-playback-state",
  "user-read-currently-playing",
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-public",
  "playlist-modify-private",
].join(" ");

// Drop the Spotify tokens so nothing tries them again. The browser sees the error and signs the
// user out, sending them to sign in again (see app/providers.tsx).
function requireNewSignIn(token: JWT): JWT {
  return {
    ...token,
    accessToken: undefined,
    refreshToken: undefined,
    accessTokenExpires: undefined,
    error: "RefreshTokenExpired",
  };
}

async function refreshSpotifyAccessToken(token: JWT): Promise<JWT> {
  if (!token.refreshToken) {
    return requireNewSignIn(token);
  }

  try {
    const clientId = process.env.SPOTIFY_CLIENT_ID ?? "";
    const clientSecret = process.env.SPOTIFY_CLIENT_SECRET ?? "";

    if (!clientId || !clientSecret) {
      return { ...token, error: "RefreshAccessTokenError" };
    }

    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

    const response = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: String(token.refreshToken),
      }),
      cache: "no-store",
    });

    const refreshed = (await response.json().catch(() => null)) as
      | {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          scope?: string;
          error?: string;
        }
      | null;

    // Since 20 July 2026 a Spotify refresh token expires six months after sign-in, and using it
    // doesn't extend that. An expired or revoked token gets 400 invalid_grant, and Spotify asks
    // apps not to retry it.
    if (response.status === 400 && refreshed?.error === "invalid_grant") {
      return requireNewSignIn(token);
    }

    if (!response.ok || !refreshed?.access_token) {
      return { ...token, error: "RefreshAccessTokenError" };
    }

    return {
      ...token,
      accessToken: refreshed.access_token,
      accessTokenExpires: Date.now() + (refreshed.expires_in ?? 3600) * 1000,
      refreshToken: refreshed.refresh_token ?? token.refreshToken,
      scope: refreshed.scope ?? token.scope,
      error: undefined,
    };
  } catch {
    return { ...token, error: "RefreshAccessTokenError" };
  }
}

// Return the token as is while its access token is good for more than REFRESH_MARGIN_MS,
// otherwise renew it. An expired refresh token is never retried.
async function ensureFreshToken(token: JWT): Promise<JWT> {
  if (token.error === "RefreshTokenExpired") {
    return token;
  }

  if (
    typeof token.accessToken === "string" &&
    typeof token.accessTokenExpires === "number" &&
    Date.now() < token.accessTokenExpires - REFRESH_MARGIN_MS
  ) {
    return token;
  }

  return refreshSpotifyAccessToken(token);
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    SpotifyProvider({
      clientId: process.env.SPOTIFY_CLIENT_ID ?? "",
      clientSecret: process.env.SPOTIFY_CLIENT_SECRET ?? "",
      authorization: {
        params: {
          scope: spotifyScope,
          show_dialog: "true",
          prompt: "consent",
        },
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account }) {
      if (account) {
        const accessToken =
          typeof account.access_token === "string" ? account.access_token : undefined;

        const refreshToken =
          typeof account.refresh_token === "string" ? account.refresh_token : undefined;

        const expiresAtSeconds =
          typeof account.expires_at === "number" ? account.expires_at : undefined;

        const scope =
          typeof account.scope === "string" ? account.scope : token.scope;

        return {
          ...token,
          accessToken,
          refreshToken,
          accessTokenExpires: expiresAtSeconds
            ? expiresAtSeconds * 1000
            : Date.now() + 3600 * 1000,
          scope,
          error: undefined,
        };
      }

      return ensureFreshToken(token);
    },

    // The browser can read the session (/api/auth/session), so it carries only what pages
    // need. The Spotify tokens stay in the encrypted session cookie; server code reads them with
    // getSpotifyToken() below.
    async session({ session, token }) {
      session.error = token.error;

      // NextAuth stores the Spotify user id as the token subject.
      if (session.user && token.sub) {
        session.user.id = token.sub;
      }

      return session;
    },

    async redirect({ url, baseUrl }) {
      if (url.startsWith("/")) return `${baseUrl}${url}`;

      try {
        const parsed = new URL(url);
        if (parsed.origin === baseUrl) return url;
      } catch {}

      return `${baseUrl}/home`;
    },
  },
};

/**
 * Server only: the signed-in user's token, with an access token that's good for at least
 * REFRESH_MARGIN_MS more. Returns null when nobody is signed in.
 *
 * A renewal made here isn't saved: route handlers can't rewrite the session cookie at this
 * point. The browser's 5-minute session check saves renewals.
 */
export async function getSpotifyToken(): Promise<JWT | null> {
  // getToken only needs the cookies; it accepts Next's cookie store as well as a request.
  const req = { cookies: await cookies(), headers: {} } as unknown as NextRequest;
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  return token ? ensureFreshToken(token) : null;
}
