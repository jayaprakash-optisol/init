# Live Streaming Backend

A TV-style social media live streaming backend built with Node.js, TypeScript, Express, BullMQ, LiveKit, and Socket.IO.

## 📚 Documentation

- **[Full App Flow Documentation](docs/APP_FLOW.md)** - Complete system documentation
- **[API Reference](docs/API_REFERENCE.md)** - Detailed API documentation
- **[Test Requests](test-playlist.http)** - VS Code REST Client examples

## Features

### Core
- 🎬 **Hourly Playlists**: Schedule playlists with VOD and LIVE slots
- 🔄 **Automatic Transitions**: Backend automatically switches between VOD → LIVE → VOD
- ⏰ **Job Scheduling**: BullMQ for reliable playlist execution
- 🎥 **Live Streaming**: LiveKit integration for real-time video
- 📡 **Real-time Updates**: Socket.IO for instant channel state broadcasts
- 🔐 **Authentication**: JWT-based auth with role support (admin, host, fan)

### Advanced
- ⏱️ **Live Extension**: Hosts can extend live sessions (auto-compresses remaining videos)
- ⏭️ **Auto-Skip**: Automatically skips live slots if host doesn't join (30s grace period)
- 🎬 **Fill Videos**: Fills skipped live time with random videos from library
- 👥 **Follow System**: Fans can follow hosts and get notifications when they go live
- 🙋 **Join Requests**: Fans can request to join live (max 4 fans, host approves/rejects)
- 💬 **Real-time Chat**: Chat during live sessions with message persistence
- 🔔 **Notifications**: Socket.IO notifications for host-live, join-approved/rejected

## Tech Stack

- **Runtime**: Node.js 18+
- **Language**: TypeScript
- **Framework**: Express
- **Database**: MongoDB with Mongoose
- **Queue**: BullMQ with Redis
- **Streaming**: LiveKit
- **Real-time**: Socket.IO

## Prerequisites

- Node.js 18+
- MongoDB (local or cloud)
- Redis
- LiveKit Server (for live streaming features)

## Environment Variables

Create a `.env` file in the backend directory:

```env
# Server
PORT=3000
NODE_ENV=development

# MongoDB
# Option 1: Full connection string with authentication
MONGODB_URI=mongodb://local:admin123@localhost:27017/live-streaming?authSource=admin

# Option 2: Individual components (used if MONGODB_URI not set)
# MONGODB_USERNAME=local
# MONGODB_PASSWORD=admin123
# MONGODB_HOST=localhost
# MONGODB_PORT=27017
# MONGODB_DATABASE=live-streaming

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379

# JWT
JWT_SECRET=your-super-secret-jwt-key-change-in-production
JWT_EXPIRES_IN=7d

# LiveKit (use these values with docker-compose)
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=devsecret123456789012345678901234
LIVEKIT_HOST=ws://localhost:7880

# Webhook
LIVEKIT_WEBHOOK_SECRET=devsecret123456789012345678901234

# CORS
CORS_ORIGIN=http://localhost:3001
```

## Installation

```bash
# Navigate to backend directory
cd backend

# Install dependencies
npm install

# Start development server
npm run dev
```

## Scripts

| Script          | Description                              |
| --------------- | ---------------------------------------- |
| `npm run dev`   | Start development server with hot reload |
| `npm run build` | Build TypeScript to JavaScript           |
| `npm start`     | Run production build                     |
| `npm run lint`  | Run ESLint                               |

## Project Structure

```
backend/
├── src/
│   ├── config/           # Configuration modules
│   │   ├── env.ts        # Environment variables
│   │   ├── database.ts   # MongoDB connection
│   │   ├── redis.ts      # Redis connection
│   │   └── livekit.ts    # LiveKit config
│   ├── models/           # Mongoose models
│   │   ├── User.ts       # User model
│   │   ├── Video.ts      # Video model
│   │   ├── Playlist.ts   # Playlist model
│   │   ├── ChannelState.ts # Channel state model
│   │   ├── ChatMessage.ts  # Chat message model
│   │   ├── Follow.ts     # Follow relationship model
│   │   └── JoinRequest.ts  # Join request model
│   ├── services/         # Business logic
│   │   ├── authService.ts
│   │   ├── playlistService.ts
│   │   ├── livekitService.ts
│   │   ├── channelStateService.ts
│   │   ├── chatService.ts
│   │   ├── followService.ts
│   │   ├── joinRequestService.ts
│   │   └── autoSkipService.ts
│   ├── queues/           # BullMQ queues & workers
│   │   ├── playlistQueue.ts
│   │   └── index.ts
│   ├── routes/           # Express routes
│   │   ├── authRoutes.ts
│   │   ├── playlistRoutes.ts
│   │   ├── livekitRoutes.ts
│   │   ├── videoRoutes.ts
│   │   ├── chatRoutes.ts
│   │   ├── followRoutes.ts
│   │   └── joinRequestRoutes.ts
│   ├── realtime/         # Socket.IO
│   │   └── socketManager.ts
│   ├── app.ts            # Express app setup
│   └── server.ts         # Server entry point
├── docs/                 # Documentation
│   ├── APP_FLOW.md       # Complete app flow documentation
│   └── API_REFERENCE.md  # API reference
├── test/                 # Test files
│   └── dashboard.html    # All-in-one test dashboard
├── test-playlist.http    # VS Code REST Client tests
├── package.json
├── tsconfig.json
└── README.md
```

