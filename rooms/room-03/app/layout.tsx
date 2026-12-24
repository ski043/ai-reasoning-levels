import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Drowned Light",
  description: "A hotel room in the lantern of a sunken lighthouse.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
