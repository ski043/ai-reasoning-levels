import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Suite 56 — The Horologist's Observatory",
  description:
    "Explore Suite 56 on New Year's Eve shortly before midnight — a 3D Art Deco observatory penthouse and live hotel booking system.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
