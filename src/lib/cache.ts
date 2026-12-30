import { revalidateTag } from "next/cache";
import { redisCacheDel } from "@/lib/redis";

export const CACHE_TAGS = {
  INVENTORY: "inventory-summary",
  WAREHOUSES: "warehouses",
  ORDERS: "sales-orders",
  MECHANICS: "mechanic-custody",
  SYNC: "medusa-sync",
} as const;

export async function invalidateInventoryCaches(barcode?: string) {
  try {
    revalidateTag(CACHE_TAGS.INVENTORY);
    revalidateTag(CACHE_TAGS.SYNC);
  } catch {
    // Outside Next.js request context (e.g. unit test scripts)
  }
  if (barcode) {
    await redisCacheDel(`box:${barcode}`);
  }
}
