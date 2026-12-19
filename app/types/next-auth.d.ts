import type { DefaultSession } from "next-auth";

// "RefreshAccessTokenError": a refresh failed for a reason that may clear up, so it is retried.
// "RefreshTokenExpired": Spotify rejected the refresh token (expired after six months, or
// revoked). It can't be retried; the user has to sign in again.
type SpotifyAuthError = "RefreshAccessTokenError" | "RefreshTokenExpired";

declare module "next-auth" {
  interface Session extends DefaultSession {
    user?: DefaultSession["user"] & {
      // Spotify user id
      id?: string;
    };
    accessToken?: string;
    scope?: string;
    error?: SpotifyAuthError;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    accessToken?: string;
    refreshToken?: string;
    accessTokenExpires?: number;
    scope?: string;
    error?: SpotifyAuthError;
  }
}
