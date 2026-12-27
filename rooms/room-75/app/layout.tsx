import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Last Minute — Suite XII",
  description: "A hotel room behind the face of a great clock, shortly before midnight on New Year's Eve.",
};

export const viewport: Viewport = {
  themeColor: "#07060d",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
