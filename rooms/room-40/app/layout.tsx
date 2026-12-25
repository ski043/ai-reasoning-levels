import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Northstar · Suite 40",
  description: "Spend Christmas aboard a private sleeper in the snowy mountains.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
