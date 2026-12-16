"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavbarProps {
  lastCheckedWib?: string;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  cooldownSec?: number;
  compareCount?: number;
}

export function Navbar({
  lastCheckedWib,
  onRefresh,
  isRefreshing = false,
  cooldownSec = 0,
  compareCount = 0,
}: NavbarProps) {
  const pathname = usePathname();
  const isOverview = pathname === "/";
  const isCompare = pathname.startsWith("/bandingkan");

  const isDisabled = Boolean(isRefreshing || cooldownSec > 0);
  const refreshLabel = isRefreshing
    ? "Menyegarkan..."
    : cooldownSec > 0
      ? `Tunggu ${cooldownSec} dtk`
      : "Segarkan data";

  return (
    <header className="w-full border-b border-[#093632] bg-[#0D4A45] text-[#FFFFFF]">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2.5 px-3 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="focus-on-dark inline-flex min-h-[44px] items-center gap-2.5 rounded-[4px] px-1 text-[#FFFFFF] no-underline hover:text-[#CBE5E1]"
          >
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border border-[#CBE5E1]/40 bg-[#093632] text-[#CBE5E1]"
              aria-hidden="true"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 4v16" />
                <path d="M5 8h4" />
                <path d="M6 12h3" />
                <path d="M5 16h4" />
                <path d="M13 13c1.5-1.2 3-1.2 4.5 0s2.5 1.2 3.5 0" />
                <path d="M13 18c1.5-1.2 3-1.2 4.5 0s2.5 1.2 3.5 0" />
              </svg>
            </span>
            <span className="font-[family-name:var(--font-archivo)] text-base font-bold tracking-tight sm:text-lg">
              Pantauan TMAT KPN
            </span>
          </Link>

          <nav aria-label="Navigasi utama" className="flex items-center gap-1.5">
            <Link
              href="/"
              aria-current={isOverview ? "page" : undefined}
              className={`focus-on-dark inline-flex min-h-[44px] items-center rounded-[4px] border px-3.5 py-2 text-sm font-semibold no-underline transition-colors ${
                isOverview
                  ? "border-[#FFFFFF] bg-[#FFFFFF] text-[#0D4A45]"
                  : "border-[#CBE5E1]/35 bg-transparent text-[#FFFFFF] hover:border-[#CBE5E1] hover:bg-[#093632]"
              }`}
            >
              Ringkasan
            </Link>
            <Link
              href="/bandingkan"
              aria-current={isCompare ? "page" : undefined}
              className={`focus-on-dark inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border px-3.5 py-2 text-sm font-semibold no-underline transition-colors ${
                isCompare
                  ? "border-[#FFFFFF] bg-[#FFFFFF] text-[#0D4A45]"
                  : "border-[#CBE5E1]/35 bg-transparent text-[#FFFFFF] hover:border-[#CBE5E1] hover:bg-[#093632]"
              }`}
            >
              <span>Bandingkan</span>
              {compareCount > 0 && (
                <span
                  className={`font-telemetry inline-flex min-w-[20px] items-center justify-center rounded-[3px] px-1.5 py-0.5 text-xs font-bold ${
                    isCompare
                      ? "bg-[#0D4A45] text-[#FFFFFF]"
                      : "bg-[#CBE5E1] text-[#0D4A45]"
                  }`}
                >
                  {compareCount}
                </span>
              )}
            </Link>
          </nav>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#CBE5E1]/20 pt-2 lg:justify-end lg:border-t-0 lg:pt-0">
          <div className="flex flex-col text-xs leading-snug lg:text-right">
            <span className="font-medium text-[#CBE5E1]">Pembaruan terakhir</span>
            <span className="font-telemetry font-semibold text-[#FFFFFF]">
              {lastCheckedWib ? lastCheckedWib : "Memuat waktu WIB..."}
            </span>
          </div>

          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isDisabled}
              className="focus-on-dark inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[4px] border border-[#FFFFFF] bg-[#FFFFFF] px-3.5 py-2 text-sm font-semibold text-[#0D4A45] transition-colors hover:bg-[#E6F2F0]"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={isRefreshing ? "animate-spin" : ""}
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
              <span>{refreshLabel}</span>
            </button>
          ) : (
            <span className="inline-flex min-h-[44px] items-center rounded-[4px] border border-[#CBE5E1]/35 bg-[#093632] px-3 py-2 text-xs font-semibold text-[#CBE5E1]">
              Sumber langsung Netra360
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
