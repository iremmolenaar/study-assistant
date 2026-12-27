import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PDF Metin — Yükle ve çıkar",
  description: "PDF yükleyin ve içindeki metni çıkarın.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="tr"><body>{children}</body></html>;
}
