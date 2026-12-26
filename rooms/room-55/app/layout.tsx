import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Suite 55 — The Midnight Observatory",
  description:
    "New Year's Eve penthouse suite with panoramic midnight skyline, private snowy balcony, and live booking concierge.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          padding: 0,
          overflow: "hidden",
          backgroundColor: "#050816",
          color: "#f1efe9",
        }}
      >
        {children}
      </body>
    </html>
  );
}
