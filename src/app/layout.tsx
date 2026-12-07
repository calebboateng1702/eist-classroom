import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "./globals.css";
import { SessionTimeout } from "@/app/session-timeout";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Analytics } from "@vercel/analytics/next";
import { SingleTabGuard } from "@/app/single-tab-guard";

export const metadata: Metadata = {
  title: {
    default: "EIST CLASSROOM",
    template: "%s | EIST CLASSROOM",
  },
  description:
    "The digital classroom and learning platform for EIST, KNUST.",
};

export const instant = false;

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection();

  return (
    <html lang="en" className="h-full antialiased" data-scroll-behavior="smooth">
     <body className="min-h-full">
  {children}
  <SessionTimeout />
  <SpeedInsights />
  <Analytics />
  <SingleTabGuard />
</body>
    </html>
  );
}
