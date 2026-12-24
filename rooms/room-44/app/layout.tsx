import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Suite 44 — The Bathysphere Conservatory",
  description:
    "An Art Deco deep-sea hotel suite at 3,840 meters with a panoramic abyssal viewport, tactile brass controls, and real-time booking.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
