"use client";

import { useCallback, useEffect, useState } from "react";
import { Package, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface HeldProduct {
  productId: string;
  sku: string;
  title: string;
  imageDataUrl: string | null;
  description: string | null;
  totalQty: number;
}

export default function MechanicProductsPage() {
  const [products, setProducts] = useState<HeldProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/mechanic/drafts", { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to load products");
      }
      const data = await res.json();
      setProducts(data.myProducts || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load products");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const totalUnits = products.reduce((sum, p) => sum + p.totalQty, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-zinc-950">My Products</h1>
          <p className="text-xs text-zinc-500">
            Reserved stock currently held under your account.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadProducts()}
          disabled={loading}
          className="h-9 shrink-0 gap-1.5"
        >
          <RefreshCw className={loading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
          Refresh
        </Button>
      </div>

      <Card className="border-blue-200 bg-blue-50/60">
        <CardContent className="flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-blue-900">Total Units Held</p>
            <p className="text-[11px] text-blue-700">
              {products.length} product{products.length === 1 ? "" : "s"}
            </p>
          </div>
          <p className="text-2xl font-bold tabular-nums text-blue-800">
            {totalUnits}
          </p>
        </CardContent>
      </Card>

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-zinc-500">
            Loading your products...
          </CardContent>
        </Card>
      ) : products.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-zinc-100 text-zinc-500">
              <Package className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-zinc-900">No products yet</p>
            <p className="text-xs text-zinc-500">
              Parts you confirm on the Acknowledge tab will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {products.map((item) => (
            <Card key={item.productId} className="border-zinc-200">
              <CardContent className="flex items-start gap-3 p-3.5">
                {item.imageDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.imageDataUrl}
                    alt={item.title}
                    className="h-14 w-14 shrink-0 rounded-md border border-zinc-200 bg-white object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-zinc-400">
                    <Package className="h-6 w-6" />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="truncate text-sm font-semibold text-zinc-950">
                    {item.title}
                  </p>
                  <p className="truncate font-mono text-[11px] text-zinc-500">
                    {item.sku}
                  </p>
                  {item.description && (
                    <p className="line-clamp-2 text-xs text-zinc-600">
                      {item.description}
                    </p>
                  )}
                </div>
                <div className="shrink-0 rounded-lg bg-blue-50 px-2.5 py-1.5 text-center ring-1 ring-blue-200">
                  <p className="text-base font-bold leading-none tabular-nums text-blue-800">
                    {item.totalQty}
                  </p>
                  <p className="mt-0.5 text-[10px] font-medium text-blue-700">
                    Qty
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
