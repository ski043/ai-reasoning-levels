import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Suite 54 — The Midnight Observatory",
  description:
    "New Year's Eve Art Deco penthouse suite with panoramic city skyline views, stargazing balcony, and live booking concierge.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" style={{ margin: 0, padding: 0, height: "100%", overflow: "hidden" }}>
      <body
        style={{
          margin: 0,
          padding: 0,
          width: "100%",
          height: "100%",
          overflow: "hidden",
          background: "#050814",
        }}
      >
        {children}
      </body>
    </html>
  );
}
