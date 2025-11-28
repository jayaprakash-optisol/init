import { Router, Request, Response } from "express";
import {
  createPlaylist,
  getPlaylistById,
  getCurrentPlaylistForHost,
  getCurrentItemInPlaylist,
  cancelPlaylist,
} from "../services/playlistService";
import { getChannelStateWithDetails } from "../services/channelStateService";
import { authenticate, requireRole } from "./middleware/auth";

const router = Router();

/**
 * POST /api/playlists
 * Create a new playlist (Admin only)
 */
router.post("/", authenticate, requireRole("admin"), async (req: Request, res: Response) => {
  try {
    const { hostId, hourStart, items } = req.body;

    if (!hostId || !hourStart || !items || !Array.isArray(items)) {
      res.status(400).json({
        error: "hostId, hourStart, and items array are required",
      });
      return;
    }

    const playlist = await createPlaylist({
      hostId,
      hourStart: new Date(hourStart),
      items,
    });

    res.status(201).json({
      message: "Playlist created and scheduled",
      playlist,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create playlist";
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/playlists/:playlistId
 * Get a playlist by ID
 */
router.get("/:playlistId", async (req: Request, res: Response) => {
  try {
    const { playlistId } = req.params;
    const playlist = await getPlaylistById(playlistId);

    if (!playlist) {
      res.status(404).json({ error: "Playlist not found" });
      return;
    }

    res.json(playlist);
  } catch (error) {
    res.status(500).json({ error: "Failed to get playlist" });
  }
});

/**
 * DELETE /api/playlists/:playlistId
 * Cancel a playlist (Admin only)
 */
router.delete("/:playlistId", authenticate, requireRole("admin"), async (req: Request, res: Response) => {
  try {
    const { playlistId } = req.params;
    const playlist = await cancelPlaylist(playlistId);

    res.json({
      message: "Playlist cancelled",
      playlist,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to cancel playlist";
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/hosts/:hostId/playlist/now
 * Get the current playlist and item for a host
 */
router.get("/hosts/:hostId/now", async (req: Request, res: Response) => {
  try {
    const { hostId } = req.params;

    // Get channel state with details
    const state = await getChannelStateWithDetails(hostId);
    console.log(state);
    if (!state) {
      // Try to get upcoming playlist
      const playlist = await getCurrentPlaylistForHost(hostId);

      if (!playlist) {
        res.status(404).json({
          error: "No active playlist for this host",
          offline: true,
        });
        return;
      }

      // Playlist exists but hasn't started yet
      const currentItem = getCurrentItemInPlaylist(playlist);

      if (!currentItem) {
        res.json({
          message: "Playlist scheduled but not started",
          playlist: {
            id: playlist._id,
            hourStart: playlist.hourStart,
            hourEnd: playlist.hourEnd,
            status: playlist.status,
          },
        });
        return;
      }

      res.json({
        hostId,
        playlistId: playlist._id,
        currentItem: {
          id: currentItem.item._id,
          type: currentItem.item.type,
          startedAt: currentItem.startedAt,
          endsAt: currentItem.endsAt,
          videoId: currentItem.item.videoId,
          liveRoomName: currentItem.item.liveRoomName,
        },
      });
      return;
    }

    res.json({
      hostId,
      playlistId: state.channelState.playlistId,
      currentItem: {
        id: state.channelState.currentItemId,
        type: state.channelState.currentItemType,
        startedAt: state.channelState.startedAt,
        endsAt: state.channelState.endsAt,
        videoUrl: state.videoUrl,
        videoTitle: state.videoTitle,
        liveRoomName: state.currentItem?.liveRoomName,
      },
    });
  } catch (error) {
    res.status(500).json({ error: "Failed to get current playlist" });
  }
});

export default router;
