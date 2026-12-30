import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { MechanicShell } from "@/components/mechanic/mechanic-shell";

export default async function MechanicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role !== "MECHANIC") {
    redirect("/admin/dashboard");
  }

  return <MechanicShell user={user}>{children}</MechanicShell>;
}
