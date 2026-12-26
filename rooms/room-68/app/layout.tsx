import type { Metadata, Viewport } from "next";
import "@fontsource/federo/latin-400.css";
import "@fontsource/alegreya-sans/latin-400.css";
import "@fontsource/alegreya-sans/latin-400-italic.css";
import "@fontsource/alegreya-sans/latin-500.css";
import "@fontsource/alegreya-sans/latin-700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 68, The Last Second",
  description: "A hotel suite behind the great clock, where it has been one second to midnight for a very long time.",
};

export const viewport: Viewport = { themeColor: "#120807" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
