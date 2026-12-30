import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/errors";
import { handleInboundMedusaWebhook } from "@/services/medusa.service";

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const signature =
      request.headers.get("x-medusa-signature") ||
      request.headers.get("x-hub-signature-256");

    const result = await handleInboundMedusaWebhook(rawBody, signature);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
