import type { Metadata } from "next";
import { Fraunces, Manrope } from "next/font/google";
import "./globals.css";

const display = Fraunces({
  variable: "--font-usvisa-display",
  subsets: ["latin"],
});

const sans = Manrope({
  variable: "--font-usvisa-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "USVisa — U.S. visa & green card updates",
  description:
    "A living one-pager of official notices and news on U.S. visas, green cards, and immigration policy.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} h-full antialiased`}
    >
      <body className="min-h-full">{children}</body>
    </html>
  );
}
