import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Eleven Fifty-Nine · Room 65",
  description: "An airship suite that outruns midnight.",
};

export const viewport: Viewport = { themeColor: "#0a1220" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
