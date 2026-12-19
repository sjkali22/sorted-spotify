# Revival notes

A running log of what was changed while bringing Sorted Spotify back to life in December 2026, and why.

- Branch: `revive/local-2026`, created from `main` at `490e2c0` ("Improve project README", 28 Jun 2026).
- Goal: run the app locally, update it for Spotify Web API changes made since it was archived, then optimise it.

---

## Phase 1: choosing the working copy (18 Dec 2026)

There were two local copies in the `Final Project` folder, both last modified on 28 Jun 2026.

| Folder | Git repo? | Matches commit | vs `origin/main` | Local-only files |
|---|---|---|---|---|
| `sorted-spotify` | No (its `.git` folder was empty) | `f6abcd2` (14 Mar 2026) | Missing the 2 docs-only archive commits | `.env.local`, `.vercel/` |
| `sorted-spotify-github-current` | Yes | `490e2c0` (28 Jun 2026) | Level (0 ahead, 0 behind) | none |

What the comparison showed:

- The app code is identical in both copies. `sorted-spotify` lacks only the two June 2026 commits, which changed `README.md`, `.env.example` and `.gitignore`.
- Ignoring line endings, every tracked file in `sorted-spotify` matches commit `f6abcd2` exactly. Its LF line endings differ from the CRLF in the git copy (`core.autocrlf=true`), but that's cosmetic.
- `sorted-spotify` also had an empty leftover folder, `app/api/spotify/debug-token/`. Its route was deleted in commit `04e07e9`.

Decision and actions:

- `sorted-spotify-github-current` is now the working copy.
- `git pull --ff-only` reported "Already up to date".
- `.env.local` and `.vercel/` were copied in from `sorted-spotify`. Both are covered by `.gitignore` (`.env*`, with `!.env.example`, and `.vercel`), and `git status` stays clean.
- The temporary comparison clone, `sorted-spotify-fresh`, was deleted.
- The old `sorted-spotify` folder was left in place for the owner to rename to `sorted-spotify_old` and delete later.

---

## Phase 2: running it locally (18 Dec 2026)

No code was changed in this phase.

Environment:

- Node 22.24.0, npm 10.9.9. Next 16.1.6 needs Node 20.9 or later.
- `.env.local` sets all four variables. `NEXTAUTH_URL` is `http://127.0.0.1:3000`. Spotify no longer accepts `localhost` redirect URIs and requires the loopback IP instead. The README still says `localhost`, so it's out of date.

Install and build:

| Check | Result |
|---|---|
| `npm ci` (clean install from the lockfile) | 371 packages, lockfile unchanged |
| `npm run lint` | Clean |
| `npx tsc --noEmit` | Clean |
| `npm run build` | Passes. One warning: the `middleware` file convention is deprecated in favour of `proxy` |
| `npm audit` | 20 vulnerabilities: 3 critical, 11 high, 5 moderate, 1 low. The critical ones are `next` and `next-auth` (both direct dependencies) and `cross-spawn`. All have fixes available. `npm audit` proposes `next@16.5.3`, which updates `next` within the same major version. |

`npm ls` labels five packages "extraneous": `@emnapi/*`, `@napi-rs/wasm-runtime` and `@tybys/wasm-util`. They're WebAssembly fallbacks pulled in by Tailwind, they're listed in the lockfile, and they're harmless.

Smoke test against `npm run dev`, signed out:

- `/` and `/login` return 200.
- `/home`, `/stats`, `/playlists` and `/settings` return a 307 redirect to `/login?callbackUrl=…`.
- Every `/api/spotify/*` route returns 401 `{"error":"Not authenticated"}`.
- `/api/auth/providers` lists Spotify, with `127.0.0.1:3000` callback URLs.
- The sign-in flow builds a correct Spotify authorise URL: the 10 expected scopes, with `redirect_uri=http://127.0.0.1:3000/api/auth/callback/spotify`. Spotify answers by sending the browser on to its login page, not with an `INVALID_CLIENT` error. That suggests the Spotify app still exists and the redirect URI is registered.
- A `client_credentials` token request with the stored client ID and secret returned HTTP 200, so both credentials are still valid.
- The dev server log showed no errors apart from the `middleware` deprecation warning.

Signed in, checked in the browser by the owner:

- Spotify sign-in completed: `/api/auth/callback/spotify` returned 302 into the app.
- Home, Stats, Playlists and Settings all loaded and worked.
- Server log: the now-playing, recently-played and top routes and the playlists list all returned 200. No errors.
- Not yet exercised: the playlist detail and track list (`/api/spotify/playlists/[id]/items`) and the playlist tools that rewrite a playlist (`apply-order`: sort, shuffle, dedupe, clean). These use the playlist item endpoints Spotify changed in February 2026, so phase 3 should test them first, on a throwaway playlist.

Phase 2 is complete: the app runs locally against Spotify as it stood when it was archived.

Carried forward to phase 3 (Spotify API changes) and phase 4 (optimisation). Phase 3 handled the `invalid_grant` and README items:

- Handle `invalid_grant` on refresh by clearing the stored Spotify tokens and forcing a fresh sign-in, as the README already notes.
- Rename `middleware.ts` to `proxy.ts`.
- Work through the `npm audit` findings, starting with `next` and `next-auth`.
- Update the README's `localhost` references to `127.0.0.1`.

---

## Phase 3: Spotify Web API changes (18 Dec 2026)

### What Spotify changed

Sources: Spotify's official Web API changelogs ([Feb](https://developer.spotify.com/documentation/web-api/references/changes/february-2026), [Mar](https://developer.spotify.com/documentation/web-api/references/changes/march-2026), [May](https://developer.spotify.com/documentation/web-api/references/changes/may-2026), [Jul](https://developer.spotify.com/documentation/web-api/references/changes/july-2026) and [Dec](https://developer.spotify.com/documentation/web-api/references/changes/december-2026) 2026), and the developer blog posts on [refresh token expiry](https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration) (18 Jun), [developer access](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security) (6 Feb), [quotas](https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates) (23 Jul) and [the new tiers](https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers) (8 Dec). No changelog pages exist for August to November.

| Change | Effect on this app | Action |
|---|---|---|
| Refresh tokens expire 6 months after sign-in; refreshing doesn't extend them. An expired token gets `400 invalid_grant`, and Spotify asks apps not to retry (effective 20 Jul 2026) | Broken. The app set a generic error, kept the dead token and retried it on every request. Nothing sent the user back to sign in | **Fixed** (see below) |
| `GET /me` no longer returns `email`, `country`, `product`, `followers` or `explicit_content` (Feb) | Settings showed the email fallback, which was stored mis-encoded and displayed as `â€”` | **Fixed**: email removed from Settings |
| API quota counted per developer account across all Client IDs; a used-up quota returns `429` with `reason: "QUOTA_EXCEEDED"` (Jul) | The top artists route fetched each artist again to fill in genres: up to 20 extra calls per Stats load, for data nothing displays | **Fixed**: those calls removed; quota errors get their own message |
| Playlist `tracks` renamed `items`; playlist item `track` renamed `item`; `/playlists/{id}/tracks` replaced by `/items` (Feb) | Already handled in Feb/Mar 2026 (commits `7472f5a`, `2abd7ee`, `2fb8c29`). The `Playlist.tracks` type field is stale but never read | None |
| `GET /playlists/{id}/items` works for playlists the user doesn't own or collaborate on (Dec correction of a Feb restriction) | Track lists of followed playlists should load again | Needs a live check |
| Artist `popularity`/`followers`, track `popularity`/`linked_from` removed (Feb); `/search` limit cut; several catalogue endpoints removed (some restored in Dec) | None of these are used | None |
| Development Mode renamed **Personal tier**: owner needs Premium, at most 5 users, up to 25 Client IDs per developer (Feb, Jul, Dec) | Fine for a personal project. Sign-in works, so the owner's account qualifies | README updated |
| Updated Developer Terms apply to existing developers from **7 Jan 2027** (8 Dec blog) | Account-level, not code | **Owner action:** check the Spotify developer dashboard for terms to accept |

### Code changes

