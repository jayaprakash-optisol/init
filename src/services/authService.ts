import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User, IUserDocument, UserRole } from '../models';
import { env } from '../config';

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  email: string;
  password: string;
  role: UserRole;
  channelSlug?: string; // Required for hosts
}

export interface AuthResponse {
  user: {
    id: string;
    email: string;
    role: UserRole;
    hostProfile?: { channelSlug: string };
  };
  token: string;
}

/**
 * Generate JWT token for a user
 */
function generateToken(user: IUserDocument): string {
  return jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
    },
    env.jwt.secret,
    { expiresIn: env.jwt.expiresIn }
  );
}

/**
 * Hash a password
 */
async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

/**
 * Verify a password against a hash
 */
async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/**
 * Register a new user
 */
export async function register(input: RegisterInput): Promise<AuthResponse> {
  const { email, password, role, channelSlug } = input;

  // Check if email already exists
  const existingUser = await User.findOne({ email: email.toLowerCase() });
  if (existingUser) {
    throw new Error('Email already registered');
  }

  // Validate host requires channelSlug
  if (role === 'host' && !channelSlug) {
    throw new Error('Hosts must provide a channel slug');
  }

  // Check channel slug uniqueness for hosts
  if (role === 'host' && channelSlug) {
    const existingChannel = await User.findOne({
      'hostProfile.channelSlug': channelSlug,
    });
    if (existingChannel) {
      throw new Error('Channel slug already taken');
    }
  }

  // Create user
  const passwordHash = await hashPassword(password);
  const user = new User({
    email: email.toLowerCase(),
    passwordHash,
    role,
    hostProfile: role === 'host' ? { channelSlug } : undefined,
  });

  await user.save();

  const token = generateToken(user);

  return {
    user: {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      hostProfile: user.hostProfile,
    },
    token,
  };
}

/**
 * Login a user
 */
export async function login(input: LoginInput): Promise<AuthResponse> {
  const { email, password } = input;

  // Find user by email
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    throw new Error('Invalid email or password');
  }

  // Verify password
  const isValid = await verifyPassword(password, user.passwordHash);
  if (!isValid) {
    throw new Error('Invalid email or password');
  }

  const token = generateToken(user);

  return {
    user: {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      hostProfile: user.hostProfile,
    },
    token,
  };
}

/**
 * Verify JWT token and return user
 */
export async function verifyToken(token: string): Promise<IUserDocument | null> {
  try {
    const decoded = jwt.verify(token, env.jwt.secret) as { id: string };
    return User.findById(decoded.id);
  } catch {
    return null;
  }
}

/**
 * Get user by ID
 */
export async function getUserById(userId: string): Promise<IUserDocument | null> {
  return User.findById(userId);
}

