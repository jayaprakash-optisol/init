import { Types } from "mongoose";
import { generateLiveKitToken } from "../config/livekit";
import { User, ChannelState } from "../models";
import { getCurrentPlaylistForHost, getCurrentItemInPlaylist } from "./playlistService";

export interface TokenRequest {
  userId: string;
  hostId: string; // The host's channel they want to join
}

export interface TokenResponse {
  token: string;
  roomName: string;
  wsUrl: string;
}

/**
 * Generate a LiveKit token for a host to publish their live stream
 */
export async function generateHostToken(hostId: string): Promise<TokenResponse> {
  // Verify user is a host
  const host = await User.findById(hostId);
  if (!host || host.role !== "host") {
    throw new Error("User is not a host");
  }

  // Get current playlist and verify we're in a live slot
  const playlist = await getCurrentPlaylistForHost(hostId);
  if (!playlist) {
    throw new Error("No active playlist found for this host");
  }

  const currentItem = getCurrentItemInPlaylist(playlist);
  console.log("currentItem", currentItem);
  if (!currentItem || currentItem.item.type !== "live") {
    throw new Error("Not currently in a live slot");
  }

  const roomName = currentItem.item.liveRoomName;
  if (!roomName) {
    throw new Error("Live slot does not have a room name");
  }

  // Generate token with publish permissions
  const token = await generateLiveKitToken({
    identity: `host-${hostId}`,
    roomName,
    canPublish: true,
    canSubscribe: true,
    ttl: currentItem.item.durationSec,
  });

  return {
    token,
    roomName,
    wsUrl: process.env.LIVEKIT_HOST || "ws://localhost:7880",
  };
}

/**
 * Generate a LiveKit token for a viewer to subscribe to a live stream
 */
export async function generateViewerToken(userId: string, hostId: string): Promise<TokenResponse> {
  // Verify user exists
  const user = await User.findById(userId);
  if (!user) {
    throw new Error("User not found");
  }

  // Get current channel state
  const channelState = await ChannelState.findOne({
    hostId: new Types.ObjectId(hostId),
  });

  if (!channelState) {
    throw new Error("Channel is not currently broadcasting");
  }

  if (channelState.currentItemType !== "live") {
    throw new Error("Channel is not currently in a live slot");
  }

  // Get the room name from the playlist
  const playlist = await getCurrentPlaylistForHost(hostId);
  if (!playlist) {
    throw new Error("No active playlist found");
  }

  const currentItem = getCurrentItemInPlaylist(playlist);
  if (!currentItem || currentItem.item.type !== "live") {
    throw new Error("Not currently in a live slot");
  }

  const roomName = currentItem.item.liveRoomName;
  if (!roomName) {
    throw new Error("Live slot does not have a room name");
  }

  // Calculate remaining time
  const remainingTime = Math.max(0, Math.floor((currentItem.endsAt.getTime() - Date.now()) / 1000));

  // Generate token with publish+subscribe permissions (so fans can appear on stream)
  const token = await generateLiveKitToken({
    identity: `viewer-${userId}`,
    roomName,
    canPublish: true, // Allow fans to publish their video/audio
    canSubscribe: true,
    ttl: remainingTime + 60, // Add a buffer
  });

  return {
    token,
    roomName,
    wsUrl: process.env.LIVEKIT_HOST || "ws://localhost:7880",
  };
}

/**
 * Validate if a host is allowed to be in a live slot
 */
export async function validateHostLiveSlot(hostId: string, roomName: string): Promise<boolean> {
  const playlist = await getCurrentPlaylistForHost(hostId);
  if (!playlist) {
    return false;
  }

  const currentItem = getCurrentItemInPlaylist(playlist);
  if (!currentItem || currentItem.item.type !== "live") {
    return false;
  }

  return currentItem.item.liveRoomName === roomName;
}
