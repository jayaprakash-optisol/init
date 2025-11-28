import mongoose, { Document, Schema } from 'mongoose';

export type UserRole = 'admin' | 'host' | 'fan';

export interface IHostProfile {
  channelSlug: string;
}

export interface IUser {
  email: string;
  passwordHash: string;
  role: UserRole;
  hostProfile?: IHostProfile;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUserDocument extends IUser, Document {}

const HostProfileSchema = new Schema<IHostProfile>(
  {
    channelSlug: { type: String, required: true },
  },
  { _id: false }
);

const UserSchema = new Schema<IUserDocument>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: ['admin', 'host', 'fan'],
      default: 'fan',
    },
    hostProfile: {
      type: HostProfileSchema,
      required: function (this: IUserDocument) {
        return this.role === 'host';
      },
    },
  },
  {
    timestamps: true,
  }
);

// Index for faster lookups
UserSchema.index({ role: 1 });

// Sparse unique index: only applies when hostProfile.channelSlug exists
// This allows multiple null values (for non-host users) but ensures unique channel slugs
UserSchema.index({ 'hostProfile.channelSlug': 1 }, { unique: true, sparse: true });

export const User = mongoose.model<IUserDocument>('User', UserSchema);

