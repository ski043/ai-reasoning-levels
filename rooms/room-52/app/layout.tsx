import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Snow Globe Suite · Room 52",
  description: "A hotel room inside a snow globe, open for Christmas.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
