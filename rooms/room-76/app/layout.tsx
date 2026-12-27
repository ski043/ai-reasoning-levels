import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: "Suite 365 — The Year-Keeper's Suite",
  description: "A New Year's Eve suite at the top of the tower. Explore it, then book a night.",
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
