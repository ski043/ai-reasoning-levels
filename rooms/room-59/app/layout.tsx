import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'The Koi Suite · Room 59',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
