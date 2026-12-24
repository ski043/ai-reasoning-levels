import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "Aurora Suite · Room 36",
  description: "A Christmas stay beneath the northern lights.",
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
