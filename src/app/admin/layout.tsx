import { redirect } from "next/navigation";
import { ADMIN_ROLES, getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AdminShell } from "@/components/admin/admin-shell";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (!ADMIN_ROLES.includes(user.role)) {
    redirect("/mechanic/tickets");
  }

  let hydratedUser = user;
  if (user.defaultWarehouseId && !user.defaultWarehouseCode) {
    const wh = await prisma.warehouse.findUnique({
      where: { id: user.defaultWarehouseId },
      select: { code: true, name: true },
    });
    if (wh) {
      hydratedUser = {
        ...user,
        defaultWarehouseCode: wh.code,
        defaultWarehouseName: wh.name,
      };
    }
  }

  return <AdminShell user={hydratedUser}>{children}</AdminShell>;
}
