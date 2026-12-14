"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavbarProps {
  lastCheckedWib?: string;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  cooldownSec?: number;
}

export function Navbar({
  lastCheckedWib,
  onRefresh,
  isRefreshing = false,
  cooldownSec = 0,
}: NavbarProps) {
  const pathname = usePathname();
  const isOverview = pathname === "/";
  const isCompare = pathname.startsWith("/bandingkan");

  const isDisabled = Boolean(isRefreshing || cooldownSec > 0);
  const refreshLabel = isRefreshing
    ? "Menyegarkan data..."
    : cooldownSec > 0
      ? `Tunggu ${cooldownSec} detik`
      : "Segarkan data";

  return (
    <header className="w-full border-b-[3px] border-[#111111] bg-[#14332B] text-[#FFFFFF]">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-3 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-[#FFFFFF] no-underline hover:text-[#FACC15]"
          >
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center border-2 border-[#111111] bg-[#FACC15] text-[#111111] shadow-[2px_2px_0px_#111111]"
              aria-hidden="true"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="square"
                strokeLinejoin="miter"
              >
                <path d="M12 3v18" />
                <path d="M7 8h5" />
                <path d="M7 13h5" />
                <path d="M7 18h5" />
                <path d="M15 15c1.2-1 2.4-1 3.6 0s2.4 1 3.4 0" />
              </svg>
            </span>
            <span className="font-[family-name:var(--font-archivo)] text-lg font-extrabold tracking-tight sm:text-xl">
              Pantauan TMAT KPN
            </span>
          </Link>

          <nav aria-label="Navigasi utama" className="flex items-center gap-2">
            <Link
              href="/"
              aria-current={isOverview ? "page" : undefined}
              className={`inline-flex min-h-[44px] items-center border-2 px-3.5 py-2 text-sm font-bold no-underline transition-colors ${
                isOverview
                  ? "border-[#111111] bg-[#FFFFFF] text-[#111111] shadow-[2px_2px_0px_#111111]"
                  : "border-[#D8ECE3]/40 bg-transparent text-[#FFFFFF] hover:border-[#FACC15] hover:text-[#FACC15]"
              }`}
            >
              Ringkasan
            </Link>
            <Link
              href="/bandingkan"
              aria-current={isCompare ? "page" : undefined}
              className={`inline-flex min-h-[44px] items-center border-2 px-3.5 py-2 text-sm font-bold no-underline transition-colors ${
                isCompare
                  ? "border-[#111111] bg-[#FFFFFF] text-[#111111] shadow-[2px_2px_0px_#111111]"
                  : "border-[#D8ECE3]/40 bg-transparent text-[#FFFFFF] hover:border-[#FACC15] hover:text-[#FACC15]"
              }`}
            >
              Bandingkan
            </Link>
          </nav>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D8ECE3]/25 pt-2.5 lg:justify-end lg:border-t-0 lg:pt-0">
          <div className="flex flex-col text-xs leading-snug text-[#D8ECE3] lg:text-right">
            <span className="font-semibold text-[#D8ECE3]">Pembaruan terakhir</span>
            <span className="font-telemetry font-semibold text-[#FFFFFF]">
              {lastCheckedWib ? lastCheckedWib : "Memuat waktu WIB..."}
            </span>
          </div>

          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isDisabled}
              className="brutal-btn shrink-0 bg-[#FACC15] text-[#111111] hover:bg-[#FDE047]"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="square"
                strokeLinejoin="miter"
                className={isRefreshing ? "animate-spin" : ""}
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
              <span>{refreshLabel}</span>
            </button>
          ) : (
            <span className="inline-flex min-h-[44px] items-center border-2 border-[#D8ECE3]/40 bg-[#0F2721] px-3 py-2 text-xs font-semibold text-[#D8ECE3]">
              Sumber langsung Netra360
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
