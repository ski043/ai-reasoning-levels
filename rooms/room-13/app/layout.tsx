import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 13 · Hill View",
  description: "A hotel room at the bottom of the sea.",
  icons: {
    // drawn here so that nothing is downloaded and nothing is missing
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='30' fill='%2306222c' stroke='%23c9a45c' stroke-width='4'/%3E%3Cpath d='M10 40Q32 16 54 40Q32 50 10 40Z' fill='%238ff0d0'/%3E%3Ccircle cx='32' cy='36' r='6' fill='%23061820'/%3E%3C/svg%3E",
  },
};

export const viewport: Viewport = { themeColor: "#04121a" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
