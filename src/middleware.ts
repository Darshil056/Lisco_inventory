import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_ROLES,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/session";

const ADMIN_API_PREFIXES = [
  "/api/admin",
  "/api/inventory",
  "/api/boxes",
  "/api/transfers",
  "/api/orders",
  "/api/invoices",
  "/api/mechanics/requests",
  "/api/mechanics/reconcile",
  "/api/mechanics/billing-requests",
];

const OPERATOR_FORBIDDEN_API_PREFIXES = [
  "/api/admin/settings",
  "/api/admin/reports",
  "/api/invoices",
  "/api/mechanics/billing-requests",
];

const OPERATOR_FORBIDDEN_PAGES = [
  "/admin/settings",
  "/admin/invoices",
  "/admin/reports",
];

function applySecurityHeaders(
  res: NextResponse,
  noStore = false
): NextResponse {
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(self), microphone=()");
  if (noStore) {
    res.headers.set(
      "Cache-Control",
      "private, no-store, no-cache, must-revalidate"
    );
    res.headers.set("Pragma", "no-cache");
  }
  return res;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Public auth endpoints and Medusa webhook (HMAC verified in route)
  if (
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/webhooks/medusa" ||
    pathname === "/api/health"
  ) {
    return applySecurityHeaders(NextResponse.next());
  }

  // Static PWA assets & manifest
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/icons") ||
    pathname.startsWith("/workbox-") ||
    pathname === "/manifest.json" ||
    pathname === "/sw.js" ||
    pathname === "/favicon.ico" ||
    pathname === "/favicon.png" ||
    pathname === "/lisco-logo.png"
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  // Protected API routes
  if (pathname.startsWith("/api/")) {
    if (!session) {
      return applySecurityHeaders(
        NextResponse.json(
          { error: "Authentication required", code: "UNAUTHORIZED" },
          { status: 401 }
        )
      );
    }

    // Zero-Trust Mechanic Guard: MECHANIC is strictly blocked from all admin/warehouse/invoice APIs
    if (session.role === "MECHANIC") {
      // Mechanics may only access /api/mechanic/* (note singular /api/mechanic vs /api/mechanics), /api/files/*, and cached product images
      const isAllowedMechanicApi =
        pathname.startsWith("/api/mechanic/") ||
        pathname === "/api/mechanic" ||
        pathname.startsWith("/api/files/") ||
        /^\/api\/products\/[^/]+\/image$/.test(pathname);

      const isAdminApi = ADMIN_API_PREFIXES.some((prefix) =>
        pathname.startsWith(prefix)
      );

      if (isAdminApi || !isAllowedMechanicApi) {
        return applySecurityHeaders(
          NextResponse.json(
            {
              error: "Mechanics are prohibited from accessing warehouse or invoicing APIs",
              code: "FORBIDDEN",
            },
            { status: 403 }
          )
        );
      }
    }

    // Strict Operator Guard: block sensitive financial/config/report APIs at the edge
    if (session.role === "INVENTORY_OPERATOR") {
      if (
        OPERATOR_FORBIDDEN_API_PREFIXES.some((prefix) =>
          pathname.startsWith(prefix)
        )
      ) {
        return applySecurityHeaders(
          NextResponse.json(
            {
              error:
                "Warehouse Operators are not authorized to access invoices, reports, or settings APIs",
              code: "FORBIDDEN",
            },
            { status: 403 }
          )
        );
      }
    }

    return applySecurityHeaders(NextResponse.next());
  }

  // Login page redirect if already authenticated
  if (pathname === "/login") {
    if (session) {
      const target =
        session.role === "MECHANIC" ? "/mechanic/acknowledge" : "/warehouse";
      return applySecurityHeaders(
        NextResponse.redirect(new URL(target, request.url))
      );
    }
    return applySecurityHeaders(NextResponse.next());
  }

  // Root redirect
  if (pathname === "/") {
    if (!session) {
      return applySecurityHeaders(
        NextResponse.redirect(new URL("/login", request.url))
      );
    }
    const target =
      session.role === "MECHANIC" ? "/mechanic/acknowledge" : "/warehouse";
    return applySecurityHeaders(
      NextResponse.redirect(new URL(target, request.url))
    );
  }

  // Warehouse Operator PWA protection
  if (pathname.startsWith("/warehouse")) {
    if (!session) {
      return applySecurityHeaders(
        NextResponse.redirect(new URL("/login", request.url)),
        true
      );
    }
    if (!ADMIN_ROLES.includes(session.role)) {
      return applySecurityHeaders(
        new NextResponse(
          "403 Forbidden: Mechanics do not have access to the Warehouse Operator portal.",
          { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } }
        ),
        true
      );
    }
    return applySecurityHeaders(NextResponse.next(), true);
  }

  // Admin portal protection (redirected to minimal /warehouse PWA)
  if (pathname.startsWith("/admin")) {
    if (!session) {
      return applySecurityHeaders(
        NextResponse.redirect(new URL("/login", request.url)),
        true
      );
    }
    if (!ADMIN_ROLES.includes(session.role)) {
      // Return 403 Forbidden page/response for MECHANIC trying to access /admin/*
      return applySecurityHeaders(
        new NextResponse(
          "403 Forbidden: Mechanics do not have access to the Admin Warehouse portal.",
          { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } }
        ),
        true
      );
    }
    if (
      session.role === "INVENTORY_OPERATOR" &&
      OPERATOR_FORBIDDEN_PAGES.some(
        (page) => pathname === page || pathname.startsWith(`${page}/`)
      )
    ) {
      return applySecurityHeaders(
        new NextResponse(
          "403 Forbidden: Warehouse Operators do not have access to this page.",
          { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } }
        ),
        true
      );
    }
    return applySecurityHeaders(
      NextResponse.redirect(new URL("/warehouse", request.url)),
      true
    );
  }

  // Mechanic portal protection
  if (pathname.startsWith("/mechanic")) {
    if (!session) {
      return applySecurityHeaders(
        NextResponse.redirect(new URL("/login", request.url)),
        true
      );
    }
    if (session.role !== "MECHANIC") {
      return applySecurityHeaders(
        NextResponse.redirect(new URL("/warehouse", request.url)),
        true
      );
    }
    if (
      pathname === "/mechanic" ||
      pathname.startsWith("/mechanic/tickets") ||
      pathname.startsWith("/mechanic/requests") ||
      pathname.startsWith("/mechanic/custody")
    ) {
      return applySecurityHeaders(
        NextResponse.redirect(new URL("/mechanic/acknowledge", request.url)),
        true
      );
    }
    return applySecurityHeaders(NextResponse.next(), true);
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
