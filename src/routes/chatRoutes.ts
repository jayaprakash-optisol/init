import { Router, Request, Response } from "express";
import { Types } from "mongoose";
import { getChatHistory, deleteMessage, getRecentMessageCount } from "../services/chatService";
import { getChannelOnlineUsers } from "../realtime";
import { authenticate } from "./middleware/auth";

const router = Router();

/**
 * GET /api/chat/:channelId/history
 * Get chat history for a channel
 * Query params:
 *   - limit: number (default 50, max 100)
 *   - before: ISO date string (for pagination)
 *   - playlistId: string (filter by specific playlist/session)
 */
router.get("/:channelId/history", authenticate, async (req: Request, res: Response) => {
  try {
    const { channelId } = req.params;
    const { limit = "50", before, playlistId } = req.query;

    // Validate channelId
    if (!Types.ObjectId.isValid(channelId)) {
      return res.status(400).json({ error: "Invalid channel ID" });
    }

    // Parse limit
    const parsedLimit = Math.min(Math.max(parseInt(limit as string, 10) || 50, 1), 100);

    // Parse before date
    let beforeDate: Date | undefined;
    if (before && typeof before === "string") {
      beforeDate = new Date(before);
      if (isNaN(beforeDate.getTime())) {
        return res.status(400).json({ error: "Invalid 'before' date format" });
      }
    }

    // Validate playlistId if provided
    if (playlistId && !Types.ObjectId.isValid(playlistId as string)) {
      return res.status(400).json({ error: "Invalid playlist ID" });
    }

    const messages = await getChatHistory(channelId, {
      limit: parsedLimit,
      before: beforeDate,
      playlistId: playlistId as string | undefined,
    });

    return res.json({
      channelId,
      messages,
      count: messages.length,
      hasMore: messages.length === parsedLimit,
    });
  } catch (error) {
    console.error("Error fetching chat history:", error);
    const message = error instanceof Error ? error.message : "Failed to fetch chat history";
    return res.status(500).json({ error: message });
  }
});

/**
 * DELETE /api/chat/:channelId/messages/:messageId
 * Delete a chat message (soft delete)
 * Only sender, host, or admin can delete
 */
router.delete("/:channelId/messages/:messageId", authenticate, async (req: Request, res: Response) => {
  try {
    const { channelId, messageId } = req.params;
    const user = req.user!;

    // Validate IDs
    if (!Types.ObjectId.isValid(channelId)) {
      return res.status(400).json({ error: "Invalid channel ID" });
    }
    if (!Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({ error: "Invalid message ID" });
    }

    await deleteMessage(messageId, user.id, user.role);

    return res.json({ success: true, message: "Message deleted" });
  } catch (error) {
    console.error("Error deleting message:", error);
    const message = error instanceof Error ? error.message : "Failed to delete message";
    const status = message.includes("Not authorized") ? 403 : 500;
    return res.status(status).json({ error: message });
  }
});

/**
 * GET /api/chat/:channelId/online
 * Get list of online users in a channel
 */
router.get("/:channelId/online", authenticate, async (req: Request, res: Response) => {
  try {
    const { channelId } = req.params;

    // Validate channelId
    if (!Types.ObjectId.isValid(channelId)) {
      return res.status(400).json({ error: "Invalid channel ID" });
    }

    const users = getChannelOnlineUsers(channelId);

    return res.json({
      channelId,
      users,
      count: users.length,
    });
  } catch (error) {
    console.error("Error fetching online users:", error);
    const message = error instanceof Error ? error.message : "Failed to fetch online users";
    return res.status(500).json({ error: message });
  }
});

/**
 * GET /api/chat/:channelId/activity
 * Get recent activity stats for a channel
 */
router.get("/:channelId/activity", authenticate, async (req: Request, res: Response) => {
  try {
    const { channelId } = req.params;
    const { minutes = "5" } = req.query;

    // Validate channelId
    if (!Types.ObjectId.isValid(channelId)) {
      return res.status(400).json({ error: "Invalid channel ID" });
    }

    const sinceMinutes = Math.min(Math.max(parseInt(minutes as string, 10) || 5, 1), 60);
    const messageCount = await getRecentMessageCount(channelId, sinceMinutes);
    const onlineUsers = getChannelOnlineUsers(channelId);

    return res.json({
      channelId,
      messageCount,
      onlineCount: onlineUsers.length,
      periodMinutes: sinceMinutes,
    });
  } catch (error) {
    console.error("Error fetching activity:", error);
    const message = error instanceof Error ? error.message : "Failed to fetch activity";
    return res.status(500).json({ error: message });
  }
});

export default router;
