import { Types } from "mongoose";
import { JoinRequest, IJoinRequestDocument, User, ChannelState } from "../models";
import { getIO } from "../realtime/socketManager";
import { generateLiveKitToken } from "../config/livekit";

// Maximum fans that can join a live session (excluding host)
export const MAX_FANS_IN_LIVE = 4;

// Join request expiration time (in seconds)
export const JOIN_REQUEST_EXPIRY_SEC = 60;

/**
 * Create a join request from a fan
 */
export async function createJoinRequest(fanId: string, hostId: string): Promise<IJoinRequestDocument> {
  // Validate fan exists
  const fan = await User.findById(fanId);
  if (!fan) {
    throw new Error("User not found");
  }

  // Validate host is currently live
  const channelState = await ChannelState.findOne({
    hostId: new Types.ObjectId(hostId),
    currentItemType: "live",
    isHostLive: true,
  });

  if (!channelState) {
    throw new Error("Host is not currently live");
  }

  // Check for existing pending request
  const existingRequest = await JoinRequest.findOne({
    fanId: new Types.ObjectId(fanId),
    hostId: new Types.ObjectId(hostId),
    playlistId: channelState.playlistId,
    status: "pending",
  });

  if (existingRequest) {
    throw new Error("You already have a pending request");
  }

  // Check if already approved in this session
  const approvedRequest = await JoinRequest.findOne({
    fanId: new Types.ObjectId(fanId),
    hostId: new Types.ObjectId(hostId),
    playlistId: channelState.playlistId,
    status: "approved",
  });

  if (approvedRequest) {
    throw new Error("You are already approved to join this session");
  }

  // Check current fan count (get approved requests count)
  const approvedCount = await JoinRequest.countDocuments({
    hostId: new Types.ObjectId(hostId),
    playlistId: channelState.playlistId,
    status: "approved",
  });

  if (approvedCount >= MAX_FANS_IN_LIVE) {
    throw new Error(`Maximum ${MAX_FANS_IN_LIVE} fans can join. Session is full.`);
  }

  // Get room name from channel state
  const playlist = await import("../models").then((m) =>
    m.Playlist.findById(channelState.playlistId)
  );
  const currentItem = playlist?.items.find(
    (item) => item._id.toString() === channelState.currentItemId.toString()
  );
  const roomName = currentItem?.liveRoomName || `live-${hostId}`;

  // Create the request
  const expiresAt = new Date(Date.now() + JOIN_REQUEST_EXPIRY_SEC * 1000);

  const joinRequest = await JoinRequest.create({
    fanId: new Types.ObjectId(fanId),
    hostId: new Types.ObjectId(hostId),
    playlistId: channelState.playlistId,
    roomName,
    status: "pending",
    requestedAt: new Date(),
    expiresAt,
  });

  // Notify host about the new request
  const io = getIO();
  io.to(`host:${hostId}`).emit("join-request", {
    requestId: joinRequest._id.toString(),
    fanId,
    fanName: fan.displayName || fan.email.split("@")[0],
    requestedAt: joinRequest.requestedAt,
    expiresAt: joinRequest.expiresAt,
  });

  console.log(`🙋 Fan ${fanId} requested to join host ${hostId}'s live`);

  return joinRequest;
}

/**
 * Get pending join requests for a host
 */
export async function getPendingRequests(hostId: string): Promise<IJoinRequestDocument[]> {
  // Get current channel state
  const channelState = await ChannelState.findOne({
    hostId: new Types.ObjectId(hostId),
  });

  if (!channelState) {
    return [];
  }

  // Update expired requests
  await JoinRequest.updateMany(
    {
      hostId: new Types.ObjectId(hostId),
      playlistId: channelState.playlistId,
      status: "pending",
      expiresAt: { $lt: new Date() },
    },
    { status: "expired" }
  );

  // Get pending requests
  const requests = await JoinRequest.find({
    hostId: new Types.ObjectId(hostId),
    playlistId: channelState.playlistId,
    status: "pending",
  })
    .populate("fanId", "email displayName")
    .sort({ requestedAt: 1 });

  return requests;
}

