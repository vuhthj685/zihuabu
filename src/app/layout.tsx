import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { personalEdition } from "@/lib/edition";
import { LanguageProvider } from "@/lib/i18n/client";
import { getLocale } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n/messages";
import { ErrorReporter } from "@/components/error-reporter";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Headlines only. Geist carries the interface.
const display = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const brand = translate(locale, "Subcanvas");
  const origin = process.env.SUBCANVAS_ORIGIN ?? (personalEdition ? "http://localhost:3000" : "https://subcanvas.app");
  return {
    metadataBase: new URL(origin),
    title: { default: brand, template: `%s · ${brand}` },
    description:
      translate(locale, "Turn a GitHub repo into a diagram you can click into: a box for each main folder, its README inside. Any box or arrow can hold its own whiteboard or a page of notes. Open source."),
    openGraph: { siteName: brand, type: "website", locale: locale === "zh-CN" ? "zh_CN" : "en_US" },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6fa" },
    { media: "(prefers-color-scheme: dark)", color: "#171717" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${display.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-cobalt focus:px-3 focus:py-2 focus:text-sm focus:text-white"
        >
          {translate(locale, "Skip to the content")}
        </a>
        <LanguageProvider locale={locale}>
          <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
            <TooltipProvider>{children}</TooltipProvider>
          </ThemeProvider>
          <Toaster />
          <ErrorReporter />
        </LanguageProvider>
      </body>
    </html>
  );
}
