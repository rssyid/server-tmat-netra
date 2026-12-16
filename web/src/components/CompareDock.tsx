"use client";

import Link from "next/link";
import type { StationSummary } from "@/lib/types";

interface CompareDockProps {
  selectedImeis: string[];
  stationMap: Map<string, StationSummary>;
  onRemove: (imei: string) => void;
  onClear: () => void;
}

/**
 * Sticky bottom tray collecting 2-4 stations across Problem Band, Directory, and Map.
 */
export function CompareDock({
  selectedImeis,
  stationMap,
  onRemove,
  onClear,
}: CompareDockProps) {
  if (selectedImeis.length === 0) {
    return null;
  }

  return (
    <aside
      aria-label="Baki perbandingan perangkat"
      className="fixed inset-x-0 bottom-0 z-[1100] border-t border-[#6B7E7A] bg-[#FFFFFF] shadow-[var(--shadow-overlay)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2.5 px-3 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#132422] sm:text-sm">
            <span>
              {selectedImeis.length} dari 4 alat dipilih untuk perbandingan
            </span>
            {selectedImeis.length === 1 && (
              <span className="rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2 py-0.5 text-xs font-semibold text-[#92400E]">
                Pilih 1 alat lagi
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {selectedImeis.map((imei) => {
              const st = stationMap.get(imei);
              const label = st ? `${st.meta.pt} · ${st.meta.block}` : imei;
              return (
                <button
                  key={imei}
                  type="button"
                  onClick={() => onRemove(imei)}
                  aria-label={`Hapus ${label} dari perbandingan`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[#6B7E7A] bg-[#EDF1EE] px-2.5 py-1 text-xs font-semibold text-[#132422] transition-colors hover:border-[#B42318] hover:bg-[#FEF2F2] hover:text-[#912018]"
                >
                  <span>{label}</span>
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12" />
                    <path d="M18 6l-12 12" />
                  </svg>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onClear}
            className="btn-secondary"
          >
            Kosongkan
          </button>

          {selectedImeis.length >= 2 ? (
            <Link
              href={`/bandingkan?imei=${encodeURIComponent(selectedImeis.join(","))}`}
              className="btn-primary"
            >
              Bandingkan ({selectedImeis.length} alat)
            </Link>
          ) : (
            <button
              type="button"
              disabled
              className="btn-primary"
            >
              Bandingkan (minimal 2 alat)
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
