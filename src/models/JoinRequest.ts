import mongoose, { Document, Schema, Types } from "mongoose";

export type JoinRequestStatus = "pending" | "approved" | "rejected" | "expired";

export interface IJoinRequest {
  fanId: Types.ObjectId; // The fan requesting to join
  hostId: Types.ObjectId; // The host of the live session
  playlistId: Types.ObjectId; // The current playlist
  roomName: string; // LiveKit room name
  status: JoinRequestStatus;
  requestedAt: Date;
  respondedAt?: Date;
  expiresAt: Date; // Request expires if not responded
  createdAt: Date;
  updatedAt: Date;
}

export interface IJoinRequestDocument extends IJoinRequest, Document {}

const JoinRequestSchema = new Schema<IJoinRequestDocument>(
  {
    fanId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    hostId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    playlistId: {
      type: Schema.Types.ObjectId,
      ref: "Playlist",
      required: true,
    },
    roomName: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "expired"],
      default: "pending",
    },
    requestedAt: {
      type: Date,
      default: Date.now,
    },
    respondedAt: {
      type: Date,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient queries
JoinRequestSchema.index({ hostId: 1, status: 1 }); // Host's pending requests
JoinRequestSchema.index({ fanId: 1, hostId: 1, playlistId: 1 }); // Check existing request
JoinRequestSchema.index({ expiresAt: 1 }); // For cleanup of expired requests

export const JoinRequest = mongoose.model<IJoinRequestDocument>("JoinRequest", JoinRequestSchema);

