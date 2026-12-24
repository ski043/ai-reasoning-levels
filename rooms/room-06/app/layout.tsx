import type { Metadata } from "next";
import { ROOM } from "@/lib/booking/room";
import "@fontsource/old-standard-tt/400.css";
import "@fontsource/old-standard-tt/400-italic.css";
import "@fontsource/im-fell-dw-pica/400.css";
import "@fontsource/la-belle-aurore/400.css";
import "./globals.css";

export const metadata: Metadata = { title: ROOM.name, description: ROOM.description };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
