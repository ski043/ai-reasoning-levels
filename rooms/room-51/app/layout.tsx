import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 51: The Lost Property Suite",
  description: "The smallest room in the hotel: a mouse hole behind the lobby skirting board, furnished with everything the big guests ever lost.",
};

export const viewport: Viewport = { themeColor: "#0b0705" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
