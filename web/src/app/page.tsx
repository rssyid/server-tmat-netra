import { Suspense } from "react";
import { OverviewClient } from "@/components/OverviewClient";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F7F4] p-6 text-center text-sm font-semibold text-[#132422]">
          Memuat pantauan operasional TMAT...
        </div>
      }
    >
      <OverviewClient />
    </Suspense>
  );
}
