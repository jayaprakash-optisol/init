import { Types } from "mongoose";
import { Follow, IFollowDocument, User } from "../models";
import { getIO } from "../realtime/socketManager";

/**
 * Follow a host
 */
export async function followHost(followerId: string, hostId: string): Promise<IFollowDocument> {
  // Validate follower exists
  const follower = await User.findById(followerId);
  if (!follower) {
    throw new Error("User not found");
  }

  // Validate host exists and is a host
  const host = await User.findById(hostId);
  if (!host) {
    throw new Error("Host not found");
  }
  if (host.role !== "host") {
    throw new Error("Can only follow hosts");
  }

  // Cannot follow yourself
  if (followerId === hostId) {
    throw new Error("Cannot follow yourself");
  }

  // Check if already following
  const existingFollow = await Follow.findOne({
    followerId: new Types.ObjectId(followerId),
    hostId: new Types.ObjectId(hostId),
  });

  if (existingFollow) {
    throw new Error("Already following this host");
  }

  // Create follow relationship
  const follow = await Follow.create({
    followerId: new Types.ObjectId(followerId),
    hostId: new Types.ObjectId(hostId),
  });

  console.log(`👥 User ${followerId} followed host ${hostId}`);

  return follow;
}

/**
 * Unfollow a host
 */
export async function unfollowHost(followerId: string, hostId: string): Promise<void> {
  const result = await Follow.deleteOne({
    followerId: new Types.ObjectId(followerId),
    hostId: new Types.ObjectId(hostId),
  });

  if (result.deletedCount === 0) {
    throw new Error("Not following this host");
  }

  console.log(`👥 User ${followerId} unfollowed host ${hostId}`);
}

/**
 * Check if user is following a host
 */
export async function isFollowing(followerId: string, hostId: string): Promise<boolean> {
  const follow = await Follow.findOne({
    followerId: new Types.ObjectId(followerId),
    hostId: new Types.ObjectId(hostId),
  });

  return !!follow;
}

/**
 * Get all hosts a user is following
 */
export async function getFollowingHosts(
  userId: string,
  options: { limit?: number; skip?: number } = {}
): Promise<{ hosts: Array<{ hostId: string; displayName: string; email: string; followedAt: Date }>; total: number }> {
  const { limit = 50, skip = 0 } = options;

  const follows = await Follow.find({ followerId: new Types.ObjectId(userId) })
    .populate("hostId", "email displayName hostProfile")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit);

  const total = await Follow.countDocuments({ followerId: new Types.ObjectId(userId) });

  const hosts = follows.map((f) => {
    const host = f.hostId as unknown as { _id: Types.ObjectId; email: string; displayName?: string };
    return {
      hostId: host._id.toString(),
      displayName: host.displayName || host.email.split("@")[0],
      email: host.email,
      followedAt: f.createdAt,
    };
  });

  return { hosts, total };
}

/**
 * Get all followers of a host
 */
export async function getHostFollowers(
  hostId: string,
  options: { limit?: number; skip?: number } = {}
): Promise<{ followers: Array<{ userId: string; displayName: string; email: string; followedAt: Date }>; total: number }> {
  const { limit = 50, skip = 0 } = options;

  const follows = await Follow.find({ hostId: new Types.ObjectId(hostId) })
    .populate("followerId", "email displayName")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit);

  const total = await Follow.countDocuments({ hostId: new Types.ObjectId(hostId) });

  const followers = follows.map((f) => {
    const user = f.followerId as unknown as { _id: Types.ObjectId; email: string; displayName?: string };
    return {
      userId: user._id.toString(),
      displayName: user.displayName || user.email.split("@")[0],
      email: user.email,
      followedAt: f.createdAt,
    };
  });

  return { followers, total };
}

/**
 * Get follower count for a host
 */
export async function getFollowerCount(hostId: string): Promise<number> {
  return Follow.countDocuments({ hostId: new Types.ObjectId(hostId) });
}

/**
 * Get all follower IDs for a host (for notifications)
 */
export async function getFollowerIds(hostId: string): Promise<string[]> {
  const follows = await Follow.find({ hostId: new Types.ObjectId(hostId) }).select("followerId");
  return follows.map((f) => f.followerId.toString());
}

/**
 * Notify followers when host goes live
 */
export async function notifyFollowersHostLive(hostId: string, roomName: string): Promise<number> {
  const followerIds = await getFollowerIds(hostId);

  if (followerIds.length === 0) {
    return 0;
  }

  const io = getIO();
  const host = await User.findById(hostId);
  const hostName = host?.displayName || host?.email?.split("@")[0] || "Host";

  // Emit notification to all followers
  // Followers should be connected to their personal notification room
  for (const followerId of followerIds) {
    io.to(`user:${followerId}`).emit("host-live", {
      hostId,
      hostName,
      roomName,
      message: `${hostName} is now live!`,
      timestamp: new Date().toISOString(),
    });
  }

  console.log(`📢 Notified ${followerIds.length} followers that host ${hostId} is live`);

  return followerIds.length;
}

