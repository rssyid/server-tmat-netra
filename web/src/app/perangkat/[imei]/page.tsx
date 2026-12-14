import React from "react";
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

  return <DeviceDetailClient imei={decodedImei} />;
}
