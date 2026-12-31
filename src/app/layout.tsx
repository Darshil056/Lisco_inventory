import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lisco Inventory & Service Portal",
  description:
    "Printer, Ink & Spare Parts Multi-Warehouse Inventory, Barcode, Dispatch & Mechanic Portal",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.png?v=2", type: "image/png", sizes: "64x64" },
      { url: "/icons/icon-192.png?v=2", type: "image/png", sizes: "192x192" },
    ],
    apple: "/icons/icon-192.png?v=2",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Lisco Inventory",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1d4ed8",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-zinc-50 text-zinc-950 antialiased"
      >
        {children}
        <Toaster richColors position="top-center" />
      </body>
    </html>
  );
}
