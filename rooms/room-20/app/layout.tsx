import type { Metadata } from "next";
import "./hotel.css";

export const metadata: Metadata = {
  title: "The Manta Suite · Room 20",
  description: "Explore an underwater retreat overlooking the reef and reserve your stay.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
