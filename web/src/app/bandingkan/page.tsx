import React, { Suspense } from "react";
import { CompareClient } from "@/components/CompareClient";

export const dynamic = "force-dynamic";

export default function ComparePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F2EB] p-8 text-center font-bold text-[#111111]">
          Memuat halaman perbandingan perangkat...
        </div>
      }
    >
      <CompareClient />
    </Suspense>
  );
}
