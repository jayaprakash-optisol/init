import { Types } from "mongoose";
import { Video, Playlist, IPlaylistItem, IVideoDocument } from "../models";
import {
  getExpiredGracePeriodChannels,
  markAsAutoSkipped,
  updateChannelState,
  getChannelState,
} from "./channelStateService";
import { getPlaylistQueue, triggerEarlyTransition } from "../queues/playlistQueue";
import { broadcastSystemMessage } from "../realtime";

/**
 * Check for expired grace periods and auto-skip
 * This should be called periodically (e.g., every 5-10 seconds)
 */
export async function checkAndAutoSkip(): Promise<number> {
  const expiredChannels = await getExpiredGracePeriodChannels();
  let skippedCount = 0;

  for (const channel of expiredChannels) {
    try {
      await autoSkipLiveSlot(
        channel.hostId.toString(),
        channel.playlistId.toString(),
        channel.currentItemId.toString()
      );
      skippedCount++;
    } catch (error) {
      console.error(`Error auto-skipping channel ${channel.hostId}:`, error);
    }
  }

  if (skippedCount > 0) {
    console.log(`⏭️ Auto-skipped ${skippedCount} live slots due to host no-show`);
  }

  return skippedCount;
}

/**
 * Auto-skip a live slot and fill with random video(s)
 */
export async function autoSkipLiveSlot(hostId: string, playlistId: string, currentItemId: string): Promise<void> {
  // Mark as auto-skipped first to prevent duplicate processing
  await markAsAutoSkipped(hostId);

  // Get the playlist
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw new Error("Playlist not found");
  }

  // Find current item
  const currentIndex = playlist.items.findIndex((item) => item._id.toString() === currentItemId);
  if (currentIndex === -1) {
    throw new Error("Current item not found in playlist");
  }

  const skippedItem = playlist.items[currentIndex];
  const now = new Date();

  // Calculate remaining time for the skipped live slot
  const channelState = await getChannelState(hostId);
  if (!channelState) return;

  const remainingTimeSec = Math.max(0, Math.floor((channelState.endsAt.getTime() - now.getTime()) / 1000));

  console.log(`⏭️ Auto-skipping live slot for host ${hostId}. Remaining time: ${remainingTimeSec}s`);

  // Broadcast system message about auto-skip
  broadcastSystemMessage(hostId, `Live session skipped - host didn't join. Playing video instead.`);

  // Fill the remaining time with random video(s)
  await fillWithRandomVideos(hostId, playlistId, skippedItem._id.toString(), remainingTimeSec);
}

/**
 * Fill remaining time with random video(s) from the library
 */
export async function fillWithRandomVideos(
  hostId: string,
  playlistId: string,
  originalItemId: string,
  durationToFill: number
): Promise<void> {
  if (durationToFill <= 0) {
    // No time to fill, just transition to next item
    await triggerEarlyTransition(playlistId, hostId, originalItemId);
    return;
  }

  // Get random videos from the library
  const videos = await getRandomVideosForDuration(durationToFill);

  if (videos.length === 0) {
    console.warn(`No videos available to fill ${durationToFill}s. Skipping to next item.`);
    await triggerEarlyTransition(playlistId, hostId, originalItemId);
    return;
  }

  // Start playing the first fill video
  const now = new Date();
  const firstVideo = videos[0];
  const firstVideoDuration = Math.min(firstVideo.durationSec, durationToFill);
  const firstVideoEndsAt = new Date(now.getTime() + firstVideoDuration * 1000);

  // Create a temporary playlist item for the fill video
  const fillItem: IPlaylistItem = {
    _id: new Types.ObjectId(),
    order: -1, // Special order to indicate fill video
    type: "video",
    durationSec: firstVideoDuration,
    videoId: firstVideo._id,
  };

  // Update channel state to play fill video
  await updateChannelState({
    hostId,
    playlistId,
    item: fillItem,
    startedAt: now,
    endsAt: firstVideoEndsAt,
    isFillVideo: true,
    originalItemId,
  });

  console.log(`🎬 Playing fill video: ${firstVideo.title} (${firstVideoDuration}s)`);

  // Schedule remaining fill videos and transition
  let remainingDuration = durationToFill - firstVideoDuration;
  let accumulatedDelay = firstVideoDuration * 1000;

  // Schedule additional fill videos if needed
  for (let i = 1; i < videos.length && remainingDuration > 0; i++) {
    const video = videos[i];
    const videoDuration = Math.min(video.durationSec, remainingDuration);

    // Schedule this fill video
    const queue = getPlaylistQueue();
    await queue.add(
      `fill-${playlistId}-${i}`,
      {
        playlistId,
        hostId,
        itemId: `fill-${video._id.toString()}`,
        itemIndex: -i, // Negative index indicates fill video
        startedAt: new Date(now.getTime() + accumulatedDelay).toISOString(),
        endsAt: new Date(now.getTime() + accumulatedDelay + videoDuration * 1000).toISOString(),
      },
      {
        delay: accumulatedDelay,
        jobId: `fill-${playlistId}-${video._id}-${Date.now()}`,
      }
    );

    accumulatedDelay += videoDuration * 1000;
    remainingDuration -= videoDuration;
  }

  // Schedule transition to next playlist item after fill videos
  const playlist = await Playlist.findById(playlistId);
  if (playlist) {
    const originalIndex = playlist.items.findIndex((item) => item._id.toString() === originalItemId);
    const nextIndex = originalIndex + 1;

    if (nextIndex < playlist.items.length) {
      // There's a next item, schedule transition
      const queue = getPlaylistQueue();
      await queue.add(
        `transition-after-fill-${playlistId}`,
        {
          playlistId,
          hostId,
          itemId: playlist.items[nextIndex]._id.toString(),
          itemIndex: nextIndex,
          startedAt: new Date(now.getTime() + accumulatedDelay).toISOString(),
          endsAt: new Date(
            now.getTime() + accumulatedDelay + playlist.items[nextIndex].durationSec * 1000
          ).toISOString(),
        },
        {
          delay: accumulatedDelay,
          jobId: `transition-after-fill-${playlistId}-${Date.now()}`,
        }
      );
    }
  }
}

