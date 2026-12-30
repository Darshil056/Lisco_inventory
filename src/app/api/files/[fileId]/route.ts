import path from "node:path";
import fs from "node:fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  MANAGER_OR_ADMIN_ROLES,
  requireAuth,
  requireWarehouseScope,
} from "@/lib/auth";
import { ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import { persistPrivateInvoicePdf } from "@/services/invoice.service";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  try {
    const user = await requireAuth();
    const { fileId } = await context.params;
    const storageRoot = path.resolve(process.cwd(), "storage");

    let file = await prisma.privateFile.findUnique({
      where: { id: fileId },
      include: {
        invoice: {
          include: {
            ticket: { select: { mechanicId: true } },
          },
        },
      },
    });

    if (!file) {
      // Fallback: allow streaming/regenerating by SalesInvoice id if pdfStorageKey was null or missing
      const invoice = await prisma.salesInvoice.findUnique({
        where: { id: fileId },
        include: {
          ticket: { select: { mechanicId: true } },
        },
      });
      if (!invoice) {
        throw new NotFoundError("Private file not found");
      }
      if (user.role === "INVENTORY_OPERATOR") {
        throw new ForbiddenError(
          "Warehouse Operators are not authorized to download GST invoice PDFs"
        );
      }
      if (!MANAGER_OR_ADMIN_ROLES.includes(user.role)) {
        const isOwnTicketInvoice = invoice.ticket?.mechanicId === user.userId;
        if (!isOwnTicketInvoice) {
          throw new ForbiddenError(
            "You are not authorized to access this private file"
          );
        }
      } else {
        requireWarehouseScope(user, invoice.warehouseId);
      }
      const regenerated = await persistPrivateInvoicePdf(
        invoice.id,
        user.userId
      );
      file = {
        ...regenerated.privateFile,
        invoice: {
          ...invoice,
          ticket: invoice.ticket,
        },
      };
    } else if (user.role === "INVENTORY_OPERATOR") {
      throw new ForbiddenError(
        "Warehouse Operators are not authorized to download GST invoice PDFs"
      );
    } else if (!MANAGER_OR_ADMIN_ROLES.includes(user.role)) {
      // Strict RBAC verification: mechanics cannot read arbitrary invoices or warehouse files
      const isOwnTicketInvoice =
        file.invoice?.ticket?.mechanicId === user.userId;
      if (!isOwnTicketInvoice) {
        throw new ForbiddenError(
          "You are not authorized to access this private file"
        );
      }
    } else if (file.invoice?.warehouseId) {
      requireWarehouseScope(user, file.invoice.warehouseId);
    }

    const absolutePath = path.resolve(storageRoot, file.storageKey);
    if (!absolutePath.startsWith(storageRoot + path.sep)) {
      throw new ForbiddenError("Invalid storage path");
    }

    let buffer: Buffer;
    try {
      buffer = await fs.readFile(absolutePath);
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err
          ? (err as { code?: string }).code
          : undefined;
      if (code === "ENOENT" && file.invoiceId) {
        const regenerated = await persistPrivateInvoicePdf(
          file.invoiceId,
          user.userId
        );
        const regenPath = path.resolve(
          storageRoot,
          regenerated.storageKey
        );
        if (!regenPath.startsWith(storageRoot + path.sep)) {
          throw new ForbiddenError("Invalid storage path");
        }
        buffer = await fs.readFile(regenPath);
      } else {
        throw err;
      }
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": `inline; filename="${file.fileName}"`,
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
