import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The St. Nicholas Observatory — Suite 47",
  description:
    "A warm Christmas Eve attic sanctuary overlooking a snow-dusted alpine village under the northern lights.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
