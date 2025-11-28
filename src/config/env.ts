import dotenv from "dotenv";

// Load environment variables from .env file
dotenv.config();

export const env = {
  // Server
  port: parseInt(process.env.PORT || "3000", 10),
  nodeEnv: process.env.NODE_ENV || "development",
  isDev: process.env.NODE_ENV !== "production",

  // MongoDB
  mongodbUri:
    process.env.MONGODB_URI ||
    `mongodb://${process.env.MONGODB_USERNAME || "local"}:${process.env.MONGODB_PASSWORD || "admin123"}@${
      process.env.MONGODB_HOST || "localhost"
    }:${process.env.MONGODB_PORT || "27017"}/${process.env.MONGODB_DATABASE || "live-streaming"}?authSource=admin`,

  // Redis
  redis: {
    host: process.env.REDIS_HOST || "localhost",
    port: parseInt(process.env.REDIS_PORT || "6379", 10),
  },

  // JWT
  jwt: {
    secret: process.env.JWT_SECRET || "dev-secret-change-in-production",
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  },

  // LiveKit
  livekit: {
    apiKey: process.env.LIVEKIT_API_KEY || "",
    apiSecret: process.env.LIVEKIT_API_SECRET || "",
    host: process.env.LIVEKIT_HOST || "ws://localhost:7880",
    webhookSecret: process.env.LIVEKIT_WEBHOOK_SECRET || "",
  },
} as const;

// Validate required environment variables
export function validateEnv(): void {
  const required: string[] = [];

  if (env.nodeEnv === "production") {
    if (!process.env.JWT_SECRET) required.push("JWT_SECRET");
    if (!process.env.LIVEKIT_API_KEY) required.push("LIVEKIT_API_KEY");
    if (!process.env.LIVEKIT_API_SECRET) required.push("LIVEKIT_API_SECRET");
    if (!process.env.LIVEKIT_WEBHOOK_SECRET) required.push("LIVEKIT_WEBHOOK_SECRET");
  }

  if (required.length > 0) {
    throw new Error(`Missing required environment variables: ${required.join(", ")}`);
  }
}