/**
 * Get random videos to fill a duration
 * Tries to get videos that fit the duration well
 */
export async function getRandomVideosForDuration(targetDuration: number): Promise<IVideoDocument[]> {
  // Get all active videos
  const allVideos = await Video.find({ isActive: true });

  if (allVideos.length === 0) {
    return [];
  }

  const selectedVideos: IVideoDocument[] = [];
  let remainingDuration = targetDuration;

  // Shuffle videos for randomness
  const shuffledVideos = shuffleArray([...allVideos]);

  // Select videos to fill the duration
  for (const video of shuffledVideos) {
    if (remainingDuration <= 0) break;

    // Prefer videos that fit within remaining duration
    // But if no perfect fit, use any video and trim it
    if (video.durationSec <= remainingDuration || selectedVideos.length === 0) {
      selectedVideos.push(video);
      remainingDuration -= video.durationSec;
    }
  }

  // If we still have unfilled time and there are more videos, add another
  if (remainingDuration > 10 && selectedVideos.length < shuffledVideos.length) {
    // Find a video we haven't used yet
    for (const video of shuffledVideos) {
      if (!selectedVideos.includes(video)) {
        selectedVideos.push(video);
        break;
      }
    }
  }

  return selectedVideos;
}

/**
 * Shuffle array (Fisher-Yates algorithm)
 */
function shuffleArray<T>(array: T[]): T[] {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

/**
 * Handle host ending live early
 * Calculates remaining time and fills with videos or transitions to next item
 */
export async function handleHostEndedLiveEarly(hostId: string): Promise<void> {
  const channelState = await getChannelState(hostId);
  if (!channelState || channelState.currentItemType !== "live") {
    return;
  }

  const playlist = await Playlist.findById(channelState.playlistId);
  if (!playlist) return;

  const now = new Date();
  const remainingTimeSec = Math.max(0, Math.floor((channelState.originalEndsAt.getTime() - now.getTime()) / 1000));

  console.log(`🛑 Host ended live early. Remaining time in slot: ${remainingTimeSec}s`);

  // Broadcast system message
  broadcastSystemMessage(hostId, `Host ended the live session.`);

  // Find next item
  const currentIndex = playlist.items.findIndex(
    (item) => item._id.toString() === channelState.currentItemId.toString()
  );
  const nextIndex = currentIndex + 1;

  if (nextIndex >= playlist.items.length) {
    // No more items, end playlist
    return;
  }

  const nextItem = playlist.items[nextIndex];

  // If there's significant remaining time and next item is a video,
  // we can just start it early (it will extend to fill time naturally)
  // If remaining time is very short, just transition immediately
  if (remainingTimeSec <= 5) {
    // Just transition to next item
    await triggerEarlyTransition(channelState.playlistId.toString(), hostId, channelState.currentItemId.toString());
  } else if (nextItem.type === "video") {
    // Start next video early - it will play for its full duration
    const endsAt = new Date(now.getTime() + nextItem.durationSec * 1000);
    await updateChannelState({
      hostId,
      playlistId: channelState.playlistId.toString(),
      item: nextItem,
      startedAt: now,
      endsAt,
    });
    console.log(`▶️ Started next video early: ${nextItem._id}`);
  } else {
    // Next item is also live - fill with random video first
    await fillWithRandomVideos(
      hostId,
      channelState.playlistId.toString(),
      channelState.currentItemId.toString(),
      remainingTimeSec
    );
  }
}
