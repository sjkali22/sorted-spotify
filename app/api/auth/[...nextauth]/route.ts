import NextAuth, { type NextAuthOptions } from "next-auth";
import type { JWT } from "next-auth/jwt";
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
    },

    async session({ session, token }) {
      session.accessToken = token.accessToken;
      session.scope = token.scope;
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

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };