"use client";

import { useEffect } from "react";
import { SessionProvider, signOut, useSession } from "next-auth/react";

// When Spotify rejects the refresh token (it expires six months after sign-in, or the user
// revoked access), clear the session and send the user to sign in again.
function ExpiredSessionGuard() {
  const { data: session } = useSession();
  const expired = session?.error === "RefreshTokenExpired";

  useEffect(() => {
    if (expired) void signOut({ callbackUrl: "/login?expired=1" });
  }, [expired]);

  return null;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  // Re-check the session every 5 minutes. Only this browser-side check can save a renewed
  // Spotify token to the session cookie (server routes can't set it), and it is also how an
  // expired refresh token gets noticed.
  return (
    <SessionProvider refetchInterval={5 * 60}>
      <ExpiredSessionGuard />
      {children}
    </SessionProvider>
  );
}
