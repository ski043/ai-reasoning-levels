import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Suite 42: The Abyssal Observatory",
  description:
    "An underwater bathysphere hotel suite at 3,800 meters depth with a panoramic trench viewport and live booking system.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body style={{ margin: 0, padding: 0, overflow: "hidden", background: "#020b16" }}>
        {children}
      </body>
    </html>
  );
}
