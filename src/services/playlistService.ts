import { Types } from "mongoose";
import { Playlist, IPlaylistDocument, IPlaylistItem, Video, User } from "../models";
import { schedulePlaylistJobs } from "../queues/playlistQueue";

export interface CreatePlaylistInput {
  hostId: string;
  hourStart: Date;
  items: Array<{
    order: number;
    type: "video" | "live";
    durationSec: number;
    videoId?: string;
    liveRoomName?: string;
  }>;
}

/**
 * Validate playlist items before creation
 */
async function validatePlaylistItems(items: CreatePlaylistInput["items"]): Promise<void> {
  // Check total duration equals 1 hour
  const totalDuration = items.reduce((sum, item) => sum + item.durationSec, 0);
  if (totalDuration !== 3600) {
    throw new Error(`Playlist must be exactly 1 hour. Got: ${totalDuration} seconds`);
  }

  // Check no consecutive live items
  const sortedItems = [...items].sort((a, b) => a.order - b.order);
  for (let i = 1; i < sortedItems.length; i++) {
    if (sortedItems[i].type === "live" && sortedItems[i - 1].type === "live") {
      throw new Error("No two live items can be consecutive");
    }
  }

  // Validate all video IDs exist
  const videoIds = items.filter((item) => item.type === "video" && item.videoId).map((item) => item.videoId);

  if (videoIds.length > 0) {
    const videos = await Video.find({
      _id: { $in: videoIds },
      isActive: true,
    });
    if (videos.length !== videoIds.length) {
      throw new Error("One or more video IDs are invalid or inactive");
    }
  }

  // Validate live items have room names
  for (const item of items) {
    if (item.type === "live" && !item.liveRoomName) {
      throw new Error("Live items must have a liveRoomName");
    }
  }
}

/**
 * Create a new playlist and schedule its jobs
 */
export async function createPlaylist(input: CreatePlaylistInput): Promise<IPlaylistDocument> {
  // Validate host exists and is a host
  const host = await User.findById(input.hostId);
  if (!host || host.role !== "host") {
    throw new Error("Invalid host ID or user is not a host");
  }

  // Validate items
  await validatePlaylistItems(input.items);

  // Calculate hour end
  const hourStart = new Date(input.hourStart);
  const hourEnd = new Date(hourStart.getTime() + 3600 * 1000); // +1 hour

  // Check for overlapping playlists
  const overlapping = await Playlist.findOne({
    hostId: input.hostId,
    status: { $in: ["scheduled", "running"] },
    $or: [{ hourStart: { $lt: hourEnd }, hourEnd: { $gt: hourStart } }],
  });

  if (overlapping) {
    throw new Error("Playlist overlaps with an existing scheduled/running playlist");
  }

  // Sort items by order
  const sortedItems = [...input.items].sort((a, b) => a.order - b.order);

  // Create playlist
  const playlist = new Playlist({
    hostId: new Types.ObjectId(input.hostId),
    hourStart,
    hourEnd,
    items: sortedItems.map((item) => ({
      order: item.order,
      type: item.type,
      durationSec: item.durationSec,
      videoId: item.videoId ? new Types.ObjectId(item.videoId) : undefined,
      liveRoomName: item.liveRoomName,
    })),
    status: "scheduled",
  });

  await playlist.save();

  // Schedule BullMQ jobs for the playlist
  await schedulePlaylistJobs(playlist);

  return playlist;
}

/**
 * Get a playlist by ID
 */
export async function getPlaylistById(playlistId: string): Promise<IPlaylistDocument | null> {
  return Playlist.findById(playlistId)
    .populate("hostId", "email hostProfile")
    .populate("items.videoId", "title url durationSec");
}

/**
 * Get the current playlist for a host
 */
export async function getCurrentPlaylistForHost(hostId: string): Promise<IPlaylistDocument | null> {
  const now = new Date();
  console.log("now", now);
  return Playlist.findOne({
    hostId: new Types.ObjectId(hostId),
    hourStart: { $lte: now },
    hourEnd: { $gt: now },
    status: { $in: ["scheduled", "running"] },
  }).populate("items.videoId", "title url durationSec");
}

/**
 * Get the current item in a playlist based on time
 */
export function getCurrentItemInPlaylist(
  playlist: IPlaylistDocument
): { item: IPlaylistItem; startedAt: Date; endsAt: Date } | null {
  const now = new Date();
  const playlistStart = new Date(playlist.hourStart);
  const elapsedSec = Math.floor((now.getTime() - playlistStart.getTime()) / 1000);

  let accumulatedTime = 0;
  for (const item of playlist.items) {
    const itemStart = accumulatedTime;
    const itemEnd = accumulatedTime + item.durationSec;

    if (elapsedSec >= itemStart && elapsedSec < itemEnd) {
      return {
        item,
        startedAt: new Date(playlistStart.getTime() + itemStart * 1000),
        endsAt: new Date(playlistStart.getTime() + itemEnd * 1000),
      };
    }

    accumulatedTime += item.durationSec;
  }

  return null;
}

/**
 * Update playlist status
 */
export async function updatePlaylistStatus(
  playlistId: string,
  status: "scheduled" | "running" | "completed" | "cancelled"
): Promise<IPlaylistDocument | null> {
  return Playlist.findByIdAndUpdate(playlistId, { status }, { new: true });
}

/**
 * Cancel a playlist
 */
export async function cancelPlaylist(playlistId: string): Promise<IPlaylistDocument | null> {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw new Error("Playlist not found");
  }

  if (playlist.status === "completed") {
    throw new Error("Cannot cancel a completed playlist");
  }

  playlist.status = "cancelled";
  await playlist.save();

  // TODO: Cancel BullMQ jobs for this playlist

  return playlist;
}
