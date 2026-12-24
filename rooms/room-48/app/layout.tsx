import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Suite 48 — The Snowglobe Conservatory",
  description:
    "Explore a warm alpine Christmas hotel room in 3D with a crackling hearth, aurora window view, miniature train, working light switch, red magic button, and live booking concierge.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
