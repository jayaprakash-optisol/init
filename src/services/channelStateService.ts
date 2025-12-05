import { Types } from "mongoose";
import { ChannelState, IChannelStateDocument, IPlaylistItem, Playlist, Video } from "../models";
import { broadcastChannelUpdate } from "../realtime/socketManager";
import { notifyFollowersHostLive } from "./followService";

// Grace period for host to join live slot (in seconds)
export const HOST_GRACE_PERIOD_SEC = 30;

export interface ChannelStateUpdate {
  hostId: string;
  playlistId: string;
  item: IPlaylistItem;
  startedAt: Date;
  endsAt: Date;
  isFillVideo?: boolean;
  originalItemId?: string;
}

/**
 * Update or create channel state for a host
 */
export async function updateChannelState(update: ChannelStateUpdate): Promise<IChannelStateDocument> {
  const { hostId, playlistId, item, startedAt, endsAt, isFillVideo, originalItemId } = update;

  // Get playlist to calculate max extension
  const playlist = await Playlist.findById(playlistId);
  const playlistEnd = playlist?.hourEnd || endsAt;

  // Calculate max extension allowed (time until playlist must end)
  const maxExtensionSec = Math.max(0, Math.floor((playlistEnd.getTime() - endsAt.getTime()) / 1000));

  // Calculate grace period for live slots
  const gracePeriodEndsAt =
    item.type === "live" ? new Date(startedAt.getTime() + HOST_GRACE_PERIOD_SEC * 1000) : undefined;

  const channelState = await ChannelState.findOneAndUpdate(
    { hostId: new Types.ObjectId(hostId) },
    {
      hostId: new Types.ObjectId(hostId),
      playlistId: new Types.ObjectId(playlistId),
      currentItemId: item._id,
      currentItemType: item.type,
      startedAt,
      endsAt,
      originalEndsAt: endsAt,
      isHostLive: false,
      hostJoinedAt: undefined,
      extensionSec: 0,
      maxExtensionSec,
      gracePeriodEndsAt,
      wasAutoSkipped: false,
      isFillVideo: isFillVideo || false,
      originalItemId: originalItemId ? new Types.ObjectId(originalItemId) : undefined,
    },
    { upsert: true, new: true }
  );

  // Get video details if it's a video item
  let videoUrl: string | undefined;
  let videoTitle: string | undefined;
  if (item.type === "video" && item.videoId) {
    const video = await Video.findById(item.videoId);
    if (video) {
      videoUrl = video.url;
      videoTitle = video.title;
      console.log(`📹 Video details: ${videoTitle} - ${videoUrl}`);
    }
  }

  // Broadcast update to connected clients
  console.log(`📡 Broadcasting with videoUrl: ${videoUrl ? "yes" : "no"}`);
  await broadcastChannelUpdate(hostId, {
    hostId,
    playlistId,
    currentItemId: item._id.toString(),
    currentItemType: item.type,
    startedAt: startedAt.toISOString(),
    endsAt: endsAt.toISOString(),
    videoId: item.videoId?.toString(),
    videoUrl,
    videoTitle,
    liveRoomName: item.liveRoomName,
  });

  return channelState;
}

/**
 * Mark host as joined live (called when host connects to LiveKit)
 */
export async function markHostJoined(hostId: string): Promise<IChannelStateDocument | null> {
  const channelState = await ChannelState.findOneAndUpdate(
    {
      hostId: new Types.ObjectId(hostId),
      currentItemType: "live",
      isHostLive: false,
    },
    {
      isHostLive: true,
      hostJoinedAt: new Date(),
    },
    { new: true }
  );

  if (channelState) {
    console.log(`🎙️ Host ${hostId} joined live at ${channelState.hostJoinedAt}`);

    // Get room name from playlist
    const playlist = await Playlist.findById(channelState.playlistId);
    const currentItem = playlist?.items.find((item) => item._id.toString() === channelState.currentItemId.toString());
    const roomName = currentItem?.liveRoomName || `live-${hostId}`;

    // Notify followers that host is live
    try {
      const notifiedCount = await notifyFollowersHostLive(hostId, roomName);
      console.log(`📢 Notified ${notifiedCount} followers`);
    } catch (error) {
      console.error("Error notifying followers:", error);
    }
  }

  return channelState;
}

/**
 * Extend live session
 * Returns the updated channel state or null if extension not allowed
 */
