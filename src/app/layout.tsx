import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, JetBrains_Mono, Manrope, Space_Grotesk } from "next/font/google";
import "./globals.css";
import "./syntra.css";

const display = Space_Grotesk({ variable: "--font-syntra-display", subsets: ["latin"] });
const sans = Inter({ variable: "--font-syntra-sans", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-syntra-mono", subsets: ["latin"], weight: ["400", "500"] });
// Post fonts stay as they were, so saved graphics keep their look.
const postSerif = Fraunces({ variable: "--font-post-serif", subsets: ["latin"] });
const postSans = Manrope({ variable: "--font-post-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Syntra — Discover. Create. Share.", template: "%s — Syntra" },
  description:
    "Track live news and official updates in the industries you follow, and turn the ones that matter into posts, infographics and shareable updates.",
  applicationName: "Syntra",
  appleWebApp: { capable: true, title: "Syntra", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable} ${postSerif.variable} ${postSans.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
