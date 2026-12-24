import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 12 · The Neighbour's Window",
  description: "A room at the bottom of the sea, with a neighbour.",
  icons: {
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='15' fill='%23a9813f'/><circle cx='16' cy='16' r='11' fill='%2306222e'/><ellipse cx='16' cy='16' rx='8' ry='5' fill='%23e8a220'/><circle cx='16' cy='16' r='3' fill='%23000'/></svg>",
  },
};

export const viewport: Viewport = { themeColor: "#02070c" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
