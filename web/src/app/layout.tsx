import type { Metadata } from "next";
import "@fontsource-variable/archivo";
import "@fontsource-variable/public-sans";
import "@fontsource-variable/azeret-mono";
import "leaflet/dist/leaflet.css";
import "./globals.css";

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
    <html lang="id">
      <body className="min-h-screen antialiased">
        <a href="#main-content" className="skip-link">
          Langsung ke konten utama
        </a>
        {children}
      </body>
    </html>
  );
}
