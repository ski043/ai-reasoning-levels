import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Blue Hour · Suite 62",
  description: "Spend New Year's Eve 42 metres beneath the waves.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
