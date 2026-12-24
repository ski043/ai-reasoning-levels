import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Starlight Chalet — Suite 46",
  description: "An Alpine Christmas Observatory Hotel Suite in 3D.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
