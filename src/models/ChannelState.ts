import mongoose, { Document, Schema, Types } from 'mongoose';
import type { PlaylistItemType } from './Playlist';

export interface IChannelState {
  hostId: Types.ObjectId;
  playlistId: Types.ObjectId;
  currentItemId: Types.ObjectId;
  currentItemType: PlaylistItemType;
  startedAt: Date;
  endsAt: Date;
  updatedAt: Date;
}

export interface IChannelStateDocument extends IChannelState, Document {}

const ChannelStateSchema = new Schema<IChannelStateDocument>(
  {
    hostId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    playlistId: {
      type: Schema.Types.ObjectId,
      ref: 'Playlist',
      required: true,
    },
    currentItemId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    currentItemType: {
      type: String,
      enum: ['video', 'live'],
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
  },
  {
    timestamps: { createdAt: false, updatedAt: true },
  }
);

// Index for fast lookups by hostId
ChannelStateSchema.index({ hostId: 1 });

export const ChannelState = mongoose.model<IChannelStateDocument>('ChannelState', ChannelStateSchema);

