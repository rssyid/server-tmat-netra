import type { Metadata } from "next";
import { Archivo, Azeret_Mono, Public_Sans } from "next/font/google";
import "leaflet/dist/leaflet.css";
import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  weight: ["700", "800"],
  variable: "--font-archivo",
  display: "swap",
});

const publicSans = Public_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-public-sans",
  display: "swap",
});

const azeretMono = Azeret_Mono({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-azeret-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Pantauan TMAT Netra360 | Pemantauan Tinggi Muka Air Tanah",
  description:
    "Dasbor operasional pemantauan tinggi muka air tanah (TMAT) untuk teknisi dan operator lapangan KPN Plantations di Kalimantan Barat dan Riau.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${archivo.variable} ${publicSans.variable} ${azeretMono.variable}`}
    >
      <body className="min-h-screen antialiased">
        <a href="#main-content" className="skip-link">
          Langsung ke konten utama
        </a>
        {children}
      </body>
    </html>
  );
}
