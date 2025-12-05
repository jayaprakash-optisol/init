import { Types } from "mongoose";
import { ChatMessage, IChatMessageDocument, MessageType } from "../models/ChatMessage";
import { User } from "../models/User";
import { ChannelState } from "../models/ChannelState";

export interface SendMessageInput {
  channelId: string; // hostId
  senderId: string;
  content: string;
  messageType?: MessageType;
  metadata?: Record<string, unknown>;
}

export interface ChatMessageResponse {
  id: string;
  channelId: string;
  senderId: string;
  senderRole: string;
  senderName: string;
  messageType: MessageType;
  content: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

/**
 * Send a chat message to a channel
 */
export async function sendMessage(input: SendMessageInput): Promise<ChatMessageResponse> {
  const { channelId, senderId, content, messageType = "text", metadata } = input;

  // Validate channel exists and is live
  const channelState = await ChannelState.findOne({
    hostId: new Types.ObjectId(channelId),
  });

  if (!channelState) {
    throw new Error("Channel is not currently active");
  }

  // Get sender info
  const sender = await User.findById(senderId);
  if (!sender) {
    throw new Error("Sender not found");
  }

  // Validate content
  if (!content || content.trim().length === 0) {
    throw new Error("Message content cannot be empty");
  }

  if (content.length > 1000) {
    throw new Error("Message content exceeds maximum length (1000 characters)");
  }

  // Create message
  const message = await ChatMessage.create({
    channelId: new Types.ObjectId(channelId),
    playlistId: channelState.playlistId,
    senderId: new Types.ObjectId(senderId),
    senderRole: sender.role,
    senderName: sender.displayName || sender.email.split("@")[0],
    messageType,
    content: content.trim(),
    metadata,
  });

  return formatMessageResponse(message);
}

/**
 * Send a system message (for events like user joined, live started, etc.)
 */
export async function sendSystemMessage(
  channelId: string,
  content: string,
  metadata?: Record<string, unknown>
): Promise<ChatMessageResponse> {
  // Get channel state
  const channelState = await ChannelState.findOne({
    hostId: new Types.ObjectId(channelId),
  });

  // Get host info for system message sender
  const host = await User.findById(channelId);
  if (!host) {
    throw new Error("Host not found");
  }

  const message = await ChatMessage.create({
    channelId: new Types.ObjectId(channelId),
    playlistId: channelState?.playlistId,
    senderId: new Types.ObjectId(channelId), // System messages attributed to host
    senderRole: "host",
    senderName: "System",
    messageType: "system",
    content,
    metadata,
  });

  return formatMessageResponse(message);
}

/**
 * Get chat history for a channel
 */
export async function getChatHistory(
  channelId: string,
  options: {
    limit?: number;
    before?: Date;
    playlistId?: string;
  } = {}
): Promise<ChatMessageResponse[]> {
  const { limit = 50, before, playlistId } = options;

  const query: Record<string, unknown> = {
    channelId: new Types.ObjectId(channelId),
    isDeleted: false,
  };

  if (before) {
    query.createdAt = { $lt: before };
  }

  if (playlistId) {
    query.playlistId = new Types.ObjectId(playlistId);
  }

  const messages = await ChatMessage.find(query).sort({ createdAt: -1 }).limit(limit).lean();

  // Return in chronological order
  return messages.reverse().map(formatMessageResponse);
}

/**
 * Delete a message (soft delete)
 */
export async function deleteMessage(messageId: string, userId: string, userRole: string): Promise<void> {
  const message = await ChatMessage.findById(messageId);

  if (!message) {
    throw new Error("Message not found");
  }

  // Only allow deletion by sender, host, or admin
  const canDelete =
    message.senderId.toString() === userId ||
    userRole === "admin" ||
    (userRole === "host" && message.channelId.toString() === userId);

  if (!canDelete) {
    throw new Error("Not authorized to delete this message");
  }

  message.isDeleted = true;
  await message.save();
}

/**
 * Get recent messages count for a channel (for activity indicator)
 */
export async function getRecentMessageCount(channelId: string, sinceMinutes: number = 5): Promise<number> {
  const since = new Date(Date.now() - sinceMinutes * 60 * 1000);

  return ChatMessage.countDocuments({
    channelId: new Types.ObjectId(channelId),
    createdAt: { $gte: since },
    isDeleted: false,
    messageType: "text",
  });
}

/**
 * Format message for API response
 */
function formatMessageResponse(message: IChatMessageDocument | Record<string, unknown>): ChatMessageResponse {
  const msg = message as IChatMessageDocument;
  return {
    id: msg._id?.toString() || (message as Record<string, unknown>)._id?.toString(),
    channelId: msg.channelId?.toString(),
    senderId: msg.senderId?.toString(),
    senderRole: msg.senderRole,
    senderName: msg.senderName,
    messageType: msg.messageType,
    content: msg.content,
    metadata: msg.metadata as Record<string, unknown> | undefined,
    createdAt: msg.createdAt,
  };
}
