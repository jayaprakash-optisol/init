import { Server, Socket } from "socket.io";
import { Server as HttpServer } from "http";
import { verifyToken } from "../services/authService";
import { sendMessage, getChatHistory, type ChatMessageResponse } from "../services/chatService";

// Socket.IO server instance
let io: Server | null = null;

// Map of hostId to Set of connected socket IDs
const channelSubscriptions = new Map<string, Set<string>>();

// Map of socket ID to user info
const socketUsers = new Map<string, { userId: string; email: string; role: string; displayName?: string }>();

// Map of socket ID to channel they're in (for quick lookup)
const socketToChannel = new Map<string, string>();

/**
 * Initialize Socket.IO server
 */
export function initializeSocketIO(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN || "*",
      methods: ["GET", "POST"],
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Authentication middleware
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;

    if (!token) {
      // Allow anonymous connections for viewing
      return next();
    }

    try {
      const user = await verifyToken(token as string);
      if (user) {
        socket.data.user = {
          userId: user._id.toString(),
          email: user.email,
          role: user.role,
        };
        socketUsers.set(socket.id, socket.data.user);
      }
      next();
    } catch (error) {
      next();
    }
  });

  // Connection handler
  io.on("connection", (socket: Socket) => {
    console.log(`🔌 Client connected: ${socket.id}`);

    // Auto-join user's personal notification room if authenticated
    const user = socket.data.user;
    if (user) {
      // Join personal notification room
      socket.join(`user:${user.userId}`);
      console.log(`👤 User ${user.userId} joined personal room`);

      // If user is a host, also join host notification room
      if (user.role === "host") {
        socket.join(`host:${user.userId}`);
        console.log(`🎙️ Host ${user.userId} joined host room`);
      }
    }

    // Handle joining a channel
    socket.on("join-channel", async (hostId: string) => {
      if (!hostId) {
        socket.emit("error", { message: "Host ID required" });
        return;
      }

      // Add socket to channel room
      const roomName = `channel:${hostId}`;
      socket.join(roomName);

      // Also join the chat room for this channel
      const chatRoom = `chat:${hostId}`;
      socket.join(chatRoom);

      // Track subscription
      if (!channelSubscriptions.has(hostId)) {
        channelSubscriptions.set(hostId, new Set());
      }
      channelSubscriptions.get(hostId)!.add(socket.id);
      socketToChannel.set(socket.id, hostId);

      console.log(`👤 Socket ${socket.id} joined channel ${hostId}`);

      // Send recent chat history
      try {
        const messages = await getChatHistory(hostId, { limit: 50 });
        socket.emit("chat-history", { messages });
      } catch (error) {
        console.error("Error fetching chat history:", error);
      }

      // Acknowledge join
      socket.emit("channel-joined", { hostId });

      // Notify channel about new viewer
      const user = socketUsers.get(socket.id);
      if (user) {
        io?.to(chatRoom).emit("user-joined", {
          userId: user.userId,
          displayName: user.displayName || user.email.split("@")[0],
          role: user.role,
        });
      }
    });

    // Handle leaving a channel
    socket.on("leave-channel", (hostId: string) => {
      if (!hostId) return;

      const roomName = `channel:${hostId}`;
      const chatRoom = `chat:${hostId}`;
      socket.leave(roomName);
      socket.leave(chatRoom);

      // Remove from tracking
      channelSubscriptions.get(hostId)?.delete(socket.id);
      if (channelSubscriptions.get(hostId)?.size === 0) {
        channelSubscriptions.delete(hostId);
      }
      socketToChannel.delete(socket.id);

      // Notify channel about user leaving
      const user = socketUsers.get(socket.id);
      if (user) {
        io?.to(chatRoom).emit("user-left", {
          userId: user.userId,
          displayName: user.displayName || user.email.split("@")[0],
          role: user.role,
        });
      }

      console.log(`👤 Socket ${socket.id} left channel ${hostId}`);
    });

    // Handle chat messages
    socket.on("chat-message", async (data: { content: string }) => {
      const user = socketUsers.get(socket.id);
      const channelId = socketToChannel.get(socket.id);

      if (!user) {
        socket.emit("error", { message: "Authentication required to send messages" });
        return;
      }

      if (!channelId) {
        socket.emit("error", { message: "You must join a channel first" });
        return;
      }

      if (!data.content || data.content.trim().length === 0) {
        socket.emit("error", { message: "Message cannot be empty" });
        return;
      }

      try {
        const message = await sendMessage({
          channelId,
          senderId: user.userId,
          content: data.content,
        });

        // Broadcast message to all users in the chat room
        const chatRoom = `chat:${channelId}`;
        io?.to(chatRoom).emit("new-message", message);

        console.log(`💬 Chat message in channel ${channelId} from ${user.email}`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Failed to send message";
        socket.emit("error", { message: errorMessage });
      }
    });

    // Handle disconnect
    socket.on("disconnect", (reason) => {
      console.log(`🔌 Client disconnected: ${socket.id} (${reason})`);

      // Notify channel about user leaving
      const user = socketUsers.get(socket.id);
      const channelId = socketToChannel.get(socket.id);
      if (user && channelId) {
        const chatRoom = `chat:${channelId}`;
        io?.to(chatRoom).emit("user-left", {
          userId: user.userId,
          displayName: user.displayName || user.email.split("@")[0],
          role: user.role,
        });
      }

      // Clean up subscriptions
      for (const [hostId, sockets] of channelSubscriptions.entries()) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          channelSubscriptions.delete(hostId);
        }
      }

      // Clean up user info and channel mapping
      socketUsers.delete(socket.id);
      socketToChannel.delete(socket.id);
    });

    // Handle errors
    socket.on("error", (error) => {
      console.error(`❌ Socket error for ${socket.id}:`, error);
    });
  });

  console.log("✅ Socket.IO initialized");
  return io;
}

