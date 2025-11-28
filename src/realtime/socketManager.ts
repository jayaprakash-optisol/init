import { Server, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import { verifyToken } from '../services/authService';

// Socket.IO server instance
let io: Server | null = null;

// Map of hostId to Set of connected socket IDs
const channelSubscriptions = new Map<string, Set<string>>();

// Map of socket ID to user info
const socketUsers = new Map<string, { userId: string; email: string; role: string }>();

/**
 * Initialize Socket.IO server
 */
export function initializeSocketIO(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN || '*',
      methods: ['GET', 'POST'],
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
  io.on('connection', (socket: Socket) => {
    console.log(`🔌 Client connected: ${socket.id}`);

    // Handle joining a channel
    socket.on('join-channel', (hostId: string) => {
      if (!hostId) {
        socket.emit('error', { message: 'Host ID required' });
        return;
      }

      // Add socket to channel room
      const roomName = `channel:${hostId}`;
      socket.join(roomName);

      // Track subscription
      if (!channelSubscriptions.has(hostId)) {
        channelSubscriptions.set(hostId, new Set());
      }
      channelSubscriptions.get(hostId)!.add(socket.id);

      console.log(`👤 Socket ${socket.id} joined channel ${hostId}`);

      // Acknowledge join
      socket.emit('channel-joined', { hostId });
    });

    // Handle leaving a channel
    socket.on('leave-channel', (hostId: string) => {
      if (!hostId) return;

      const roomName = `channel:${hostId}`;
      socket.leave(roomName);

      // Remove from tracking
      channelSubscriptions.get(hostId)?.delete(socket.id);
      if (channelSubscriptions.get(hostId)?.size === 0) {
        channelSubscriptions.delete(hostId);
      }

      console.log(`👤 Socket ${socket.id} left channel ${hostId}`);
    });

    // Handle disconnect
    socket.on('disconnect', (reason) => {
      console.log(`🔌 Client disconnected: ${socket.id} (${reason})`);

      // Clean up subscriptions
      for (const [hostId, sockets] of channelSubscriptions.entries()) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          channelSubscriptions.delete(hostId);
        }
      }

      // Clean up user info
      socketUsers.delete(socket.id);
    });

    // Handle errors
    socket.on('error', (error) => {
      console.error(`❌ Socket error for ${socket.id}:`, error);
    });
  });

  console.log('✅ Socket.IO initialized');
  return io;
}

/**
 * Get the Socket.IO server instance
 */
export function getIO(): Server {
  if (!io) {
    throw new Error('Socket.IO not initialized');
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
    currentItemType: 'video' | 'live';
    startedAt: string;
    endsAt: string;
    videoId?: string;
    liveRoomName?: string;
  } | null
): Promise<void> {
  if (!io) {
    console.warn('Socket.IO not initialized, skipping broadcast');
    return;
  }

  const roomName = `channel:${hostId}`;
  const subscriberCount = channelSubscriptions.get(hostId)?.size || 0;

  if (data === null) {
    // Channel went offline
    io.to(roomName).emit('channel-offline', { hostId });
    console.log(`📡 Broadcast: Channel ${hostId} offline (${subscriberCount} subscribers)`);
  } else {
    // Current item updated
    io.to(roomName).emit('current-item', data);
    console.log(
      `📡 Broadcast: Channel ${hostId} current-item update (${subscriberCount} subscribers)`
    );
  }
}

/**
 * Get number of subscribers for a channel
 */
export function getChannelSubscriberCount(hostId: string): number {
  return channelSubscriptions.get(hostId)?.size || 0;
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
        console.log('🔌 Socket.IO server closed');
        resolve();
      });
    });
    io = null;
  }
}

