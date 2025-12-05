import mongoose, { Document, Schema, Types } from "mongoose";
import type { PlaylistItemType } from "./Playlist";

export interface IChannelState {
  hostId: Types.ObjectId;
  playlistId: Types.ObjectId;
  currentItemId: Types.ObjectId;
  currentItemType: PlaylistItemType;
  startedAt: Date;
  endsAt: Date;
  originalEndsAt: Date; // Original end time before any extensions
  updatedAt: Date;

  // Live extension tracking
  isHostLive: boolean; // Has host actually joined the live slot?
  hostJoinedAt?: Date; // When host joined
  extensionSec: number; // Total seconds extended
  maxExtensionSec: number; // Maximum allowed extension (to not exceed hourEnd)

  // Auto-skip tracking
  gracePeriodEndsAt?: Date; // When grace period expires for host to join
  wasAutoSkipped: boolean; // Was this item auto-skipped?

  // Fill video tracking (when live is skipped)
  isFillVideo: boolean; // Is current item a fill video?
  originalItemId?: Types.ObjectId; // Original skipped item ID
}

export interface IChannelStateDocument extends IChannelState, Document {}

const ChannelStateSchema = new Schema<IChannelStateDocument>(
  {
    hostId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    playlistId: {
      type: Schema.Types.ObjectId,
      ref: "Playlist",
      required: true,
    },
    currentItemId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    currentItemType: {
      type: String,
      enum: ["video", "live"],
      required: true,
    },
    startedAt: {
      type: Date,
      required: true,
    },
    endsAt: {
      type: Date,
      required: true,
    },
    originalEndsAt: {
      type: Date,
      required: true,
    },

    // Live extension tracking
    isHostLive: {
      type: Boolean,
      default: false,
    },
    hostJoinedAt: {
      type: Date,
    },
    extensionSec: {
      type: Number,
      default: 0,
    },
    maxExtensionSec: {
      type: Number,
      default: 0,
    },

    // Auto-skip tracking
    gracePeriodEndsAt: {
      type: Date,
    },
    wasAutoSkipped: {
      type: Boolean,
      default: false,
    },

    // Fill video tracking
    isFillVideo: {
      type: Boolean,
      default: false,
    },
    originalItemId: {
      type: Schema.Types.ObjectId,
    },
  },
  {
    timestamps: { createdAt: false, updatedAt: true },
  }
);

// Index for fast lookups by hostId
ChannelStateSchema.index({ hostId: 1 });

export const ChannelState = mongoose.model<IChannelStateDocument>("ChannelState", ChannelStateSchema);
