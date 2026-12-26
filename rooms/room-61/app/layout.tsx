import type { Metadata } from "next"
import "./style.css"

export const metadata: Metadata = {
  title: "The Starlight Suite · Room 61",
  description: "Spend New Year's Eve above the clouds in a private Art Deco suite.",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
