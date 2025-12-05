import express, { Router, Request, Response } from "express";
import { generateHostToken, generateViewerToken } from "../services/livekitService";
import {
  getChannelState,
  markHostJoined,
  extendLiveSession,
  HOST_GRACE_PERIOD_SEC,
} from "../services/channelStateService";
import { handleHostEndedLiveEarly } from "../services/autoSkipService";
import { triggerEarlyTransition } from "../queues";
import { createWebhookReceiver } from "../config/livekit";
import { authenticate, requireRole } from "./middleware/auth";

const router = Router();

/**
 * POST /api/livekit/token
 * Get a LiveKit token for joining a room
 */
router.post("/token", authenticate, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { hostId } = req.body;

    // If user is a host requesting their own token
    if (user.role === "host") {
      if (hostId && hostId !== user._id.toString()) {
        // Host trying to get token for another channel - treat as viewer
        const result = await generateViewerToken(user._id.toString(), hostId);
        res.json(result);
        return;
      }

      // Host getting their own publish token
      const result = await generateHostToken(user._id.toString());
      res.json(result);
      return;
    }

    // Fan or admin requesting viewer token
    if (!hostId) {
      res.status(400).json({ error: "hostId is required for viewers" });
      return;
    }

    const result = await generateViewerToken(user._id.toString(), hostId);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to generate token";
    res.status(400).json({ error: message });
  }
});

/**
 * POST /api/livekit/host-token
 * Get a LiveKit token specifically for hosting (Host only)
 */
router.post("/host-token", authenticate, requireRole("host"), async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const result = await generateHostToken(user._id.toString());

    // Mark host as joined when they request a token
    await markHostJoined(user._id.toString());

    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to generate host token";
    res.status(400).json({ error: message });
  }
});

/**
 * POST /api/livekit/extend
 * Extend the current live session (Host only)
 * Body: { extensionSec: number } - Number of seconds to extend
 */
router.post("/extend", authenticate, requireRole("host"), async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { extensionSec } = req.body;

    if (!extensionSec || typeof extensionSec !== "number" || extensionSec <= 0) {
      res.status(400).json({ error: "extensionSec must be a positive number" });
      return;
    }

    // Maximum single extension is 15 minutes
    if (extensionSec > 900) {
      res.status(400).json({ error: "Maximum extension is 15 minutes (900 seconds)" });
      return;
    }

    const result = await extendLiveSession(user._id.toString(), extensionSec);

    if (!result) {
      res.status(400).json({ error: "Cannot extend: not currently in a live session or host not joined" });
      return;
    }

    res.json({
      success: true,
      newEndsAt: result.channelState.endsAt,
      totalExtension: result.channelState.extensionSec,
      maxExtensionRemaining: result.channelState.maxExtensionSec - result.channelState.extensionSec,
      compressedVideos: result.compressedItems.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to extend live session";
    res.status(400).json({ error: message });
  }
});

/**
 * POST /api/livekit/end-live
 * End the current live session early (Host only)
 */
