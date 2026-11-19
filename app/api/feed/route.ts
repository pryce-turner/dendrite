import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { getFeedPage } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get("limit") ?? 8);
    const resume = url.searchParams.get("resume") === "1";
    const res = NextResponse.json(await getFeedPage(Number.isFinite(limit) ? limit : 8, { resume }));
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (error) {
    return apiError(error);
  }
}
