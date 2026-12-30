import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { handleApiError, UnauthorizedError } from "@/lib/errors";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = loginSchema.parse(body);

    const user = await prisma.user.findUnique({
      where: { email: parsed.email.trim().toLowerCase() },
      include: {
        defaultWarehouse: { select: { id: true, code: true, name: true } },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const valid = await verifyPassword(parsed.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const token = await signSessionToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      empCode: user.empCode,
      defaultWarehouseId: user.defaultWarehouseId,
      defaultWarehouseCode: user.defaultWarehouse?.code ?? null,
      defaultWarehouseName: user.defaultWarehouse?.name ?? null,
    });

    await setSessionCookie(token, request);

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        empCode: user.empCode,
        defaultWarehouseId: user.defaultWarehouseId,
        defaultWarehouseCode: user.defaultWarehouse?.code ?? null,
        defaultWarehouseName: user.defaultWarehouse?.name ?? null,
      },
      redirectTo:
        user.role === "MECHANIC" ? "/mechanic/tickets" : "/admin/dashboard",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