- `app/api/auth/[...nextauth]/route.ts`
  - On `400 invalid_grant` (or a missing refresh token), the app drops the Spotify tokens and sets `error: "RefreshTokenExpired"`. After that it never retries.
  - Other refresh failures still set `RefreshAccessTokenError` and are retried, since they may clear up.
  - The access token is renewed 5 minutes before it expires, not after.
  - The session now includes `user.id` (the Spotify user id, from `token.sub`).
  - The three repeated type casts are replaced by typed callbacks.
- `app/types/next-auth.d.ts`: typed the error union, `refreshToken`, `accessTokenExpires` and `user.id`.
- `app/providers.tsx`
  - `SessionProvider` re-checks the session every 5 minutes. In the App Router, `getServerSession` can't write cookies, so this browser-side check is the only place a renewed token is saved.
  - A new `ExpiredSessionGuard` signs the user out to `/login?expired=1` when the session has `RefreshTokenExpired`. Signing out, rather than redirecting, avoids a loop: the login page sends signed-in users to `/home`.
- `app/(public)/login/page.tsx`: shows "Your Spotify sign-in has expired…" when `?expired=1` is in the URL.
- `lib/spotify.ts`: `getSpotifyAccessToken` returns 401 "Your Spotify sign-in has expired" instead of using a dead token. A `429` with `QUOTA_EXCEEDED` gets its own message.
- `app/api/spotify/top/route.ts`: removed the per-artist genre lookups. Artists and tracks now share one call.
- `app/(app)/settings/page.tsx`
  - Removed the email (no longer provided).
  - The Spotify user id now shows. It always showed `-` before, because nothing put it in the session.
  - Fixed the mis-encoded `â€”` fallbacks.
- `app/(app)/home/page.tsx`: fixed the mis-encoded `â€¢` separator. It shows as `Artist • Album` on narrow screens.
- `README.md` and `.env.example`
  - Changed `localhost` to `127.0.0.1`.
  - Rewrote the refresh-token note: it's now handled, not a to-do.
  - Added the Personal tier requirements.

### Verification

- `npm run lint`, `npx tsc --noEmit` and `npm run build` all pass. The only warning is still the `middleware` deprecation.
- **Expired refresh token, server side.** The test used a session cookie signed with the app's own secret, holding an expired access token and a fake refresh token. Spotify answers a fake refresh token with the same `400 invalid_grant` it gives an expired one.
  - `/api/spotify/me` returned 401 "Your Spotify sign-in has expired".
  - `/api/auth/session` returned `error: "RefreshTokenExpired"` and saved a cookie without `accessToken`, `refreshToken` or `accessTokenExpires`, so nothing retries them.
- **Expired refresh token, in the browser.** Headless Edge, with the same cookie, opened `/home`.
  - The browser was signed out and ended up at `/login?expired=1` with the notice showing.
  - The session cookie was cleared, and there was no redirect loop.
- The owner's real session kept working through the changes (`now-playing` 200 in the server log).

Checked by the owner in the browser (19 Dec 2026). Everything worked:

1. Settings shows the Spotify user id, no email row and no `â€”`.
2. Stats still shows artist pictures now that the genre lookups are gone.
3. Playlists: a playlist the owner owns opens with its track list, and so does one they only follow (the December change).
4. On a throwaway playlist: Sort or Shuffle completes, and the new order shows in Spotify.

The server log agrees: `playlists/[id]/items` returned 200 twice, and `apply-order` returned 200 twice. No errors.

Phase 3 is complete: the app works with the Spotify Web API as it stands in December 2026.

Carried forward to phase 4 (optimisation):

- Rename `middleware.ts` to `proxy.ts` (Next 16 deprecation).
- Work through the `npm audit` findings, starting with `next` and `next-auth`.
- Stop sending the Spotify access token to the browser. `/api/auth/session` includes it, but no client code reads it, and server routes could read the token directly instead.
- The `items` and `apply-order` routes duplicate the session and token checks from `lib/spotify.ts` and show older error text. Make them use the shared helper.
- Tidy-ups: the stale `Playlist.tracks` type, and the byte-order marks (BOMs) at the start of `playlists/page.tsx` and `(public)/page.tsx`.
