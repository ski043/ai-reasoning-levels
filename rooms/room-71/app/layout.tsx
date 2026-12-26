import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 71 · The Midnight Room",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
