import React, { Suspense } from "react";
import { DeviceDetailClient } from "@/components/DeviceDetailClient";

export const dynamic = "force-dynamic";

interface DeviceDetailPageProps {
  params: Promise<{ imei: string }>;
}

export default async function DeviceDetailPage({
  params,
}: DeviceDetailPageProps) {
  const { imei } = await params;
  const decodedImei = decodeURIComponent(imei);

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F7F4] p-6 text-center text-sm font-semibold text-[#132422]">
          Memuat detail perangkat...
        </div>
      }
    >
      <DeviceDetailClient imei={decodedImei} />
    </Suspense>
  );
}
