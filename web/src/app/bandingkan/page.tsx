import React, { Suspense } from "react";
import { CompareClient } from "@/components/CompareClient";

export const dynamic = "force-dynamic";

export default function ComparePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F7F4] p-8 text-center text-sm font-semibold text-[#132422]">
          Memuat halaman perbandingan perangkat...
        </div>
      }
    >
      <CompareClient />
    </Suspense>
  );
}