## API Endpoints

### Authentication

| Method | Endpoint             | Description           |
| ------ | -------------------- | --------------------- |
| POST   | `/api/auth/register` | Register a new user   |
| POST   | `/api/auth/login`    | Login user            |
| GET    | `/api/auth/me`       | Get current user info |

### Playlists

| Method | Endpoint                          | Description                   |
| ------ | --------------------------------- | ----------------------------- |
| POST   | `/api/playlists`                  | Create playlist (Admin)       |
| GET    | `/api/playlists/:id`              | Get playlist by ID            |
| DELETE | `/api/playlists/:id`              | Cancel playlist (Admin)       |
| GET    | `/api/hosts/:hostId/playlist/now` | Get current playlist for host |

### Videos

| Method | Endpoint          | Description          |
| ------ | ----------------- | -------------------- |
| POST   | `/api/videos`     | Create video (Admin) |
| GET    | `/api/videos`     | List all videos      |
| GET    | `/api/videos/:id` | Get video by ID      |
| PATCH  | `/api/videos/:id` | Update video (Admin) |
| DELETE | `/api/videos/:id` | Delete video (Admin) |

### LiveKit

| Method | Endpoint                  | Description              |
| ------ | ------------------------- | ------------------------ |
| POST   | `/api/livekit/token`      | Get viewer/host token    |
| POST   | `/api/livekit/host-token` | Get host publish token   |
| POST   | `/api/livekit/webhook`    | LiveKit webhook endpoint |

## Socket.IO Events

### Client → Server

| Event           | Payload          | Description          |
| --------------- | ---------------- | -------------------- |
| `join-channel`  | `hostId: string` | Join a channel room  |
| `leave-channel` | `hostId: string` | Leave a channel room |

### Server → Client

| Event             | Payload        | Description                   |
| ----------------- | -------------- | ----------------------------- |
| `current-item`    | `ChannelState` | Current item update           |
| `channel-offline` | `{ hostId }`   | Channel went offline          |
| `channel-joined`  | `{ hostId }`   | Joined channel acknowledgment |

## Usage Examples

### Register a Host

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "host@example.com",
    "password": "password123",
    "role": "host",
    "channelSlug": "my-channel"
  }'
```

### Create a Video

```bash
curl -X POST http://localhost:3000/api/videos \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin-token>" \
  -d '{
    "title": "Intro Video",
    "url": "https://example.com/video.mp4",
    "durationSec": 1800
  }'
```

### Create a Playlist

```bash
curl -X POST http://localhost:3000/api/playlists \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin-token>" \
  -d '{
    "hostId": "<host-user-id>",
    "hourStart": "2024-01-15T14:00:00Z",
    "items": [
      {
        "order": 1,
        "type": "video",
        "durationSec": 1800,
        "videoId": "<video-id>"
      },
      {
        "order": 2,
        "type": "live",
        "durationSec": 1200,
        "liveRoomName": "host-live-session-1"
      },
      {
        "order": 3,
        "type": "video",
        "durationSec": 600,
        "videoId": "<video-id>"
      }
    ]
  }'
```

### Connect with Socket.IO

```javascript
import { io } from "socket.io-client";

const socket = io("http://localhost:3000", {
  auth: { token: "your-jwt-token" },
});

// Join a channel
socket.emit("join-channel", hostId);

// Listen for updates
socket.on("current-item", (data) => {
  console.log("Current item:", data);
  // data.currentItemType === 'video' | 'live'
  // data.videoUrl (for VOD)
  // data.liveRoomName (for live)
});

socket.on("channel-offline", ({ hostId }) => {
  console.log("Channel offline:", hostId);
});
```

## Business Rules

1. **Playlist Duration**: Must equal exactly 1 hour (3600 seconds) in production. In dev mode, minimum is 180 seconds (3 min).
2. **Consecutive Live Items**: No two live items can be consecutive
3. **Live Items**: Must have a `liveRoomName`
4. **Video Items**: Must reference an active video
5. **Host Tokens**: Only available during active live slots
6. **Viewer Tokens**: Only available when channel is broadcasting

## Development with Docker

Use `docker-compose.yaml` to run MongoDB, Redis, and LiveKit:

```bash
# Start all services (MongoDB, Redis, LiveKit)
docker-compose up -d

# Start the backend
npm run dev
```

## Quick Testing with Dashboard

For rapid testing of all features:

1. **Start services:**

   ```bash
   docker-compose up -d
   npm run dev
   ```

2. **Open the Test Dashboard:**
   
   Open `test/dashboard.html` in your browser

3. **Create test data:**

   - **Auth Tab**: Register as Admin, Host, and Fan (3 users)
   - Use `test-playlist.http` to create videos and playlists

4. **Test as Viewer:**

   - Login as Fan → Viewer Tab
   - Enter Host ID → Click "Watch"
   - Video plays, transitions to live automatically

5. **Test as Host:**

   - Login as Host → Host Tab
   - Click "Get Token & Go Live" during live slot
   - Approve fan join requests in Join Requests Tab

6. **Test Join Requests:**

   - Fan: Request to join (Viewer Tab)
   - Host: Approve request (Join Requests Tab)
   - Fan automatically connects with webcam

7. **Chat is always available** in the sidebar when connected!

## License

MIT