export async function extendLiveSession(
  hostId: string,
  extensionSec: number
): Promise<{ channelState: IChannelStateDocument; compressedItems: string[] } | null> {
  const channelState = await ChannelState.findOne({
    hostId: new Types.ObjectId(hostId),
    currentItemType: "live",
    isHostLive: true,
  });

  if (!channelState) {
    return null;
  }

  // Check if extension is within allowed limit
  const totalExtension = channelState.extensionSec + extensionSec;
  if (totalExtension > channelState.maxExtensionSec) {
    throw new Error(
      `Extension of ${extensionSec}s exceeds maximum allowed (${
        channelState.maxExtensionSec - channelState.extensionSec
      }s remaining)`
    );
  }

  // Update channel state with extended time
  const newEndsAt = new Date(channelState.endsAt.getTime() + extensionSec * 1000);

  channelState.endsAt = newEndsAt;
  channelState.extensionSec = totalExtension;
  await channelState.save();

  // Compress remaining videos in playlist
  const compressedItems = await compressRemainingVideos(
    channelState.playlistId.toString(),
    channelState.currentItemId.toString(),
    extensionSec
  );

  console.log(`⏱️ Live extended by ${extensionSec}s. Total extension: ${totalExtension}s`);

  // Broadcast the update
  await broadcastChannelUpdate(hostId, {
    hostId,
    playlistId: channelState.playlistId.toString(),
    currentItemId: channelState.currentItemId.toString(),
    currentItemType: "live",
    startedAt: channelState.startedAt.toISOString(),
    endsAt: newEndsAt.toISOString(),
    liveRoomName: undefined, // Will be fetched by client if needed
  });

  return { channelState, compressedItems };
}

/**
 * Compress remaining video durations to accommodate live extension
 */
async function compressRemainingVideos(
  playlistId: string,
  currentItemId: string,
  compressionSec: number
): Promise<string[]> {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) return [];

  // Find current item index
  const currentIndex = playlist.items.findIndex((item) => item._id.toString() === currentItemId);
  if (currentIndex === -1) return [];

  // Get remaining video items after current live
  const remainingVideos = playlist.items.slice(currentIndex + 1).filter((item) => item.type === "video");

  if (remainingVideos.length === 0) return [];

  // Calculate compression per video (distribute evenly)
  const compressionPerVideo = Math.ceil(compressionSec / remainingVideos.length);
  const compressedItems: string[] = [];

  // Apply compression (minimum 10 seconds per video)
  let remainingCompression = compressionSec;
  for (const video of remainingVideos) {
    const maxCompression = Math.max(0, video.durationSec - 10); // Keep at least 10s
    const actualCompression = Math.min(compressionPerVideo, maxCompression, remainingCompression);

    if (actualCompression > 0) {
      video.durationSec -= actualCompression;
      remainingCompression -= actualCompression;
      compressedItems.push(video._id.toString());
    }

    if (remainingCompression <= 0) break;
  }

  // Save updated playlist
  await playlist.save();

  console.log(`📦 Compressed ${compressedItems.length} videos by ${compressionSec - remainingCompression}s total`);

  return compressedItems;
}

/**
 * Get current channel state for a host
 */
export async function getChannelState(hostId: string): Promise<IChannelStateDocument | null> {
  return ChannelState.findOne({ hostId: new Types.ObjectId(hostId) });
}

/**
 * Get channel state with populated playlist and video info
 */
export async function getChannelStateWithDetails(hostId: string): Promise<{
  channelState: IChannelStateDocument;
  currentItem: IPlaylistItem | null;
  videoUrl?: string;
  videoTitle?: string;
} | null> {
  const channelState = await ChannelState.findOne({
    hostId: new Types.ObjectId(hostId),
  });

  if (!channelState) {
    return null;
  }

  const playlist = await Playlist.findById(channelState.playlistId).populate("items.videoId", "title url durationSec");

  if (!playlist) {
    return null;
  }

  const currentItem =
    playlist.items.find((item) => item._id.toString() === channelState.currentItemId.toString()) || null;

  let videoUrl: string | undefined;
  let videoTitle: string | undefined;

  if (currentItem?.type === "video" && currentItem.videoId) {
    const video = currentItem.videoId as unknown as { title: string; url: string };
    videoUrl = video.url;
    videoTitle = video.title;
  }

  return {
    channelState,
    currentItem,
    videoUrl,
    videoTitle,
  };
}

/**
 * Clear channel state (when playlist ends)
 */
export async function clearChannelState(hostId: string): Promise<void> {
  await ChannelState.deleteOne({ hostId: new Types.ObjectId(hostId) });

  // Broadcast that channel is offline
  await broadcastChannelUpdate(hostId, null);
}

/**
 * Get all active channel states
 */
export async function getAllActiveChannels(): Promise<IChannelStateDocument[]> {
  const now = new Date();
  return ChannelState.find({
    endsAt: { $gt: now },
  });
}

/**
 * Get channels with expired grace periods (host didn't join)
 */
export async function getExpiredGracePeriodChannels(): Promise<IChannelStateDocument[]> {
  const now = new Date();
  return ChannelState.find({
    currentItemType: "live",
    isHostLive: false,
    wasAutoSkipped: false,
    gracePeriodEndsAt: { $lte: now },
  });
}

/**
 * Mark channel as auto-skipped
 */
export async function markAsAutoSkipped(hostId: string): Promise<IChannelStateDocument | null> {
  return ChannelState.findOneAndUpdate({ hostId: new Types.ObjectId(hostId) }, { wasAutoSkipped: true }, { new: true });
}
