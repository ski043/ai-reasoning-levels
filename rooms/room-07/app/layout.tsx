import type { Metadata, Viewport } from "next";
import "@fontsource/la-belle-aurore/400.css";
import "@fontsource/old-standard-tt/400.css";
import "@fontsource/old-standard-tt/400-italic.css";
import "@fontsource/old-standard-tt/700.css";
import "./room.css";
import { ROOM } from "../lib/shared/room.ts";

export const metadata: Metadata = {
  title: ROOM.name,
  description: ROOM.description,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#01070a",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
