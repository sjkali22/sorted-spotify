import { withAuth } from "next-auth/middleware";

// Next 16 calls this file "proxy" (formerly "middleware"). It sends signed-out visitors to
// /login from the app pages.
export default withAuth(
  {
    pages: { signIn: "/login" },
    callbacks: {
      authorized: ({ token, req }) => {
        const { pathname } = req.nextUrl;

        const isProtected =
          pathname === "/home" ||
          pathname.startsWith("/home/") ||
          pathname === "/stats" ||
          pathname.startsWith("/stats/") ||
          pathname === "/playlists" ||
          pathname.startsWith("/playlists/") ||
          pathname === "/settings" ||
          pathname.startsWith("/settings/");

        if (!isProtected) return true;
        return !!token;
      },
    },
  }
);

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)",
  ],
};