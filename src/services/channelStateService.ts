import { Types } from 'mongoose';
import { ChannelState, IChannelStateDocument, IPlaylistItem, Playlist } from '../models';
import { broadcastChannelUpdate } from '../realtime/socketManager';

export interface ChannelStateUpdate {
  hostId: string;
  playlistId: string;
  item: IPlaylistItem;
  startedAt: Date;
  endsAt: Date;
}

/**
 * Update or create channel state for a host
 */
export async function updateChannelState(
  update: ChannelStateUpdate
): Promise<IChannelStateDocument> {
  const { hostId, playlistId, item, startedAt, endsAt } = update;

  const channelState = await ChannelState.findOneAndUpdate(
    { hostId: new Types.ObjectId(hostId) },
    {
      hostId: new Types.ObjectId(hostId),
      playlistId: new Types.ObjectId(playlistId),
      currentItemId: item._id,
      currentItemType: item.type,
      startedAt,
      endsAt,
    },
    { upsert: true, new: true }
  );

  // Broadcast update to connected clients
  await broadcastChannelUpdate(hostId, {
    hostId,
    playlistId,
    currentItemId: item._id.toString(),
    currentItemType: item.type,
    startedAt: startedAt.toISOString(),
    endsAt: endsAt.toISOString(),
    videoId: item.videoId?.toString(),
    liveRoomName: item.liveRoomName,
  });

  return channelState;
}

/**
 * Get current channel state for a host
 */
export async function getChannelState(
  hostId: string
): Promise<IChannelStateDocument | null> {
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

  const playlist = await Playlist.findById(channelState.playlistId)
    .populate('items.videoId', 'title url durationSec');

  if (!playlist) {
    return null;
  }

  const currentItem = playlist.items.find(
    (item) => item._id.toString() === channelState.currentItemId.toString()
  ) || null;

  let videoUrl: string | undefined;
  let videoTitle: string | undefined;

  if (currentItem?.type === 'video' && currentItem.videoId) {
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

