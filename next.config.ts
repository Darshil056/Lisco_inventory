import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  workboxOptions: {
    skipWaiting: true,
    runtimeCaching: [
      {
        // Never cache private files, invoices, API calls, or admin data responses
        urlPattern: ({ url }) =>
          url.pathname.startsWith("/api/") ||
          url.pathname.startsWith("/admin"),
        handler: "NetworkOnly",
      },
      {
        // App shell static assets
        urlPattern: ({ request }) =>
          request.destination === "style" ||
          request.destination === "script" ||
          request.destination === "font" ||
          request.destination === "image",
        handler: "StaleWhileRevalidate",
        options: {
          cacheName: "lisco-app-shell-assets",
          expiration: {
            maxEntries: 64,
            maxAgeSeconds: 7 * 24 * 60 * 60,
          },
        },
      },
    ],
  },
});

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["bwip-js", "@react-pdf/renderer", "bcrypt"],
  images: {
    unoptimized: true,
  },
};

export default withPWA(nextConfig);
