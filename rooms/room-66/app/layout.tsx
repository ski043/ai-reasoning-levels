import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Small Hours",
  description: "An attic suite where it is always a few minutes to midnight.",
};

export const viewport: Viewport = { themeColor: "#0b1210" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
