import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Tidewater Suite · Room 72",
  description: "A hotel room two minutes before midnight.",
  icons: { icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='%2312343b'/><text x='16' y='22' font-size='16' font-family='serif' text-anchor='middle' fill='%23e8c57e'>72</text></svg>" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
