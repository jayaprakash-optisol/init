import { Router, Request, Response } from "express";
import { Types } from "mongoose";
import {
  followHost,
  unfollowHost,
  isFollowing,
  getFollowingHosts,
  getHostFollowers,
  getFollowerCount,
} from "../services/followService";
import { authenticate } from "./middleware/auth";

const router = Router();

/**
 * POST /api/follow/:hostId
 * Follow a host
 */
router.post("/:hostId", authenticate, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { hostId } = req.params;

    if (!Types.ObjectId.isValid(hostId)) {
      res.status(400).json({ error: "Invalid host ID" });
      return;
    }

    const follow = await followHost(user._id.toString(), hostId);

    res.status(201).json({
      success: true,
      message: "Now following host",
      follow: {
        hostId: follow.hostId.toString(),
        followedAt: follow.createdAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to follow host";
    res.status(400).json({ error: message });
  }
});

/**
 * DELETE /api/follow/:hostId
 * Unfollow a host
 */
router.delete("/:hostId", authenticate, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { hostId } = req.params;

    if (!Types.ObjectId.isValid(hostId)) {
      res.status(400).json({ error: "Invalid host ID" });
      return;
    }

    await unfollowHost(user._id.toString(), hostId);

    res.json({
      success: true,
      message: "Unfollowed host",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to unfollow host";
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/follow/:hostId/status
 * Check if current user is following a host
 */
router.get("/:hostId/status", authenticate, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { hostId } = req.params;

    if (!Types.ObjectId.isValid(hostId)) {
      res.status(400).json({ error: "Invalid host ID" });
      return;
    }

    const following = await isFollowing(user._id.toString(), hostId);

    res.json({ isFollowing: following });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to check follow status";
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/follow/following
 * Get all hosts the current user is following
 */
router.get("/following", authenticate, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { limit = "50", skip = "0" } = req.query;

    const result = await getFollowingHosts(user._id.toString(), {
      limit: parseInt(limit as string, 10),
      skip: parseInt(skip as string, 10),
    });

    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to get following";
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/follow/:hostId/followers
 * Get all followers of a host
 */
router.get("/:hostId/followers", authenticate, async (req: Request, res: Response) => {
  try {
    const { hostId } = req.params;
    const { limit = "50", skip = "0" } = req.query;

    if (!Types.ObjectId.isValid(hostId)) {
      res.status(400).json({ error: "Invalid host ID" });
      return;
    }

    const result = await getHostFollowers(hostId, {
      limit: parseInt(limit as string, 10),
      skip: parseInt(skip as string, 10),
    });

    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to get followers";
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/follow/:hostId/count
 * Get follower count for a host
 */
router.get("/:hostId/count", async (req: Request, res: Response) => {
  try {
    const { hostId } = req.params;

    if (!Types.ObjectId.isValid(hostId)) {
      res.status(400).json({ error: "Invalid host ID" });
      return;
    }

    const count = await getFollowerCount(hostId);

    res.json({ hostId, followerCount: count });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to get follower count";
    res.status(400).json({ error: message });
  }
});

export default router;

