import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 74 · The Whale Watch",
  description: "A top-floor hotel room on the last night of the year.",
  icons: { icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='6' fill='%230b1024'/><path d='M5 17c4-6 13-8 18-3 1-2 3-4 5-4-1 2-1 3 0 5-2 0-3-1-4 0-2 7-14 9-19 2z' fill='%23d7ab5a'/></svg>" },
};

export const viewport: Viewport = { themeColor: "#05070f" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
