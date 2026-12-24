import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "The Drift · Suite 15",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
