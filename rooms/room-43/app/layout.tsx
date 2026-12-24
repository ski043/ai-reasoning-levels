import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Bathysphere Suite — Abyssal Hotel Room 43",
  description:
    "Explore a 3D luxury bathysphere hotel suite 3,800 meters beneath the ocean and reserve your stay.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
