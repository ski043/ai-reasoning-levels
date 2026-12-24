import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Listening Room · Room 10",
  description: "A hotel room on the floor of the ocean.",
  icons: { icon: "data:," },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
