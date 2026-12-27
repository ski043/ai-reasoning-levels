import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Room 73 · The Last Minute",
  description: "A hotel room behind a great clock, shortly before midnight on New Year's Eve.",
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='15' fill='%23141226' stroke='%23d8a95a' stroke-width='2'/%3E%3Cpath d='M16 16V6M16 16l-3-6' stroke='%23f3d58e' stroke-width='2' fill='none'/%3E%3C/svg%3E",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
