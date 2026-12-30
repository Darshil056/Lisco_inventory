import bcrypt from "bcrypt";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import {
  ADMIN_ROLES,
  AppRole,
  MANAGER_OR_ADMIN_ROLES,
  SESSION_COOKIE_NAME,
  SUPER_ADMIN_ONLY,
  SessionPayload,
  signSessionToken,
  verifySessionToken,
} from "@/lib/session";

export {
  ADMIN_ROLES,
  MANAGER_OR_ADMIN_ROLES,
  SESSION_COOKIE_NAME,
  SUPER_ADMIN_ONLY,
  signSessionToken,
  verifySessionToken,
};
export type { AppRole, SessionPayload };

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function getSessionUser(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export async function requireAuth(): Promise<SessionPayload> {
  const user = await getSessionUser();
  if (!user) {
    throw new UnauthorizedError("Please sign in to continue");
  }
  return user;
}

export async function requireRole(
  allowedRoles: readonly AppRole[]
): Promise<SessionPayload> {
  const user = await requireAuth();
  if (!allowedRoles.includes(user.role)) {
    throw new ForbiddenError(
      `Role ${user.role} is not authorized to perform this operation`
    );
  }
  return user;
}

/**
 * Returns the warehouseId a user is strictly confined to, or `null` for
 * multi-warehouse access (SUPER_ADMIN or unassigned WAREHOUSE_MANAGER).
 * Throws ForbiddenError if an INVENTORY_OPERATOR has no assigned warehouse.
 */
export function getScopedWarehouseId(user: SessionPayload): string | null {
  if (user.role === "SUPER_ADMIN") {
    return null;
  }
  if (user.role === "WAREHOUSE_MANAGER") {
    return user.defaultWarehouseId || null;
  }
  if (user.role === "INVENTORY_OPERATOR") {
    if (!user.defaultWarehouseId) {
      throw new ForbiddenError("Operator is not assigned to a warehouse");
    }
    return user.defaultWarehouseId;
  }
  throw new ForbiddenError(
    `Role ${user.role} does not have warehouse access`
  );
}

/**
 * Enforces warehouse isolation. If `targetWarehouseId` is provided and the
 * caller is restricted to a different warehouse, throws 403 ForbiddenError.
 */
export function requireWarehouseScope(
  user: SessionPayload,
  targetWarehouseId?: string | null
): string | null {
  const scoped = getScopedWarehouseId(user);
  if (scoped && targetWarehouseId && targetWarehouseId !== scoped) {
    throw new ForbiddenError(
      "Access denied: record belongs to a different warehouse"
    );
  }
  return scoped;
}

export function isHttpsRequest(request?: NextRequest | Request): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;
  if (!request) return false;
  const fwdProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (fwdProto === "https") return true;
  if (fwdProto === "http") return false;
  if ("nextUrl" in request && request.nextUrl?.protocol === "https:") {
    return true;
  }
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export async function setSessionCookie(
  token: string,
  request?: NextRequest | Request
) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isHttpsRequest(request),
    maxAge: 60 * 60 * 24,
  });
}

export async function clearSessionCookie(request?: NextRequest | Request) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isHttpsRequest(request),
    maxAge: 0,
    expires: new Date(0),
  });
}
