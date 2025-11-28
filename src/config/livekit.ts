import { AccessToken, WebhookReceiver } from 'livekit-server-sdk';
import { env } from './env';

export interface TokenOptions {
  identity: string;
  roomName: string;
  canPublish: boolean;
  canSubscribe: boolean;
  ttl?: number; // Time to live in seconds
}

/**
 * Generate a LiveKit access token
 */
export function generateLiveKitToken(options: TokenOptions): string {
  const { identity, roomName, canPublish, canSubscribe, ttl = 3600 } = options;

  const token = new AccessToken(env.livekit.apiKey, env.livekit.apiSecret, {
    identity,
    ttl: `${ttl}s`,
  });

  token.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish,
    canSubscribe,
    canPublishData: canPublish,
  });

  return token.toJwt();
}

/**
 * Create a webhook receiver for LiveKit webhook verification
 */
export function createWebhookReceiver(): WebhookReceiver {
  return new WebhookReceiver(env.livekit.apiKey, env.livekit.apiSecret);
}

/**
 * LiveKit host configuration
 */
export const livekitConfig = {
  wsUrl: env.livekit.host,
  apiKey: env.livekit.apiKey,
  apiSecret: env.livekit.apiSecret,
};