router.post("/end-live", authenticate, requireRole("host"), async (req: Request, res: Response) => {
  try {
    const user = req.user!;

    const channelState = await getChannelState(user._id.toString());

    if (!channelState || channelState.currentItemType !== "live") {
      res.status(400).json({ error: "Not currently in a live session" });
      return;
    }

    // Handle early end - will fill with video or transition to next item
    await handleHostEndedLiveEarly(user._id.toString());

    res.json({ success: true, message: "Live session ended" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to end live session";
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/livekit/status
 * Get current live status (Host only)
 */
router.get("/status", authenticate, requireRole("host"), async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const channelState = await getChannelState(user._id.toString());

    if (!channelState) {
      res.json({ isLive: false, message: "No active session" });
      return;
    }

    res.json({
      isLive: channelState.currentItemType === "live",
      isHostJoined: channelState.isHostLive,
      currentItemType: channelState.currentItemType,
      startedAt: channelState.startedAt,
      endsAt: channelState.endsAt,
      originalEndsAt: channelState.originalEndsAt,
      extensionSec: channelState.extensionSec,
      maxExtensionSec: channelState.maxExtensionSec,
      gracePeriodEndsAt: channelState.gracePeriodEndsAt,
      gracePeriodSec: HOST_GRACE_PERIOD_SEC,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to get status";
    res.status(400).json({ error: message });
  }
});

/**
 * POST /api/livekit/webhook
 * Handle LiveKit webhook events
 *
 * Note: This route needs raw body access for signature verification.
 * We use express.raw() middleware specifically for this route.
 */
router.post("/webhook", express.raw({ type: "application/json" }), async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      res.status(401).json({ error: "No authorization header" });
      return;
    }

    // Get raw body for signature verification (as Buffer, convert to string)
    const rawBody = req.body instanceof Buffer ? req.body.toString("utf-8") : JSON.stringify(req.body);

    // Verify webhook signature
    const receiver = createWebhookReceiver();
    let event;

    try {
      event = await receiver.receive(rawBody, authHeader);
    } catch (error: any) {
      console.error("Webhook verification failed:", error.message || error);
      res.status(401).json({ error: "Invalid webhook signature", details: error.message });
      return;
    }

    console.log(`📥 LiveKit webhook: ${event.event}`);

    // Handle different event types
    switch (event.event) {
      case "room_started":
        console.log(`🟢 Room started: ${event.room?.name}`);
        break;

      case "room_finished":
        console.log(`🔴 Room finished: ${event.room?.name}`);
        await handleRoomFinished(event.room?.name);
        break;

      case "participant_joined":
        console.log(`👤 Participant joined: ${event.participant?.identity} in ${event.room?.name}`);
        // Mark host as joined when they connect via webhook
        if (event.participant?.identity?.startsWith("host-")) {
          const hostId = event.participant.identity.replace("host-", "");
          await markHostJoined(hostId);
          console.log(`🎙️ Host ${hostId} marked as live via webhook`);
        }
        break;

      case "participant_left":
        console.log(`👤 Participant left: ${event.participant?.identity} from ${event.room?.name}`);
        // Check if host left early
        if (event.participant?.identity?.startsWith("host-")) {
          await handleHostLeft(event.room?.name, event.participant.identity);
        }
        break;

      case "track_published":
        console.log(`📹 Track published: ${event.track?.type} by ${event.participant?.identity}`);
        break;

      case "track_unpublished":
        console.log(`📹 Track unpublished: ${event.track?.type} by ${event.participant?.identity}`);
        break;

      default:
        console.log(`ℹ️ Unhandled webhook event: ${event.event}`);
    }

    res.json({ received: true });
  } catch (error) {
    console.error("Webhook processing error:", error);
    res.status(500).json({ error: "Webhook processing failed" });
  }
});

/**
 * Handle room finished event - trigger early transition if needed
 */
async function handleRoomFinished(roomName?: string): Promise<void> {
  if (!roomName) return;

  // Find the channel state with this room
  // Room name format: typically includes hostId or is stored in playlist
  // This is a simplified implementation - you may need to lookup by room name
  console.log(`🔄 Room ${roomName} finished, checking for early transition...`);
}

/**
 * Handle host leaving early - transition to next item or fill with video
 */
async function handleHostLeft(roomName?: string, hostIdentity?: string): Promise<void> {
  if (!roomName || !hostIdentity) return;

  // Extract hostId from identity (format: host-{hostId})
  const hostId = hostIdentity.replace("host-", "");

  // Get current channel state
  const channelState = await getChannelState(hostId);

  if (!channelState) {
    console.log(`No active channel state for host ${hostId}`);
    return;
  }

  // Only handle if we're in a live slot and host was actually live
  if (channelState.currentItemType !== "live" || !channelState.isHostLive) {
    console.log(`Host ${hostId} not in an active live slot, skipping`);
    return;
  }

  console.log(`🔄 Host ${hostId} left early, handling transition...`);

  // Handle early end - will fill remaining time with video or transition
  await handleHostEndedLiveEarly(hostId);
}

export default router;
