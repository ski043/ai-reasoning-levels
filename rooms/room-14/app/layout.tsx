import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 14 · The Neighbour's Window",
  description: "A hotel room at the bottom of the sea.",
};

export const viewport: Viewport = { themeColor: "#02080d" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
