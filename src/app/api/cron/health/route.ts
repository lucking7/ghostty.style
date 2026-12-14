import { createServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }

  try {
    const { error, status } = await createServerClient()
      .from("configs")
      .select("id")
      .limit(1)
      .abortSignal(AbortSignal.timeout(8000));

    if (!error) return new Response(null, { status: 204 });

    console.error("Supabase health check failed", {
      status,
      code: error.code || "UPSTREAM_ERROR",
      hint: error.hint,
    });
  } catch (error) {
    console.error("Supabase health check failed", {
      code: error instanceof Error ? error.name : "UNKNOWN",
      hint: "Check Supabase settings and connectivity",
    });
  }

  return new Response(null, { status: 503 });
}
