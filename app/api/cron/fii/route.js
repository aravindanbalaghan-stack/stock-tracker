import { getSessionUser } from "@/lib/auth";
import { refreshDaily } from "@/lib/fii";

// Daily capture of the FII / DII figures (scheduled in vercel.json, after
// NSE publishes). NSE only serves the latest day's cash figure, so without
// this a day you don't open the FII tab is lost for good. Light: three
// small NSE downloads, no rebuilding of views.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request) {
  const auth = request.headers.get("authorization");
  const ok = (process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`) || !!(await getSessionUser());
  if (!ok) return Response.json({ error: "Not allowed" }, { status: 401 });
  return Response.json(await refreshDaily());
}
