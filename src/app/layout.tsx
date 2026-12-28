import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Weekly report tracker",
  description: "Weekly status updates turned into one live team dashboard.",
  robots: { index: false, follow: false }, // an internal tool: keep it out of search results
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Ethiopic:wght@400;500;600;700&family=Poppins:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
