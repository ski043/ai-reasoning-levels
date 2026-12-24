import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 9 — The Lantern Deep",
  description: "A hotel room at the bottom of the ocean.",
  icons: { icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='14' fill='%23062b36' stroke='%23d6a860' stroke-width='3'/><circle cx='16' cy='16' r='5' fill='%237ff5e0'/></svg>" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
