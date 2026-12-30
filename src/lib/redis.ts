import Redis from "ioredis";

const CIRCUIT_BREAKER_MS = 30_000;
const CONNECT_TIMEOUT_MS = 250;

const globalForRedis = globalThis as unknown as {
  redisClient: Redis | undefined;
  redisDownUntil: number | undefined;
  redisConnectInFlight: Promise<boolean> | undefined;
};

const REDIS_URL = process.env.REDIS_URL || "redis://127.0.0.1:6379";

function markRedisDown() {
  globalForRedis.redisDownUntil = Date.now() + CIRCUIT_BREAKER_MS;
  if (globalForRedis.redisClient) {
    try {
      globalForRedis.redisClient.disconnect(false);
    } catch {
      // ignore disconnect errors
    }
    globalForRedis.redisClient = undefined;
  }
}

export function resetRedisCircuitBreakerForTests() {
  globalForRedis.redisDownUntil = undefined;
}

export function getRedisClient(): Redis {
  if (!globalForRedis.redisClient) {
    const client = new Redis(REDIS_URL, {
      lazyConnect: true,
      connectTimeout: CONNECT_TIMEOUT_MS,
      commandTimeout: CONNECT_TIMEOUT_MS,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    client.on("ready", () => {
      globalForRedis.redisDownUntil = undefined;
    });
    client.on("error", () => {
      markRedisDown();
    });
    client.on("close", () => {
      if (globalForRedis.redisClient === client) {
        globalForRedis.redisClient = undefined;
      }
    });
    globalForRedis.redisClient = client;
  }
  return globalForRedis.redisClient;
}

export async function isRedisConnected(): Promise<boolean> {
  if (
    globalForRedis.redisDownUntil &&
    Date.now() < globalForRedis.redisDownUntil
  ) {
    return false;
  }

  if (globalForRedis.redisConnectInFlight) {
    return globalForRedis.redisConnectInFlight;
  }

  const client = getRedisClient();
  if (client.status === "ready") {
    return true;
  }

  const probe = (async () => {
    let timer: NodeJS.Timeout | undefined;
    try {
      const connectPromise = (async () => {
        if (client.status === "wait") {
          await client.connect();
        }
        if (client.status !== "ready") return false;
        const pong = await client.ping();
        return pong === "PONG";
      })();

      const timeoutPromise = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), CONNECT_TIMEOUT_MS);
      });

      const ok = await Promise.race([connectPromise, timeoutPromise]);
      if (!ok) {
        markRedisDown();
        return false;
      }
      globalForRedis.redisDownUntil = undefined;
      return true;
    } catch {
      markRedisDown();
      return false;
    } finally {
      if (timer) clearTimeout(timer);
      globalForRedis.redisConnectInFlight = undefined;
    }
  })();

  globalForRedis.redisConnectInFlight = probe;
  return probe;
}

export const MEDUSA_OUTBOX_QUEUE_KEY = "lisco:medusa:outbox";

export async function pushRedisOutboxJob(syncLogId: string): Promise<boolean> {
  try {
    const connected = await isRedisConnected();
    if (!connected) return false;
    await getRedisClient().lpush(MEDUSA_OUTBOX_QUEUE_KEY, syncLogId);
    return true;
  } catch {
    markRedisDown();
    return false;
  }
}

export async function popRedisOutboxJobs(limit = 20): Promise<string[]> {
  try {
    const connected = await isRedisConnected();
    if (!connected) return [];
    const client = getRedisClient();
    const ids: string[] = [];
    for (let i = 0; i < limit; i++) {
      const id = await client.rpop(MEDUSA_OUTBOX_QUEUE_KEY);
      if (!id) break;
      ids.push(id);
    }
    return ids;
  } catch {
    markRedisDown();
    return [];
  }
}

export async function redisCacheGet<T>(key: string): Promise<T | null> {
  try {
    const connected = await isRedisConnected();
    if (!connected) return null;
    const raw = await getRedisClient().get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    markRedisDown();
    return null;
  }
}

export async function redisCacheSet(
  key: string,
  value: unknown,
  ttlSeconds = 30
): Promise<void> {
  try {
    const connected = await isRedisConnected();
    if (!connected) return;
    await getRedisClient().set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch {
    markRedisDown();
  }
}

export async function redisCacheDel(key: string): Promise<void> {
  try {
    const connected = await isRedisConnected();
    if (!connected) return;
    await getRedisClient().del(key);
  } catch {
    markRedisDown();
  }
}
