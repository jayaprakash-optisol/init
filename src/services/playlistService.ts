import { Types } from "mongoose";
import { Playlist, IPlaylistDocument, IPlaylistItem, Video, User } from "../models";
import { schedulePlaylistJobs } from "../queues/playlistQueue";
import { env } from "../config/env";

// Minimum playlist duration: 180 seconds (3 min) in dev, 3600 seconds (1 hour) in production
const MIN_PLAYLIST_DURATION = env.isDev ? 180 : 3600;
const REQUIRED_PLAYLIST_DURATION = env.isDev ? null : 3600; // null means no exact requirement in dev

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
  // Check total duration
  const totalDuration = items.reduce((sum, item) => sum + item.durationSec, 0);

  if (REQUIRED_PLAYLIST_DURATION !== null) {
    // Production: require exactly 1 hour
    if (totalDuration !== REQUIRED_PLAYLIST_DURATION) {
      throw new Error(`Playlist must be exactly 1 hour. Got: ${totalDuration} seconds`);
    }
  } else {
    // Dev mode: just require minimum duration
    if (totalDuration < MIN_PLAYLIST_DURATION) {
      throw new Error(`Playlist must be at least ${MIN_PLAYLIST_DURATION} seconds. Got: ${totalDuration} seconds`);
    }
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
    // Validate ObjectId format first
    const invalidIds: string[] = [];
    const validIds: Types.ObjectId[] = [];

    for (const videoId of videoIds) {
      if (!videoId || typeof videoId !== "string") {
        invalidIds.push(String(videoId));
        continue;
      }
      if (!Types.ObjectId.isValid(videoId)) {
        invalidIds.push(videoId);
        continue;
      }
      validIds.push(new Types.ObjectId(videoId));
    }

    if (invalidIds.length > 0) {
      throw new Error(
        `Invalid video ID format: ${invalidIds.join(", ")}. ` +
          `Video IDs must be valid MongoDB ObjectIds (24 character hex string).`
      );
    }

    // Get unique IDs (same video can be used multiple times in playlist)
    const uniqueIds = Array.from(new Set(validIds.map((id) => id.toString()))).map((id) => new Types.ObjectId(id));

    const videos = await Video.find({
      _id: { $in: uniqueIds },
      isActive: true,
    });

    // Check that all unique video IDs exist and are active
    const foundIds = new Set(videos.map((v) => v._id.toString()));
    const missingIds = uniqueIds.filter((id) => !foundIds.has(id.toString()));

    if (missingIds.length > 0) {
      throw new Error(
        `One or more video IDs are invalid or inactive. ` +
          `Missing or inactive IDs: ${missingIds.map((id) => id.toString()).join(", ")}`
      );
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

  // Sort items by order
  const sortedItems = [...input.items].sort((a, b) => a.order - b.order);

  // Fetch actual video durations and build playlist items
  const playlistItems = await Promise.all(
    sortedItems.map(async (item) => {
      let actualDuration = item.durationSec;

      // For video items, use the actual video duration from database
      if (item.type === "video" && item.videoId) {
        const video = await Video.findById(item.videoId);
        if (video) {
          actualDuration = video.durationSec;
          if (item.durationSec !== video.durationSec) {
            console.log(
              `📹 Video "${video.title}": Using actual duration ${video.durationSec}s (input was ${item.durationSec}s)`
            );
          }
        }
      }

      return {
        order: item.order,
        type: item.type,
        durationSec: actualDuration,
        videoId: item.videoId ? new Types.ObjectId(item.videoId) : undefined,
        liveRoomName: item.liveRoomName,
      };
    })
  );

  // Calculate playlist end based on actual total duration
  const totalDuration = playlistItems.reduce((sum, item) => sum + item.durationSec, 0);
  const hourStart = new Date(input.hourStart);
  const hourEnd = new Date(hourStart.getTime() + totalDuration * 1000);

  // Check for overlapping playlists
  const overlapping = await Playlist.findOne({
    hostId: input.hostId,
    status: { $in: ["scheduled", "running"] },
    $or: [{ hourStart: { $lt: hourEnd }, hourEnd: { $gt: hourStart } }],
  });

  if (overlapping) {
    throw new Error("Playlist overlaps with an existing scheduled/running playlist");
  }

  // Create playlist
  const playlist = new Playlist({
    hostId: new Types.ObjectId(input.hostId),
    hourStart,
    hourEnd,
    items: playlistItems,
    status: "scheduled",
  });

  await playlist.save();

  // Schedule BullMQ jobs for the playlist
  await schedulePlaylistJobs(playlist);

  console.log(
    `📅 Created playlist with total duration: ${totalDuration}s (${Math.floor(totalDuration / 60)}m ${
      totalDuration % 60
    }s)`
  );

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
