import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { getFeedPage } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get("limit") ?? 8);
    const res = NextResponse.json(await getFeedPage(Number.isFinite(limit) ? limit : 8));
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (error) {
    return apiError(error);
  }
}
