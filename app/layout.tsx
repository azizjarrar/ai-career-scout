// Root Next.js layout for the applyjobs approval dashboard.
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ai-career-scout — Approval Dashboard",
  description: "Multi-agent Azure Cloud, AI & Security job discovery and human-in-the-loop outreach.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
