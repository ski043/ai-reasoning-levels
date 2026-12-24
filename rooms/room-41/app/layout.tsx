import type { Metadata, Viewport } from "next";
import "@fontsource/old-standard-tt/400.css";
import "@fontsource/old-standard-tt/400-italic.css";
import "@fontsource/old-standard-tt/700.css";
import "@fontsource-variable/work-sans/index.css";
import { ROOM } from "@/lib/booking/room";
import "./globals.css";

export const metadata: Metadata = {
  title: ROOM.name,
  description: ROOM.description,
};

export const viewport: Viewport = { themeColor: "#03090d", colorScheme: "dark" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
