import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { MANAGER_OR_ADMIN_ROLES, requireRole } from "@/lib/auth";
import { ConflictError, handleApiError, NotFoundError } from "@/lib/errors";

export async function GET() {
  try {
    await requireRole(MANAGER_OR_ADMIN_ROLES);
    const templates = await prisma.invoiceTemplate.findMany({
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({ templates });
  } catch (err) {
    return handleApiError(err);
  }
}

const templateActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("CREATE"),
    name: z.string().trim().min(2).max(80),
    paymentTerms: z.string().trim().min(2).max(160),
    advancePercent: z.coerce.number().min(0).max(100),
    notes: z.string().max(1000).optional(),
    isDefault: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("UPDATE"),
    id: z.string().min(1),
    name: z.string().trim().min(2).max(80),
    paymentTerms: z.string().trim().min(2).max(160),
    advancePercent: z.coerce.number().min(0).max(100),
    notes: z.string().max(1000).optional(),
    isDefault: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("DELETE"),
    id: z.string().min(1),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    await requireRole(MANAGER_OR_ADMIN_ROLES);
    const body = await request.json();
    const parsed = templateActionSchema.parse(body);

    if (parsed.action === "DELETE") {
      const existing = await prisma.invoiceTemplate.findUnique({
        where: { id: parsed.id },
      });
      if (!existing) throw new NotFoundError("Invoice template not found");
      await prisma.invoiceTemplate.delete({ where: { id: parsed.id } });
      return NextResponse.json({ ok: true });
    }

    if (parsed.action === "CREATE") {
      const dup = await prisma.invoiceTemplate.findUnique({
        where: { name: parsed.name },
      });
      if (dup) {
        throw new ConflictError(`Template "${parsed.name}" already exists`);
      }

      const template = await prisma.$transaction(async (tx) => {
        if (parsed.isDefault) {
          await tx.invoiceTemplate.updateMany({
            data: { isDefault: false },
          });
        }
        return tx.invoiceTemplate.create({
          data: {
            name: parsed.name,
            paymentTerms: parsed.paymentTerms,
            advancePercent: parsed.advancePercent,
            notes: parsed.notes?.trim() || null,
            isDefault: Boolean(parsed.isDefault),
          },
        });
      });
      return NextResponse.json({ template }, { status: 201 });
    }

    const existing = await prisma.invoiceTemplate.findUnique({
      where: { id: parsed.id },
    });
    if (!existing) throw new NotFoundError("Invoice template not found");

    const template = await prisma.$transaction(async (tx) => {
      if (parsed.isDefault) {
        await tx.invoiceTemplate.updateMany({
          where: { id: { not: parsed.id } },
          data: { isDefault: false },
        });
      }
      return tx.invoiceTemplate.update({
        where: { id: parsed.id },
        data: {
          name: parsed.name,
          paymentTerms: parsed.paymentTerms,
          advancePercent: parsed.advancePercent,
          notes: parsed.notes?.trim() || null,
          isDefault: Boolean(parsed.isDefault),
        },
      });
    });

    return NextResponse.json({ template });
  } catch (err) {
    return handleApiError(err);
  }
}
