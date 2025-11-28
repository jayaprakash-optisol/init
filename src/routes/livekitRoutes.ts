import express, { Router, Request, Response } from "express";
import { generateHostToken, generateViewerToken } from "../services/livekitService";
import { getChannelState } from "../services/channelStateService";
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
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to generate host token";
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
 * Handle host leaving early - trigger transition to next item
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

  // Only trigger transition if we're in a live slot
  if (channelState.currentItemType !== "live") {
    console.log(`Host ${hostId} not in a live slot, skipping transition`);
    return;
  }

  console.log(`🔄 Host ${hostId} left early, triggering transition...`);

  // Trigger early transition
  await triggerEarlyTransition(channelState.playlistId.toString(), hostId, channelState.currentItemId.toString());
}

export default router;
