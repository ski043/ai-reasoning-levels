import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Suite 45 — The Bathysphere Observatory",
  description:
    "An Art Deco teak-and-brass abyssal hotel suite anchored 3,842 meters beneath the ocean.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
