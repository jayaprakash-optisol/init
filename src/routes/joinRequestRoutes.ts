import { Router, Request, Response } from "express";
import { Types } from "mongoose";
import {
  createJoinRequest,
  getPendingRequests,
  approveJoinRequest,
  rejectJoinRequest,
  getApprovedFansCount,
  MAX_FANS_IN_LIVE,
} from "../services/joinRequestService";
import { authenticate, requireRole } from "./middleware/auth";

const router = Router();

/**
 * POST /api/join-requests/:hostId
 * Request to join a host's live session (Fan only)
 */
router.post("/:hostId", authenticate, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const { hostId } = req.params;

    if (!Types.ObjectId.isValid(hostId)) {
      res.status(400).json({ error: "Invalid host ID" });
      return;
    }

    // Only fans can request to join
    if (user.role === "host" && user._id.toString() === hostId) {
      res.status(400).json({ error: "You are the host of this session" });
      return;
    }

    const request = await createJoinRequest(user._id.toString(), hostId);

    res.status(201).json({
      success: true,
      message: "Join request sent",
      request: {
        id: request._id.toString(),
        status: request.status,
        expiresAt: request.expiresAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to send join request";
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/join-requests/pending
 * Get pending join requests (Host only)
 */
router.get("/pending", authenticate, requireRole("host"), async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const requests = await getPendingRequests(user._id.toString());

    const formattedRequests = requests.map((r) => {
      const fan = r.fanId as unknown as { _id: Types.ObjectId; email: string; displayName?: string };
      return {
        id: r._id.toString(),
        fanId: fan._id.toString(),
        fanName: fan.displayName || fan.email.split("@")[0],
        fanEmail: fan.email,
        requestedAt: r.requestedAt,
        expiresAt: r.expiresAt,
      };
    });

    res.json({
      requests: formattedRequests,
      count: formattedRequests.length,
      maxFans: MAX_FANS_IN_LIVE,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to get pending requests";
    res.status(400).json({ error: message });
  }
});

/**
 * POST /api/join-requests/:requestId/approve
 * Approve a join request (Host only)
 */
router.post(
  "/:requestId/approve",
  authenticate,
  requireRole("host"),
  async (req: Request, res: Response) => {
    try {
      const user = req.user!;
      const { requestId } = req.params;

      if (!Types.ObjectId.isValid(requestId)) {
        res.status(400).json({ error: "Invalid request ID" });
        return;
      }

      const { request, token, wsUrl } = await approveJoinRequest(requestId, user._id.toString());

      const fan = request.fanId as unknown as { _id: Types.ObjectId; email: string; displayName?: string };

      res.json({
        success: true,
        message: "Request approved",
        request: {
          id: request._id.toString(),
          fanId: fan._id.toString(),
          fanName: fan.displayName || fan.email.split("@")[0],
          status: request.status,
        },
        // Also return token for debugging/testing
        fanToken: token,
        wsUrl,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to approve request";
      res.status(400).json({ error: message });
    }
  }
);

/**
 * POST /api/join-requests/:requestId/reject
 * Reject a join request (Host only)
 */
router.post(
  "/:requestId/reject",
  authenticate,
  requireRole("host"),
  async (req: Request, res: Response) => {
    try {
      const user = req.user!;
      const { requestId } = req.params;

      if (!Types.ObjectId.isValid(requestId)) {
        res.status(400).json({ error: "Invalid request ID" });
        return;
      }

      const request = await rejectJoinRequest(requestId, user._id.toString());

      res.json({
        success: true,
        message: "Request rejected",
        requestId: request._id.toString(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to reject request";
      res.status(400).json({ error: message });
    }
  }
);

/**
 * GET /api/join-requests/fans-count
 * Get current approved fans count (Host only)
 */
router.get("/fans-count", authenticate, requireRole("host"), async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    const count = await getApprovedFansCount(user._id.toString());

    res.json({
      approvedFans: count,
      maxFans: MAX_FANS_IN_LIVE,
      slotsAvailable: MAX_FANS_IN_LIVE - count,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to get fans count";
    res.status(400).json({ error: message });
  }
});

export default router;

