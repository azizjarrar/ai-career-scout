// Live JSON endpoint returning the current SQLite + config dashboard snapshot.
import { connection, NextResponse } from "next/server";
import { getDashboardSnapshot } from "@/lib/db/repositories/dashboard-repo";

export async function GET() {
  await connection();
  const snapshot = await getDashboardSnapshot();
  return NextResponse.json(snapshot);
}
