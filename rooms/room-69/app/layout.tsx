import type { Metadata } from "next";
import "@fontsource/grenze-gotisch/latin-500.css";
import "@fontsource/grenze-gotisch/latin-600.css";
import "@fontsource/grenze-gotisch/latin-700.css";
import "@fontsource/vollkorn/latin-500.css";
import "@fontsource/vollkorn/latin-500-italic.css";
import "@fontsource/vollkorn/latin-600.css";
import "@fontsource/vollkorn/latin-700.css";
import "@fontsource/vollkorn/latin-900.css";
import "@fontsource/la-belle-aurore/latin-400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Paperweight Suite",
  description: "A hotel room inside a snow globe, which stands on a table in that same hotel room.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
