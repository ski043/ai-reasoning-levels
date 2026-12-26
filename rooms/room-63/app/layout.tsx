import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Aurora Suite · Room 63",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/vista.webp" as="image" crossOrigin="anonymous" />
      </head>
      <body>{children}</body>
    </html>
  );
}
