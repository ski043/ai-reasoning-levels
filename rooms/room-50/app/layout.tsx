import "@fontsource/goudy-bookletter-1911/latin-400.css";
import "@fontsource-variable/jost";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { ROOM } from "@/lib/booking/room";

export const metadata: Metadata = {
  title: `${ROOM.name}, room 2512`,
  description: ROOM.description,
};

export const viewport: Viewport = {
  themeColor: "#050f17",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
