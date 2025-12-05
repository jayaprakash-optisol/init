import { Queue, Worker, Job } from "bullmq";
import { Types } from "mongoose";
import { getRedisConnection } from "../config/redis";
import { Playlist, IPlaylistDocument, IPlaylistItem, Video } from "../models";
import { updateChannelState, clearChannelState } from "../services/channelStateService";
import { updatePlaylistStatus } from "../services/playlistService";

// Queue names
export const PLAYLIST_QUEUE = "playlist";
export const TRANSITION_QUEUE = "transition";

// Job types
export interface PlaylistItemJobData {
  playlistId: string;
  hostId: string;
  itemId: string;
  itemIndex: number;
  startedAt: string;
  endsAt: string;
}

export interface TransitionJobData {
  playlistId: string;
  hostId: string;
  currentItemId: string;
  nextItemId?: string;
}

// Create queues
let playlistQueue: Queue<PlaylistItemJobData> | null = null;
let transitionQueue: Queue<TransitionJobData> | null = null;

export function getPlaylistQueue(): Queue<PlaylistItemJobData> {
  if (!playlistQueue) {
    playlistQueue = new Queue<PlaylistItemJobData>(PLAYLIST_QUEUE, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 50,
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 1000,
        },
      },
    });
  }
  return playlistQueue;
}

export function getTransitionQueue(): Queue<TransitionJobData> {
  if (!transitionQueue) {
    transitionQueue = new Queue<TransitionJobData>(TRANSITION_QUEUE, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 50,
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 1000,
        },
      },
    });
  }
  return transitionQueue;
}

/**
 * Schedule all jobs for a playlist
 */
export async function schedulePlaylistJobs(playlist: IPlaylistDocument): Promise<void> {
  const queue = getPlaylistQueue();
  const playlistStart = new Date(playlist.hourStart);

  let accumulatedTime = 0;

  for (let i = 0; i < playlist.items.length; i++) {
    const item = playlist.items[i];
    const itemStart = new Date(playlistStart.getTime() + accumulatedTime * 1000);
    const itemEnd = new Date(itemStart.getTime() + item.durationSec * 1000);

    // Calculate delay from now
    const delay = Math.max(0, itemStart.getTime() - Date.now());

    await queue.add(
      `playlist-${playlist._id}-item-${i}`,
      {
        playlistId: playlist._id.toString(),
        hostId: playlist.hostId.toString(),
        itemId: item._id.toString(),
        itemIndex: i,
        startedAt: itemStart.toISOString(),
        endsAt: itemEnd.toISOString(),
      },
      {
        delay,
        jobId: `playlist-${playlist._id}-item-${i}`,
      }
    );

    accumulatedTime += item.durationSec;
  }

  // Schedule playlist completion job
  const completionDelay = Math.max(0, playlist.hourEnd.getTime() - Date.now());
  await queue.add(
    `playlist-${playlist._id}-complete`,
    {
      playlistId: playlist._id.toString(),
      hostId: playlist.hostId.toString(),
      itemId: "complete",
      itemIndex: -1,
      startedAt: playlist.hourEnd.toISOString(),
      endsAt: playlist.hourEnd.toISOString(),
    },
    {
      delay: completionDelay,
      jobId: `playlist-${playlist._id}-complete`,
    }
  );

  console.log(`📅 Scheduled ${playlist.items.length + 1} jobs for playlist ${playlist._id}`);
}

/**
 * Create and start the playlist worker
 */
