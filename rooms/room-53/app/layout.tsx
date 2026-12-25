import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 53: The Snow Globe Suite",
  description: "A Christmas hotel room with a fire, a cat, a snow globe, and a red button you are asked not to press.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
