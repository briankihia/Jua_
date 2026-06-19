import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kuzana Brain",
  description: "Ask your organisation anything — answers grounded in your documents.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
