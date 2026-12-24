import "./globals.css";
import { room } from "@/lib/room";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: room.name + " · Room 21",
  description: room.description,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
