import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "The Manta Suite · Room 18",
  description: "Explore a private observatory on the ocean floor and reserve your stay.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
