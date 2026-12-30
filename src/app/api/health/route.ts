import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isRedisConnected } from "@/lib/redis";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const redisOk = await isRedisConnected();
    return NextResponse.json({
      status: "ok",
      db: "connected",
      redis: redisOk ? "connected" : "fallback-db-outbox",
      ts: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        error: err instanceof Error ? err.message : "DB connection failed",
      },
      { status: 500 }
    );
  }
}
