import { SignJWT, jwtVerify } from "jose";

export type AppRole =
  | "SUPER_ADMIN"
  | "WAREHOUSE_MANAGER"
  | "INVENTORY_OPERATOR"
  | "MECHANIC";

export interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  role: AppRole;
  empCode?: string | null;
  defaultWarehouseId?: string | null;
  defaultWarehouseCode?: string | null;
  defaultWarehouseName?: string | null;
}

export const SESSION_COOKIE_NAME = "lisco_session";

function getJwtSecret(): Uint8Array {
  const secret =
    process.env.JWT_SECRET ||
    "lisco-crm-super-secret-jwt-key-32-chars-minimum";
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getJwtSecret());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });
    if (!payload.userId || !payload.role || !payload.email) {
      return null;
    }
    return {
      userId: String(payload.userId),
      email: String(payload.email),
      name: String(payload.name ?? ""),
      role: payload.role as AppRole,
      empCode: payload.empCode ? String(payload.empCode) : null,
      defaultWarehouseId: payload.defaultWarehouseId
        ? String(payload.defaultWarehouseId)
        : null,
      defaultWarehouseCode: payload.defaultWarehouseCode
        ? String(payload.defaultWarehouseCode)
        : null,
      defaultWarehouseName: payload.defaultWarehouseName
        ? String(payload.defaultWarehouseName)
        : null,
    };
  } catch {
    return null;
  }
}

export const ADMIN_ROLES: AppRole[] = [
  "SUPER_ADMIN",
  "WAREHOUSE_MANAGER",
  "INVENTORY_OPERATOR",
];

export const MANAGER_OR_ADMIN_ROLES: AppRole[] = [
  "SUPER_ADMIN",
  "WAREHOUSE_MANAGER",
];

export const SUPER_ADMIN_ONLY: AppRole[] = ["SUPER_ADMIN"];
