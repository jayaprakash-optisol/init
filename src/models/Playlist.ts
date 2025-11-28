import mongoose, { Document, Schema, Types } from "mongoose";
import { env } from "../config/env";

// Minimum playlist duration: 180 seconds (3 min) in dev, 3600 seconds (1 hour) in production
const MIN_PLAYLIST_DURATION = env.isDev ? 180 : 3600;
const REQUIRED_PLAYLIST_DURATION = env.isDev ? null : 3600; // null means no exact requirement in dev

export type PlaylistItemType = "video" | "live";
export type PlaylistStatus = "scheduled" | "running" | "completed" | "cancelled";

export interface IPlaylistItem {
  _id: Types.ObjectId;
  order: number;
  type: PlaylistItemType;
  durationSec: number;
  videoId?: Types.ObjectId;
  liveRoomName?: string;
}

export interface IPlaylist {
  hostId: Types.ObjectId;
  hourStart: Date;
  hourEnd: Date;
  items: IPlaylistItem[];
  status: PlaylistStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPlaylistDocument extends IPlaylist, Document {}

const PlaylistItemSchema = new Schema<IPlaylistItem>(
  {
    order: {
      type: Number,
      required: true,
    },
    type: {
      type: String,
      enum: ["video", "live"],
      required: true,
    },
    durationSec: {
      type: Number,
      required: true,
      min: 1,
    },
    videoId: {
      type: Schema.Types.ObjectId,
      ref: "Video",
      required: function (this: IPlaylistItem) {
        return this.type === "video";
      },
    },
    liveRoomName: {
      type: String,
      required: function (this: IPlaylistItem) {
        return this.type === "live";
      },
    },
  },
  { _id: true }
);

const PlaylistSchema = new Schema<IPlaylistDocument>(
  {
    hostId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    hourStart: {
      type: Date,
      required: true,
    },
    hourEnd: {
      type: Date,
      required: true,
    },
    items: {
      type: [PlaylistItemSchema],
      required: true,
      validate: {
        validator: function (items: IPlaylistItem[]) {
          return items.length > 0;
        },
        message: "Playlist must have at least one item",
      },
    },
    status: {
      type: String,
      enum: ["scheduled", "running", "completed", "cancelled"],
      default: "scheduled",
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient queries
PlaylistSchema.index({ hostId: 1, hourStart: 1 });
PlaylistSchema.index({ status: 1 });
PlaylistSchema.index({ hourStart: 1, hourEnd: 1 });

// Validation: Total duration check (flexible in dev mode)
PlaylistSchema.pre("save", function (next) {
  const totalDuration = this.items.reduce((sum, item) => sum + item.durationSec, 0);

  // Dev mode: just require minimum duration; Production: require exactly 1 hour
  if (REQUIRED_PLAYLIST_DURATION === null && totalDuration < MIN_PLAYLIST_DURATION) {
    const error = new Error(
      `Playlist total duration must be at least ${MIN_PLAYLIST_DURATION} seconds. Got: ${totalDuration}`
    );
    return next(error);
  }

  if (REQUIRED_PLAYLIST_DURATION !== null && totalDuration !== REQUIRED_PLAYLIST_DURATION) {
    const error = new Error(`Playlist total duration must be exactly 1 hour (3600 seconds). Got: ${totalDuration}`);
    return next(error);
  }

  // Validate no consecutive live items
  for (let i = 1; i < this.items.length; i++) {
    if (this.items[i].type === "live" && this.items[i - 1].type === "live") {
      const error = new Error("No two live items can be consecutive");
      return next(error);
    }
  }

  next();
});

export const Playlist = mongoose.model<IPlaylistDocument>("Playlist", PlaylistSchema);
