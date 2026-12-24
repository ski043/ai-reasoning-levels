import type { Metadata, Viewport } from "next";
import { ROOM } from "@/lib/room";
import "./globals.css";

export const metadata: Metadata = {
  title: ROOM.name,
  description: ROOM.description,
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#03090c" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
