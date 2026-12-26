import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "Tsukimi · Suite 64",
  description: "Spend New Year’s Eve above a lantern-lit lake, with a private balcony facing Mount Fuji.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
