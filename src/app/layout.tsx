import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Public_Sans } from "next/font/google";
import "./globals.css";
import { SessionTimeout } from "@/app/session-timeout";
import { SingleTabGuard } from "@/app/single-tab-guard";
import { SpeedInsights } from "@vercel/speed-insights/next";

export const metadata: Metadata = {
  title: {
    default: "EIST CLASSROOM",
    template: "%s | EIST CLASSROOM",
  },
  description:
    "The digital classroom and learning platform for EIST, KNUST.",
};

const publicSans = Public_Sans({
  subsets: ["latin"],
  variable: "--font-public-sans",
  display: "swap",
});

export const instant = false;

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection();

  return (
    <html lang="en" className={`${publicSans.variable} h-full antialiased`} data-scroll-behavior="smooth">
     <body className="min-h-full">
  {children}
  <SessionTimeout />
  <SingleTabGuard />
  <SpeedInsights />
</body>
    </html>
  );
}
