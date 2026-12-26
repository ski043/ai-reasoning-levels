import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "Tsukimi Suite · Room 60",
  description: "New Year's Eve above a snow-covered mountain lake.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
