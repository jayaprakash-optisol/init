# Live Streaming Platform - Application Flow Documentation

## Table of Contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [User Roles](#user-roles)
4. [Core Features](#core-features)
5. [API Reference](#api-reference)
6. [Socket.IO Events](#socketio-events)
7. [Database Models](#database-models)
8. [Flow Diagrams](#flow-diagrams)
9. [Testing Guide](#testing-guide)

---

## Overview

This is a real-time live streaming platform backend that enables:

- **Hosts** to broadcast live video sessions
- **Fans** to watch streams, chat, and join live sessions
- **Admins** to manage playlists, videos, and users

The platform uses a **playlist-based scheduling system** where each hour-long session consists of video segments and live slots that transition seamlessly.

### Tech Stack

| Component       | Technology           |
| --------------- | -------------------- |
| Runtime         | Node.js + TypeScript |
| Framework       | Express.js           |
| Database        | MongoDB (Mongoose)   |
| Real-time       | Socket.IO            |
| Video Streaming | LiveKit              |
| Job Queue       | BullMQ + Redis       |
| Authentication  | JWT                  |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         CLIENT APPS                              │
│  (Web Viewer, Host Dashboard, Fan App, Admin Panel)             │
└─────────────────────────────────────────────────────────────────┘
                    │                    │
                    │ HTTP/REST          │ WebSocket
                    ▼                    ▼
┌─────────────────────────────────────────────────────────────────┐
│                      EXPRESS SERVER                              │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐              │
│  │   Routes    │  │  Services   │  │  Socket.IO  │              │
│  │  (REST API) │  │  (Business) │  │  (Realtime) │              │
│  └─────────────┘  └─────────────┘  └─────────────┘              │
└─────────────────────────────────────────────────────────────────┘
          │                │                    │
          ▼                ▼                    ▼
┌──────────────┐  ┌──────────────┐  ┌──────────────────────────────┐
│   MongoDB    │  │    Redis     │  │         LiveKit              │
│  (Database)  │  │ (Job Queue)  │  │  (Video/Audio Streaming)     │
└──────────────┘  └──────────────┘  └──────────────────────────────┘
```

---

## User Roles

### Admin

- Create and manage videos in the library
- Create playlists and assign to hosts
- Manage users and permissions
- Full system access

### Host (Celebrity)

- Go live during scheduled live slots
- Extend live sessions (compresses remaining videos)
- End live sessions early
- Approve/reject fan join requests
- Chat with fans during live sessions
- View their follower list

### Fan

- Follow/unfollow hosts
- Watch streams (videos and live)
- Chat during live sessions
- Request to join live sessions
- Receive notifications when followed hosts go live

---

## Core Features

### 1. Playlist Management

Playlists are 1-hour scheduled sessions containing video and live segments.

```
┌─────────────────────────────────────────────────────────┐
│                    PLAYLIST (1 Hour)                     │
├─────────┬─────────┬─────────┬─────────┬─────────────────┤
│ Video 1 │  LIVE   │ Video 2 │  LIVE   │    Video 3      │
│  10min  │  15min  │  10min  │  15min  │     10min       │
└─────────┴─────────┴─────────┴─────────┴─────────────────┘
     ↑         ↑         ↑         ↑           ↑
     │         │         │         │           │
  Scheduled  Host     Scheduled  Host      Scheduled
   Video    Joins      Video    Joins       Video
```

**Rules:**

- No two consecutive live slots allowed
- Video durations auto-fetched from database
- Total duration flexible in dev mode (min 3 min), exactly 1 hour in production

### 2. Live Extension Logic

When a host is live, they can extend their session:

```
Original:  [Video 10min] [LIVE 15min] [Video 10min] [Video 10min]
                              ↓
                    Host extends +5min
                              ↓
Extended:  [Video 10min] [LIVE 20min] [Video 8min] [Video 7min]
```

- Extension compresses remaining video durations proportionally
- Maximum extension limited by time until playlist end
- Minimum 10 seconds kept per video

### 3. Auto-Skip + Fill Videos

If host doesn't join within grace period (30 seconds):

```
Live Slot Starts → Grace Period (30s) → No Host? → Auto-Skip
                                                       ↓
                                              Fill with Random Videos
                                                       ↓
                                              Continue to Next Item
```

### 4. Follower System

```
Fan ──follows──> Host
         │
         │ When Host Goes Live
         ▼
Fan receives "host-live" notification via Socket.IO
```

### 5. Fan Join Request System

```
┌─────────────────────────────────────────────────────────────────┐
│                     JOIN REQUEST FLOW                            │
└─────────────────────────────────────────────────────────────────┘

Fan                          Server                          Host
 │                              │                              │
 │──── Request to Join ────────>│                              │
 │                              │──── "join-request" ─────────>│
 │                              │                              │
 │                              │<──── Approve/Reject ─────────│
 │                              │                              │
 │<─── "join-approved" ─────────│  (includes LiveKit token)    │
 │     or "join-rejected"       │                              │
 │                              │                              │
 │───── Connect to LiveKit ─────────────────────────────────────>
 │      (if approved)           │                              │
```

**Limits:**

- Max 4 fans can join simultaneously (configurable)
- Requests expire after 60 seconds

### 6. Real-time Chat

```
┌──────────────────────────────────────┐
│            CHAT ROOM                 │
│  (Associated with Host's Channel)    │
├──────────────────────────────────────┤
│ [HOST] Welcome everyone!             │
│ [Fan1] Hi! Excited to be here        │
│ [SYSTEM] Fan2 joined the chat        │
│ [Fan2] Hello!                        │
│ [HOST] Let's get started...          │
└──────────────────────────────────────┘
```

**Features:**

- Message persistence in MongoDB
- Message types: text, system, join_request, join_approved, join_rejected
- Role-based styling (Host, Fan, Admin)
- Message deletion (soft delete)

---

## API Reference

### Authentication

| Method | Endpoint             | Description             |
| ------ | -------------------- | ----------------------- |
| POST   | `/api/auth/register` | Register new user       |
| POST   | `/api/auth/login`    | Login and get JWT token |
| GET    | `/api/auth/me`       | Get current user info   |

### Videos

| Method | Endpoint          | Description         | Auth  |
| ------ | ----------------- | ------------------- | ----- |
| POST   | `/api/videos`     | Create video        | Admin |
| GET    | `/api/videos`     | List all videos     | -     |
| GET    | `/api/videos/:id` | Get video by ID     | -     |
| PATCH  | `/api/videos/:id` | Update video        | Admin |
| DELETE | `/api/videos/:id` | Delete video (soft) | Admin |

### Playlists

| Method | Endpoint                          | Description          | Auth  |
| ------ | --------------------------------- | -------------------- | ----- |
| POST   | `/api/playlists`                  | Create playlist      | Admin |
| GET    | `/api/playlists/:id`              | Get playlist         | Auth  |
| GET    | `/api/hosts/:hostId/playlist/now` | Get current playlist | Auth  |
| PATCH  | `/api/playlists/:id/cancel`       | Cancel playlist      | Admin |

### LiveKit (Streaming)

| Method | Endpoint                  | Description         | Auth |
| ------ | ------------------------- | ------------------- | ---- |
| POST   | `/api/livekit/token`      | Get viewer token    | Auth |
| POST   | `/api/livekit/host-token` | Get host token      | Host |
| GET    | `/api/livekit/status`     | Get live status     | Host |
| POST   | `/api/livekit/extend`     | Extend live session | Host |
| POST   | `/api/livekit/end-live`   | End live early      | Host |

### Follow System

| Method | Endpoint                        | Description          | Auth |
| ------ | ------------------------------- | -------------------- | ---- |
| POST   | `/api/follow/:hostId`           | Follow a host        | Auth |
| DELETE | `/api/follow/:hostId`           | Unfollow a host      | Auth |
| GET    | `/api/follow/:hostId/status`    | Check if following   | Auth |
| GET    | `/api/follow/following`         | Get hosts you follow | Auth |
| GET    | `/api/follow/:hostId/followers` | Get host's followers | Auth |
| GET    | `/api/follow/:hostId/count`     | Get follower count   | -    |

### Join Requests

| Method | Endpoint                         | Description          | Auth |
| ------ | -------------------------------- | -------------------- | ---- |
| POST   | `/api/join-requests/:hostId`     | Request to join      | Auth |
| GET    | `/api/join-requests/pending`     | Get pending requests | Host |
| POST   | `/api/join-requests/:id/approve` | Approve request      | Host |
| POST   | `/api/join-requests/:id/reject`  | Reject request       | Host |
| GET    | `/api/join-requests/fans-count`  | Get approved count   | Host |

### Chat

| Method | Endpoint                            | Description        | Auth |
| ------ | ----------------------------------- | ------------------ | ---- |
| GET    | `/api/chat/:channelId/history`      | Get chat history   | Auth |
| DELETE | `/api/chat/:channelId/messages/:id` | Delete message     | Auth |
| GET    | `/api/chat/:channelId/online`       | Get online users   | Auth |
| GET    | `/api/chat/:channelId/activity`     | Get activity stats | Auth |

---

## Socket.IO Events

### Connection

```javascript
// Connect with authentication
const socket = io("http://localhost:3000", {
  auth: { token: "your-jwt-token" },
});
```

### Client → Server Events

| Event           | Payload               | Description           |
| --------------- | --------------------- | --------------------- |
| `join-channel`  | `hostId: string`      | Join a host's channel |
| `leave-channel` | `hostId: string`      | Leave a channel       |
| `chat-message`  | `{ content: string }` | Send chat message     |

### Server → Client Events

| Event             | Payload                              | Description                     |
| ----------------- | ------------------------------------ | ------------------------------- |
| `channel-joined`  | `{ hostId }`                         | Confirmation of join            |
| `current-item`    | `{ currentItemType, videoUrl, ... }` | Current playlist item           |
| `channel-offline` | `{ hostId }`                         | Channel went offline            |
| `chat-history`    | `{ messages[] }`                     | Recent messages on join         |
| `new-message`     | `{ message }`                        | New chat message                |
| `user-joined`     | `{ userId, displayName, role }`      | User joined chat                |
| `user-left`       | `{ userId, displayName, role }`      | User left chat                  |
| `system-message`  | `{ content, timestamp }`             | System notification             |
| `host-live`       | `{ hostId, hostName, roomName }`     | Host went live (for followers)  |
| `join-request`    | `{ requestId, fanId, fanName }`      | Fan requests to join (for host) |
| `join-approved`   | `{ token, wsUrl, roomName }`         | Request approved (for fan)      |
| `join-rejected`   | `{ message }`                        | Request rejected (for fan)      |

### Socket Rooms

| Room               | Who Joins               | Purpose                 |
| ------------------ | ----------------------- | ----------------------- |
| `user:{userId}`    | All authenticated users | Personal notifications  |
| `host:{hostId}`    | Host only               | Join requests from fans |
| `channel:{hostId}` | Viewers of host         | Playlist updates        |
| `chat:{hostId}`    | Viewers of host         | Chat messages           |

---

## Database Models

### User

```typescript
{
  email: string,
  password: string (hashed),
  role: "admin" | "host" | "fan",
  displayName?: string,
  hostProfile?: {
    bio: string,
    socialLinks: Map<string, string>
  }
}
```

### Video

```typescript
{
  title: string,
  url: string,
  durationSec: number,
  isActive: boolean
}
```

### Playlist

```typescript
{
  hostId: ObjectId,
  hourStart: Date,
  hourEnd: Date,
  status: "scheduled" | "running" | "completed" | "cancelled",
  items: [{
    order: number,
    type: "video" | "live",
    durationSec: number,
    videoId?: ObjectId,
    liveRoomName?: string
  }]
}
```

### ChannelState

```typescript
{
  hostId: ObjectId,
  playlistId: ObjectId,
  currentItemId: ObjectId,
  currentItemType: "video" | "live",
  startedAt: Date,
  endsAt: Date,
  originalEndsAt: Date,
  isHostLive: boolean,
  hostJoinedAt?: Date,
  extensionSec: number,
  maxExtensionSec: number,
  gracePeriodEndsAt?: Date,
  wasAutoSkipped: boolean,
  isFillVideo: boolean
}
```

### Follow

```typescript
{
  followerId: ObjectId,
  hostId: ObjectId,
  createdAt: Date
}
```

### JoinRequest

```typescript
{
  fanId: ObjectId,
  hostId: ObjectId,
  playlistId: ObjectId,
  roomName: string,
  status: "pending" | "approved" | "rejected" | "expired",
  requestedAt: Date,
  respondedAt?: Date,
  expiresAt: Date
}
```

### ChatMessage

```typescript
{
  channelId: ObjectId,
  playlistId?: ObjectId,
  senderId: ObjectId,
  senderRole: "admin" | "host" | "fan",
  senderName: string,
  messageType: "text" | "system" | "join_request" | "join_approved" | "join_rejected",
  content: string,
  isDeleted: boolean
}
```

---

## Flow Diagrams

### Complete Session Flow

```
                         ADMIN CREATES PLAYLIST
                                  │
                                  ▼
                    ┌─────────────────────────┐
                    │   Playlist Scheduled    │
                    │   (hourStart in future) │
                    └─────────────────────────┘
                                  │
                                  │ BullMQ schedules jobs
                                  ▼
                    ┌─────────────────────────┐
                    │   Playlist Starts       │
                    │   Status: "running"     │
                    └─────────────────────────┘
                                  │
                 ┌────────────────┼────────────────┐
                 ▼                ▼                ▼
          ┌───────────┐    ┌───────────┐    ┌───────────┐
          │  VIDEO 1  │───>│   LIVE    │───>│  VIDEO 2  │
          │  Playing  │    │   Slot    │    │  Playing  │
          └───────────┘    └───────────┘    └───────────┘
                                  │
                    ┌─────────────┼─────────────┐
                    │             │             │
                    ▼             ▼             ▼
              Host Joins    Host No-Show    Host Ends
                  │             │           Early
                  │             │             │
                  ▼             ▼             ▼
            Fans can join   Auto-skip +   Fill with
            via requests    Fill videos   video or next
                                  │
                                  ▼
                    ┌─────────────────────────┐
                    │   Playlist Completes    │
                    │   Status: "completed"   │
                    └─────────────────────────┘
```

### Viewer Experience Flow

```
┌──────────────────────────────────────────────────────────────────┐
│                        VIEWER FLOW                                │
└──────────────────────────────────────────────────────────────────┘

1. CONNECT
   │
   ├── Open viewer.html
   ├── Enter Host ID + Token
   └── Connect to Socket.IO
           │
           ▼
2. JOIN CHANNEL
   │
   ├── socket.emit("join-channel", hostId)
   ├── Receive "channel-joined" confirmation
   └── Receive "chat-history"
           │
           ▼
3. WATCH CONTENT
   │
   ├── Receive "current-item" event
   │       │
   │       ├── type: "video" → Play video from URL
   │       │
   │       └── type: "live" → Connect to LiveKit
   │                              │
   │                              ├── Get viewer token
   │                              └── Subscribe to host's video/audio
   │
   ▼
4. INTERACT
   │
   ├── Send/receive chat messages
   ├── Request to join live (if allowed)
   └── Receive notifications
           │
           ▼
5. AUTO-TRANSITION
   │
   └── When item ends → Receive new "current-item" → Repeat step 3
```

---

## Testing Guide

### Prerequisites

1. Start MongoDB:

   ```bash
   docker compose up mongodb -d
   ```

2. Start Redis:

   ```bash
   docker compose up redis -d
   ```

3. Start LiveKit (for live streaming):

   ```bash
   docker compose up livekit -d
   ```

4. Start the backend:
   ```bash
   npm run dev
   ```

### Test Files

| File                  | Purpose                                         |
| --------------------- | ----------------------------------------------- |
| `test-playlist.http`  | Complete API testing flow (VS Code REST Client) |
| `test/dashboard.html` | All-in-one web test dashboard                   |

The `dashboard.html` includes all testing functionality:

- **Auth Tab**: Register/Login as Admin, Host, or Fan
- **Viewer Tab**: Watch streams (video + live), request to join
- **Host Tab**: Go live, extend session, manage camera/mic
- **Join Requests Tab**: View and approve/reject fan requests
- **Follow Tab**: Follow/unfollow hosts, view following list
- **Chat Sidebar**: Real-time chat (always visible)

### Quick Test Flow

Open `test/dashboard.html` in your browser for all testing:

**1. Create Users (Auth Tab):**

- Register as Admin → Create videos/playlists
- Register as Host → Go live, approve join requests
- Register as Fan → Watch, chat, request to join

**2. Create Content (via `test-playlist.http` or API):**

```
POST /api/videos (as admin)
POST /api/playlists (as admin)
```

**3. Watch Stream (Viewer Tab):**

- Login as Fan
- Enter Host ID → Click "Watch"
- Video plays automatically, switches to live when scheduled

**4. Host Goes Live (Host Tab):**

- Login as Host
- Click "Get Token & Go Live" during live slot
- Your webcam stream broadcasts to all viewers

**5. Fan Joins Live:**

- Fan (Viewer Tab): Click "Request to Join"
- Host (Join Requests Tab): Click ✓ to approve
- Fan automatically connects with their webcam

**6. Chat (Sidebar):**

- Chat is always visible when connected to a channel
- Real-time messages between all participants

---

## Configuration

### Environment Variables

```env
# Server
PORT=3000
NODE_ENV=development

# Database
MONGODB_URI=mongodb://localhost:27017/live-streaming

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379

# JWT
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=7d

# LiveKit
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=devsecret123456789012345678901234
LIVEKIT_HOST=ws://localhost:7880
```

### Configurable Constants

| Constant                  | Default                   | Location                 |
| ------------------------- | ------------------------- | ------------------------ |
| `MAX_FANS_IN_LIVE`        | 4                         | `joinRequestService.ts`  |
| `JOIN_REQUEST_EXPIRY_SEC` | 60                        | `joinRequestService.ts`  |
| `HOST_GRACE_PERIOD_SEC`   | 30                        | `channelStateService.ts` |
| `MIN_PLAYLIST_DURATION`   | 180s (dev) / 3600s (prod) | `playlistService.ts`     |

---

## Error Handling

### API Errors

All API errors return JSON:

```json
{
  "error": "Error message describing what went wrong"
}
```

### Socket.IO Errors

```javascript
socket.on("error", ({ message }) => {
  console.error("Socket error:", message);
});
```

---

## Security Considerations

1. **Authentication:** All sensitive endpoints require JWT
2. **Role-based Access:** Admin, Host, Fan have different permissions
3. **Input Validation:** All inputs validated before processing
4. **Soft Deletes:** Messages and videos are soft-deleted, not removed
5. **Rate Limiting:** Consider adding for production

---

## Production Checklist

- [ ] Set `NODE_ENV=production`
- [ ] Use strong `JWT_SECRET`
- [ ] Configure proper MongoDB connection string
- [ ] Set up Redis cluster for BullMQ
- [ ] Configure LiveKit Cloud credentials
- [ ] Enable HTTPS
- [ ] Add rate limiting
- [ ] Set up monitoring and logging
- [ ] Configure CORS properly
- [ ] Set up database backups

---

## Support

For issues or questions, refer to:

- `test-playlist.http` for API examples
- Test HTML files in `test/` directory
- Server logs for debugging