/**
 * Get the Socket.IO server instance
 */
export function getIO(): Server {
  if (!io) {
    throw new Error("Socket.IO not initialized");
  }
  return io;
}

/**
 * Broadcast channel update to all subscribers
 */
export async function broadcastChannelUpdate(
  hostId: string,
  data: {
    hostId: string;
    playlistId: string;
    currentItemId: string;
    currentItemType: "video" | "live";
    startedAt: string;
    endsAt: string;
    videoId?: string;
    videoUrl?: string;
    videoTitle?: string;
    liveRoomName?: string;
  } | null
): Promise<void> {
  if (!io) {
    console.warn("Socket.IO not initialized, skipping broadcast");
    return;
  }

  const roomName = `channel:${hostId}`;
  const subscriberCount = channelSubscriptions.get(hostId)?.size || 0;

  if (data === null) {
    // Channel went offline
    io.to(roomName).emit("channel-offline", { hostId });
    console.log(`📡 Broadcast: Channel ${hostId} offline (${subscriberCount} subscribers)`);
  } else {
    // Current item updated
    io.to(roomName).emit("current-item", data);
    console.log(`📡 Broadcast: Channel ${hostId} current-item update (${subscriberCount} subscribers)`);
  }
}

/**
 * Get number of subscribers for a channel
 */
export function getChannelSubscriberCount(hostId: string): number {
  return channelSubscriptions.get(hostId)?.size || 0;
}

/**
 * Broadcast a chat message to a channel
 */
export function broadcastChatMessage(hostId: string, message: ChatMessageResponse): void {
  if (!io) {
    console.warn("Socket.IO not initialized, skipping chat broadcast");
    return;
  }

  const chatRoom = `chat:${hostId}`;
  io.to(chatRoom).emit("new-message", message);
}

/**
 * Broadcast a system message to a channel
 */
export function broadcastSystemMessage(hostId: string, content: string, metadata?: Record<string, unknown>): void {
  if (!io) {
    console.warn("Socket.IO not initialized, skipping system broadcast");
    return;
  }

  const chatRoom = `chat:${hostId}`;
  io.to(chatRoom).emit("system-message", {
    type: "system",
    content,
    metadata,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Get online users in a channel
 */
export function getChannelOnlineUsers(hostId: string): Array<{ userId: string; displayName: string; role: string }> {
  const socketIds = channelSubscriptions.get(hostId);
  if (!socketIds) return [];

  const users: Array<{ userId: string; displayName: string; role: string }> = [];
  for (const socketId of socketIds) {
    const user = socketUsers.get(socketId);
    if (user) {
      users.push({
        userId: user.userId,
        displayName: user.displayName || user.email.split("@")[0],
        role: user.role,
      });
    }
  }
  return users;
}

/**
 * Get all active channels with subscriber counts
 */
export function getActiveChannels(): Array<{ hostId: string; subscriberCount: number }> {
  return Array.from(channelSubscriptions.entries()).map(([hostId, sockets]) => ({
    hostId,
    subscriberCount: sockets.size,
  }));
}

/**
 * Close Socket.IO server
 */
export async function closeSocketIO(): Promise<void> {
  if (io) {
    await new Promise<void>((resolve) => {
      io!.close(() => {
        console.log("🔌 Socket.IO server closed");
        resolve();
      });
    });
    io = null;
  }
}
