import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev server only. Spotify doesn't accept "localhost" redirect URIs, so the app runs at
  // http://127.0.0.1:3000. Since Next 16.5 the dev server refuses its live-reload connection
  // from any host but localhost unless it's listed here, and the page then keeps reloading.
  allowedDevOrigins: ["127.0.0.1"],

  images: {
    remotePatterns: [
      // Main Spotify image host
      { protocol: "https", hostname: "i.scdn.co" },

      // Spotify CDN variants used for playlist/album/artist images
      { protocol: "https", hostname: "image-cdn-ak.spotifycdn.com" },
      { protocol: "https", hostname: "image-cdn-fa.spotifycdn.com" },
      { protocol: "https", hostname: "image-cdn-uk.spotifycdn.com" },
      { protocol: "https", hostname: "image-cdn-nl.spotifycdn.com" },

      // Other Spotify image hosts that show up sometimes
      { protocol: "https", hostname: "mosaic.scdn.co" },
      { protocol: "https", hostname: "seeded-session-images.scdn.co" },
    ],
  },
};

export default nextConfig;
