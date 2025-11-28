import mongoose, { Document, Schema } from 'mongoose';

export interface IVideo {
  title: string;
  url: string;
  durationSec: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IVideoDocument extends IVideo, Document {}

const VideoSchema = new Schema<IVideoDocument>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    url: {
      type: String,
      required: true,
    },
    durationSec: {
      type: Number,
      required: true,
      min: 1,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// Index for active videos lookup
VideoSchema.index({ isActive: 1 });

export const Video = mongoose.model<IVideoDocument>('Video', VideoSchema);

