import type { Metadata, Viewport } from "next";
import "@fontsource/goudy-bookletter-1911/latin.css";
import "@fontsource-variable/familjen-grotesk";
import "./room.css";

export const metadata: Metadata = {
  title: "Low Tide, Room 05",
  description: "The only room on the ocean floor with a view of the moon.",
};
export const viewport: Viewport = { themeColor: "#1a0c10" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
