"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StepIndicator } from "@/components/shared/step-indicator";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/list-skeleton";
import { readOutFlow, writeOutFlow } from "@/lib/out-flow";

interface MechanicOpt {
  id: string;
  name: string;
  empCode: string | null;
  phone: string | null;
}

export default function OutMechanicStepPage() {
  const router = useRouter();
  const [mechanics, setMechanics] = useState<MechanicOpt[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/warehouse/mechanic/assign?mechanicsOnly=1", {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : { mechanics: [] }))
      .then((json: { mechanics?: MechanicOpt[] }) => {
        if (!cancelled) setMechanics(json.mechanics ?? []);
      })
      .catch(() => {
        if (!cancelled) setMechanics([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function pickMechanic(mech: MechanicOpt) {
    const existing = readOutFlow("mechanic");
    const sameMechanic = existing.mechanicId === mech.id;
    writeOutFlow({
      mode: "mechanic",
      cart: sameMechanic ? existing.cart : [],
      invoice: null,
      mechanicId: mech.id,
      mechanicName: mech.name,
      mechanicEmpCode: mech.empCode ?? "",
      notes: existing.notes,
    });
    router.push("/warehouse/out/mechanic/boxes");
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Hand to Mechanic"
        subtitle="Choose the mechanic to hand the parts to."
        backHref="/warehouse/out"
      />

      <StepIndicator
        steps={["Choose mechanic", "Pick boxes", "Review & confirm"]}
        current={0}
      />

      <Card className="gap-3 py-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4 text-amber-600" />
            Select mechanic
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 px-4">
          {loading ? (
            <ListSkeleton rows={3} variant="row" />
          ) : mechanics.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No mechanics found"
              description="No active mechanic is linked to your warehouse."
            />
          ) : (
            mechanics.map((mech) => (
              <button
                key={mech.id}
                type="button"
                onClick={() => pickMechanic(mech)}
                className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3 text-left transition hover:border-amber-300 hover:bg-amber-50/40"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-sm font-bold text-amber-800">
                  {mech.name.trim().charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-zinc-950">
                    {mech.name}
                  </span>
                  <span className="block truncate font-mono text-xs text-zinc-500">
                    {mech.empCode || "MECH"}
                    {mech.phone ? ` • ${mech.phone}` : ""}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
              </button>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
