import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Suite 57 — The Midnight Observatory",
  description:
    "New Year's Eve at the Grand Hotel: explore Suite 57 in 3D, step onto the snowy balcony above the midnight fireworks, and book your stay.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
