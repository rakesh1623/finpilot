import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import AppProvider from "@/components/providers/app-provider";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "FinPilot AI",
    template: "%s | FinPilot AI",
  },
  description:
    "AI-powered personal financial intelligence platform for tracking expenses, managing budgets and discovering financial insights.",
  applicationName: "FinPilot AI",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable}`}
    >
      <body className="font-sans antialiased">
        <AppProvider>
          {children}
        </AppProvider>
      </body>
    </html>
  );
}