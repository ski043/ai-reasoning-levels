import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Manta Suite · Room 17",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
