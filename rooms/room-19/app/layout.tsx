import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Whalesong Suite · Room 19",
  description: "Explore a private observation suite on the ocean floor.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
