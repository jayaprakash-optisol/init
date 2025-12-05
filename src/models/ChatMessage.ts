import mongoose, { Document, Schema, Types } from "mongoose";

export type MessageType = "text" | "system" | "join_request" | "join_approved" | "join_rejected";

export interface IChatMessage {
  channelId: Types.ObjectId; // The host's channel (hostId)
  playlistId?: Types.ObjectId; // Optional: link to specific playlist/session
  senderId: Types.ObjectId;
  senderRole: "admin" | "host" | "fan";
  senderName: string;
  messageType: MessageType;
  content: string;
  metadata?: {
    targetUserId?: string; // For join requests
    [key: string]: unknown;
  };
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IChatMessageDocument extends IChatMessage, Document {}

const ChatMessageSchema = new Schema<IChatMessageDocument>(
  {
    channelId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    playlistId: {
      type: Schema.Types.ObjectId,
      ref: "Playlist",
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    senderRole: {
      type: String,
      enum: ["admin", "host", "fan"],
      required: true,
    },
    senderName: {
      type: String,
      required: true,
    },
    messageType: {
      type: String,
      enum: ["text", "system", "join_request", "join_approved", "join_rejected"],
      default: "text",
    },
    content: {
      type: String,
      required: true,
      maxlength: 1000,
    },
    metadata: {
      type: Schema.Types.Mixed,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient queries
ChatMessageSchema.index({ channelId: 1, createdAt: -1 });
ChatMessageSchema.index({ channelId: 1, playlistId: 1, createdAt: -1 });
ChatMessageSchema.index({ senderId: 1 });

export const ChatMessage = mongoose.model<IChatMessageDocument>("ChatMessage", ChatMessageSchema);