export function createPlaylistWorker(): Worker<PlaylistItemJobData> {
  const worker = new Worker<PlaylistItemJobData>(
    PLAYLIST_QUEUE,
    async (job: Job<PlaylistItemJobData>) => {
      const { playlistId, hostId, itemId, itemIndex, startedAt, endsAt } = job.data;

      console.log(`🎬 Processing playlist job: ${job.name}`);

      // Handle playlist completion
      if (itemIndex === -1) {
        await handlePlaylistComplete(playlistId, hostId);
        return;
      }

      // Handle fill videos (negative itemIndex indicates fill video)
      if (itemIndex < -1) {
        await handleFillVideo(playlistId, hostId, itemId, startedAt, endsAt);
        return;
      }

      // Get the playlist
      const playlist = await Playlist.findById(playlistId);
      if (!playlist) {
        throw new Error(`Playlist ${playlistId} not found`);
      }

      // Update playlist status to running if first item
      if (itemIndex === 0 && playlist.status === "scheduled") {
        await updatePlaylistStatus(playlistId, "running");
      }

      // Find the item
      const item = playlist.items.find((i) => i._id.toString() === itemId);
      if (!item) {
        throw new Error(`Item ${itemId} not found in playlist ${playlistId}`);
      }

      // Update channel state
      await updateChannelState({
        hostId,
        playlistId,
        item,
        startedAt: new Date(startedAt),
        endsAt: new Date(endsAt),
      });

      console.log(`✅ Started item ${itemIndex + 1}/${playlist.items.length}: ${item.type}`);
    },
    {
      connection: getRedisConnection(),
      concurrency: 5,
    }
  );

  worker.on("completed", (job) => {
    console.log(`✅ Job ${job.id} completed`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ Job ${job?.id} failed:`, err.message);
  });

  return worker;
}

/**
 * Handle fill video jobs
 */
async function handleFillVideo(
  playlistId: string,
  hostId: string,
  itemId: string, // Format: fill-{videoId}
  startedAt: string,
  endsAt: string
): Promise<void> {
  // Extract video ID from itemId
  const videoId = itemId.replace("fill-", "");

  // Get the video
  const video = await Video.findById(videoId);
  if (!video) {
    console.error(`Fill video ${videoId} not found`);
    return;
  }

  // Create a temporary playlist item for the fill video
  const fillItem: IPlaylistItem = {
    _id: new Types.ObjectId(),
    order: -1,
    type: "video",
    durationSec: Math.floor((new Date(endsAt).getTime() - new Date(startedAt).getTime()) / 1000),
    videoId: video._id,
  };

  // Update channel state
  await updateChannelState({
    hostId,
    playlistId,
    item: fillItem,
    startedAt: new Date(startedAt),
    endsAt: new Date(endsAt),
    isFillVideo: true,
  });

  console.log(`🎬 Playing fill video: ${video.title}`);
}

/**
 * Handle playlist completion
 */
async function handlePlaylistComplete(playlistId: string, hostId: string): Promise<void> {
  await updatePlaylistStatus(playlistId, "completed");
  await clearChannelState(hostId);
  console.log(`🏁 Playlist ${playlistId} completed`);
}

/**
 * Create and start the transition worker (for early live termination)
 */
export function createTransitionWorker(): Worker<TransitionJobData> {
  const worker = new Worker<TransitionJobData>(
    TRANSITION_QUEUE,
    async (job: Job<TransitionJobData>) => {
      const { playlistId, hostId, currentItemId, nextItemId } = job.data;

      console.log(`🔄 Processing transition: ${currentItemId} -> ${nextItemId || "next"}`);

      const playlist = await Playlist.findById(playlistId);
      if (!playlist) {
        throw new Error(`Playlist ${playlistId} not found`);
      }

      // Find current item index
      const currentIndex = playlist.items.findIndex((i) => i._id.toString() === currentItemId);

      if (currentIndex === -1) {
        throw new Error(`Current item ${currentItemId} not found`);
      }

      // Check if there's a next item
      const nextIndex = nextItemId
        ? playlist.items.findIndex((i) => i._id.toString() === nextItemId)
        : currentIndex + 1;

      if (nextIndex >= playlist.items.length) {
        // Playlist is complete
        await handlePlaylistComplete(playlistId, hostId);
        return;
      }

      // Calculate timing for next item
      const now = new Date();
      const nextItem = playlist.items[nextIndex];

      // Calculate remaining time in the playlist
      let remainingDuration = nextItem.durationSec;
      for (let i = nextIndex + 1; i < playlist.items.length; i++) {
        remainingDuration += playlist.items[i].durationSec;
      }

      const endsAt = new Date(now.getTime() + nextItem.durationSec * 1000);

      // Update channel state immediately
      await updateChannelState({
        hostId,
        playlistId,
        item: nextItem,
        startedAt: now,
        endsAt,
      });

      console.log(`✅ Transitioned to item ${nextIndex + 1}/${playlist.items.length}`);
    },
    {
      connection: getRedisConnection(),
      concurrency: 5,
    }
  );

  worker.on("completed", (job) => {
    console.log(`✅ Transition ${job.id} completed`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ Transition ${job?.id} failed:`, err.message);
  });

  return worker;
}

/**
 * Add an immediate transition job (for webhook-triggered early transitions)
 */
export async function triggerEarlyTransition(playlistId: string, hostId: string, currentItemId: string): Promise<void> {
  const queue = getTransitionQueue();
  await queue.add(
    `transition-${playlistId}-${currentItemId}`,
    {
      playlistId,
      hostId,
      currentItemId,
    },
    {
      priority: 1, // High priority
    }
  );
}

/**
 * Close all queues and workers
 */
export async function closeQueues(): Promise<void> {
  if (playlistQueue) {
    await playlistQueue.close();
    playlistQueue = null;
  }
  if (transitionQueue) {
    await transitionQueue.close();
    transitionQueue = null;
  }
}
