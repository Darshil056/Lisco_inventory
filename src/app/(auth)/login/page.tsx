"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { AlertCircle, Boxes, Eye, EyeOff, Lock, LogIn, Wrench } from "lucide-react";

const loginSchema = z.object({
  email: z.string().email("Valid work email is required"),
  password: z.string().min(4, "Password is required"),
});

type LoginValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
    setErrorMsg(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || "Invalid email or password";
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }
      toast.success(`Signed in as ${json.user.name}`);
      window.location.assign(json.redirectTo);
    } catch {
      const msg = "Network error while signing in. Please try again.";
      setErrorMsg(msg);
      toast.error(msg);
    }
  });

  function fillCredentials(demoEmail: string) {
    setErrorMsg(null);
    setValue("email", demoEmail, { shouldValidate: true });
    setValue("password", "Lisco@2026", { shouldValidate: true });
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-8">
      <div className="w-full max-w-md space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="space-y-2 text-center">
          <div className="flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/lisco-logo.png"
              alt="LISCO"
              className="h-11 w-auto object-contain"
            />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-zinc-950">
              Inventory &amp; Service Portal
            </h1>
            <p className="text-xs text-zinc-500">
              Manage stock, orders, field jobs, and GST billing
            </p>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-900"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-700" />
            <span>{errorMsg}</span>
          </div>
        )}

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
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                {...register("password")}
                placeholder="••••••••"
                className="min-h-11 w-full rounded-md border border-zinc-300 bg-white pl-3 pr-12 text-base text-zinc-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-r-md text-zinc-500 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white transition hover:bg-blue-800 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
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
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <Lock className="h-3.5 w-3.5 text-blue-700" />
              Super Admin
            </button>
            <button
              type="button"
              onClick={() => fillCredentials("sanju@lisco.in")}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 text-xs font-medium text-amber-900 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <Wrench className="h-3.5 w-3.5 text-amber-700" />
              Field Mechanic
            </button>
            <button
              type="button"
              onClick={() => fillCredentials("operator@lisco.in")}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-900 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <Boxes className="h-3.5 w-3.5 text-emerald-700" />
              WH-AMD Operator
            </button>
            <button
              type="button"
              onClick={() => fillCredentials("operator.srt@lisco.in")}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-2.5 text-xs font-medium text-sky-900 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <Boxes className="h-3.5 w-3.5 text-sky-700" />
              WH-SRT Operator
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
