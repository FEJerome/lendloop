import type { Metadata } from "next";
import { SupabaseProvider } from "@/components/supabase-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "LendLoop — Neighborhood tool library",
  description: "Borrow what you need. Lend what you don’t.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <SupabaseProvider>{children}</SupabaseProvider>
      </body>
    </html>
  );
}
