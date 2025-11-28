import IORedis from "ioredis";
import { env } from "./env";

// Create Redis connection for BullMQ
export function createRedisConnection(): IORedis {
  const connection = new IORedis({
    host: env.redis.host,
    port: env.redis.port,
    maxRetriesPerRequest: null, // Required for BullMQ
    enableReadyCheck: false,
  });

  connection.on("connect", () => {
    console.log("✅ Redis connected");
  });

  connection.on("error", (err) => {
    console.error("❌ Redis connection error:", err);
  });

  connection.on("close", () => {
    console.warn("⚠️  Redis connection closed");
  });

  return connection;
}

// Shared connection instance
let redisConnection: IORedis | null = null;

export function getRedisConnection(): IORedis {
  if (!redisConnection) {
    redisConnection = createRedisConnection();
  }
  return redisConnection;
}

export async function closeRedisConnection(): Promise<void> {
  if (redisConnection) {
    await redisConnection.quit();
    redisConnection = null;
    console.log("🔌 Redis disconnected gracefully");
  }
}
