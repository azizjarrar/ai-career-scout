// Main dashboard page: loads initial SQLite snapshot server-side for instant render.
import { connection } from "next/server";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { getDashboardSnapshot } from "@/lib/db/repositories/dashboard-repo";

export default async function DashboardHomePage() {
  await connection();
  const initialData = await getDashboardSnapshot();
  return <DashboardClient initialData={initialData} />;
}
