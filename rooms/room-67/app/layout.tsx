import type { Metadata, Viewport } from "next";
import "@fontsource/caprasimo/latin-400.css";
import "@fontsource/alegreya-sans/latin-400.css";
import "@fontsource/alegreya-sans/latin-700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 67 · The Keepsake",
  description: "The attic room of a hotel inside a snow globe, shortly before midnight.",
};

export const viewport: Viewport = { themeColor: "#14264a", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