/**
 * Approve a join request
 */
export async function approveJoinRequest(
  requestId: string,
  hostId: string
): Promise<{ request: IJoinRequestDocument; token: string; wsUrl: string }> {
  const request = await JoinRequest.findById(requestId).populate("fanId", "email displayName");

  if (!request) {
    throw new Error("Request not found");
  }

  if (request.hostId.toString() !== hostId) {
    throw new Error("Not authorized to approve this request");
  }

  if (request.status !== "pending") {
    throw new Error(`Request is already ${request.status}`);
  }

  // Check if request expired
  if (request.expiresAt < new Date()) {
    request.status = "expired";
    await request.save();
    throw new Error("Request has expired");
  }

  // Check current fan count
  const approvedCount = await JoinRequest.countDocuments({
    hostId: new Types.ObjectId(hostId),
    playlistId: request.playlistId,
    status: "approved",
  });

  if (approvedCount >= MAX_FANS_IN_LIVE) {
    throw new Error(`Maximum ${MAX_FANS_IN_LIVE} fans already in session`);
  }

  // Approve the request
  request.status = "approved";
  request.respondedAt = new Date();
  await request.save();

  // Generate LiveKit token for the fan
  const token = await generateLiveKitToken({
    identity: `fan-${request.fanId._id.toString()}`,
    roomName: request.roomName,
    canPublish: true,
    canSubscribe: true,
    ttl: 3600, // 1 hour
  });

  const wsUrl = process.env.LIVEKIT_HOST || "ws://localhost:7880";

  // Notify the fan
  const io = getIO();
  const fan = request.fanId as unknown as { _id: Types.ObjectId; email: string; displayName?: string };
  
  io.to(`user:${fan._id.toString()}`).emit("join-approved", {
    requestId: request._id.toString(),
    hostId,
    roomName: request.roomName,
    token,
    wsUrl,
    message: "Your request to join has been approved!",
  });

  console.log(`✅ Host ${hostId} approved fan ${fan._id} to join live`);

  return { request, token, wsUrl };
}

/**
 * Reject a join request
 */
export async function rejectJoinRequest(requestId: string, hostId: string): Promise<IJoinRequestDocument> {
  const request = await JoinRequest.findById(requestId).populate("fanId", "email displayName");

  if (!request) {
    throw new Error("Request not found");
  }

  if (request.hostId.toString() !== hostId) {
    throw new Error("Not authorized to reject this request");
  }

  if (request.status !== "pending") {
    throw new Error(`Request is already ${request.status}`);
  }

  // Reject the request
  request.status = "rejected";
  request.respondedAt = new Date();
  await request.save();

  // Notify the fan
  const io = getIO();
  const fan = request.fanId as unknown as { _id: Types.ObjectId };
  
  io.to(`user:${fan._id.toString()}`).emit("join-rejected", {
    requestId: request._id.toString(),
    hostId,
    message: "Your request to join was declined",
  });

  console.log(`❌ Host ${hostId} rejected fan ${fan._id}'s request`);

  return request;
}

/**
 * Get approved fans count for current session
 */
export async function getApprovedFansCount(hostId: string): Promise<number> {
  const channelState = await ChannelState.findOne({
    hostId: new Types.ObjectId(hostId),
  });

  if (!channelState) {
    return 0;
  }

  return JoinRequest.countDocuments({
    hostId: new Types.ObjectId(hostId),
    playlistId: channelState.playlistId,
    status: "approved",
  });
}

/**
 * Clean up expired requests
 */
export async function cleanupExpiredRequests(): Promise<number> {
  const result = await JoinRequest.updateMany(
    {
      status: "pending",
      expiresAt: { $lt: new Date() },
    },
    { status: "expired" }
  );

  if (result.modifiedCount > 0) {
    console.log(`🧹 Cleaned up ${result.modifiedCount} expired join requests`);
  }

  return result.modifiedCount;
}

