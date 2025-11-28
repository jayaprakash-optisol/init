/**
 * Test script to generate properly signed LiveKit webhook requests
 *
 * Usage: npx ts-node-dev --transpile-only scripts/test-webhook.ts
 */

import dotenv from "dotenv";
import crypto from "node:crypto";
import * as jose from "jose";

dotenv.config();

const API_KEY = process.env.LIVEKIT_API_KEY || "";
const API_SECRET = process.env.LIVEKIT_API_SECRET || "";
const WEBHOOK_URL = process.env.WEBHOOK_URL || "http://localhost:3000/api/livekit/webhook";

if (!API_KEY || !API_SECRET) {
  console.error("❌ LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set in .env");
  process.exit(1);
}

/**
 * Generate SHA256 hash of the payload (same as LiveKit does)
 */
async function generateSHA256Hash(payload: string): Promise<string> {
  const hash = crypto.createHash("sha256").update(payload).digest();
  // Convert to base64 (same format as LiveKit's digest function)
  return Buffer.from(hash).toString("base64");
}

/**
 * Generate LiveKit webhook authorization header (JWT token)
 * LiveKit webhooks use JWT tokens with a sha256 claim that matches the body hash
 */
async function generateWebhookAuthHeader(payload: string): Promise<string> {
  // Generate SHA256 hash of the payload
  const sha256 = await generateSHA256Hash(payload);

  // Create JWT with claims including sha256
  const secret = new TextEncoder().encode(API_SECRET);

  const jwt = await new jose.SignJWT({
    sha256: sha256,
    iss: API_KEY,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("1h")
    .setIssuer(API_KEY)
    .sign(secret);

  return jwt;
}

/**
 * Generate a properly signed webhook request
 */
async function sendWebhook(event: any) {
  // Create the webhook event payload
  const payload = JSON.stringify(event);

  // Generate the authorization header (JWT token with sha256 claim)
  const authHeader = await generateWebhookAuthHeader(payload);

  console.log(`\n📤 Sending webhook: ${event.event}`);
  console.log(`   URL: ${WEBHOOK_URL}`);
  console.log(`   Payload:`, JSON.stringify(event, null, 2));
  console.log(`   Auth Header: ${authHeader.substring(0, 50)}...`);

  try {
    // Use Node.js built-in fetch (Node 18+)
    const response = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: payload,
    });

    const result = await response.json();

    if (response.ok) {
      console.log(`✅ Success:`, result);
    } else {
      console.error(`❌ Error (${response.status}):`, result);
    }

    return { success: response.ok, status: response.status, result };
  } catch (error: any) {
    console.error(`❌ Request failed:`, error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Test various webhook events
 */
async function runTests() {
  console.log("🧪 Testing LiveKit Webhook Endpoint\n");
  console.log(`   API Key: ${API_KEY.substring(0, 10)}...`);
  console.log(`   Webhook URL: ${WEBHOOK_URL}\n`);

  // Test 1: Room Started
  await sendWebhook({
    event: "room_started",
    room: {
      name: "host-live-session-001",
      sid: "RM_test123",
      creationTime: Date.now(),
      emptyTimeout: 300,
      maxParticipants: 100,
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 1000));

  // Test 2: Participant Joined
  await sendWebhook({
    event: "participant_joined",
    room: {
      name: "host-live-session-001",
      sid: "RM_test123",
    },
    participant: {
      identity: "viewer-123",
      sid: "PA_test123",
      state: "JOINED",
      joinedAt: Date.now(),
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 1000));

  // Test 3: Host Joined (for testing host token)
  await sendWebhook({
    event: "participant_joined",
    room: {
      name: "host-live-session-001",
      sid: "RM_test123",
    },
    participant: {
      identity: "host-6926d94a2cca2bcbce5948f4",
      sid: "PA_host123",
      state: "JOINED",
      joinedAt: Date.now(),
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 1000));

  // Test 4: Track Published
  await sendWebhook({
    event: "track_published",
    room: {
      name: "host-live-session-001",
      sid: "RM_test123",
    },
    participant: {
      identity: "host-6926d94a2cca2bcbce5948f4",
      sid: "PA_host123",
    },
    track: {
      sid: "TR_test123",
      type: "VIDEO",
      name: "camera",
      muted: false,
      width: 1920,
      height: 1080,
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 1000));

  // Test 5: Host Left (triggers early transition)
  await sendWebhook({
    event: "participant_left",
    room: {
      name: "host-live-session-001",
      sid: "RM_test123",
    },
    participant: {
      identity: "host-6926d94a2cca2bcbce5948f4",
      sid: "PA_host123",
      state: "LEFT",
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 1000));

  // Test 6: Room Finished
  await sendWebhook({
    event: "room_finished",
    room: {
      name: "host-live-session-001",
      sid: "RM_test123",
    },
  });

  console.log("\n✅ All webhook tests completed!");
}

runTests().catch(console.error);
