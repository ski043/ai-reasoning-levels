import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Mitzihorn Suite",
  description: "A warm hotel room on New Year's Eve, with a small balcony and a view of the mountain.",
};

export const viewport: Viewport = { themeColor: "#0b1f1c", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
