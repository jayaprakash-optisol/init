import mongoose, { Document, Schema, Types } from "mongoose";

export interface IFollow {
  followerId: Types.ObjectId; // The user who follows (fan)
  hostId: Types.ObjectId; // The host being followed
  createdAt: Date;
}

export interface IFollowDocument extends IFollow, Document {}

const FollowSchema = new Schema<IFollowDocument>(
  {
    followerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    hostId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Compound index to ensure unique follow relationship
FollowSchema.index({ followerId: 1, hostId: 1 }, { unique: true });

// Index for fast lookups
FollowSchema.index({ hostId: 1 }); // Get all followers of a host
FollowSchema.index({ followerId: 1 }); // Get all hosts a user follows

export const Follow = mongoose.model<IFollowDocument>("Follow", FollowSchema);

