import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Suite 49 · The Clockmaker's Alpine Observatory",
  description:
    "Explore Suite 49 at Christmas — a 3D vaulted Alpine observatory hotel room with live booking, holds, and waiting list.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
