"use client";

import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Boxes, Lock, LogIn, Wrench } from "lucide-react";

const loginSchema = z.object({
  email: z.string().email("Valid work email is required"),
  password: z.string().min(4, "Password is required"),
});

type LoginValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    setValue,
    formState: { isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Sign in failed");
        return;
      }
      toast.success(`Signed in as ${json.user.name}`);
      router.push(json.redirectTo);
      router.refresh();
    } catch {
      toast.error("Network error while signing in");
    }
  });

  function fillCredentials(demoEmail: string) {
    setValue("email", demoEmail, { shouldValidate: true });
    setValue("password", "Lisco@2026", { shouldValidate: true });
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-8">
      <div className="w-full max-w-md space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-blue-700 text-white">
            <Boxes className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
              Lisco Inventory &amp; Service Portal
            </h1>
            <p className="text-xs text-zinc-500">
              Manage stock, orders, field jobs, and GST billing
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="email"
              className="block text-sm font-medium text-zinc-800"
            >
              Work Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              {...register("email")}
              placeholder="operator@lisco.in"
              className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base text-zinc-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="password"
              className="block text-sm font-medium text-zinc-800"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              {...register("password")}
              placeholder="••••••••"
              className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base text-zinc-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white transition hover:bg-blue-800 disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            {isSubmitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="border-t border-zinc-200 pt-4 space-y-2.5">
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Quick Demo Accounts
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => fillCredentials("admin@lisco.in")}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
            >
              <Lock className="h-3.5 w-3.5 text-blue-700" />
              Super Admin
            </button>
            <button
              type="button"
              onClick={() => fillCredentials("operator@lisco.in")}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
            >
              <Boxes className="h-3.5 w-3.5 text-emerald-700" />
              Warehouse Operator
            </button>
            <button
              type="button"
              onClick={() => fillCredentials("sanju@lisco.in")}
              className="col-span-2 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              <Wrench className="h-3.5 w-3.5 text-amber-700" />
              Field Mechanic (Sanju • MECH-01)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
