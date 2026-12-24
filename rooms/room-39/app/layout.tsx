import type { Metadata } from "next";
import "./room.css";

export const metadata: Metadata = {
  title: "The Snowglobe Suite · Room 39",
  description:
    "A Christmas hideaway in the Alps. Explore the suite and reserve a stay under the northern lights.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
