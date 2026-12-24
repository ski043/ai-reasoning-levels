import "./style.css";
export const metadata = { title: "The Midnight Express • Suite 34" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
