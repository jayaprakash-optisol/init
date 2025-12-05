# API Reference

Base URL: `http://localhost:3000/api`

## Authentication

All authenticated endpoints require:
```
Authorization: Bearer <jwt-token>
```

---

## Auth Endpoints

### Register User
```http
POST /auth/register
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "password123",
  "role": "fan",  // "admin" | "host" | "fan"
  "displayName": "John Doe"
}
```

**Response:**
```json
{
  "token": "jwt-token",
  "user": {
    "id": "userId",
    "email": "user@example.com",
    "role": "fan",
    "displayName": "John Doe"
  }
}
```

### Login
```http
POST /auth/login
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "password123"
}
```

### Get Current User
```http
GET /auth/me
Authorization: Bearer <token>
```

---

## Video Endpoints

### Create Video (Admin)
```http
POST /videos
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "title": "Sample Video",
  "url": "https://example.com/video.mp4",
  "durationSec": 300
}
```

### List Videos
```http
GET /videos
```

### Get Video
```http
GET /videos/:videoId
```

### Update Video (Admin)
```http
PATCH /videos/:videoId
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "title": "Updated Title"
}
```

### Delete Video (Admin)
```http
DELETE /videos/:videoId
Authorization: Bearer <admin-token>
```

---

## Playlist Endpoints

### Create Playlist (Admin)
```http
POST /playlists
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "hostId": "hostUserId",
  "hourStart": "2025-01-15T14:00:00.000Z",
  "items": [
    {
      "order": 1,
      "type": "video",
      "durationSec": 60,
      "videoId": "videoId"
    },
    {
      "order": 2,
      "type": "live",
      "durationSec": 120,
      "liveRoomName": "my-live-room"
    },
    {
      "order": 3,
      "type": "video",
      "durationSec": 60,
      "videoId": "videoId"
    }
  ]
}
```

**Note:** Video durations are automatically fetched from the database.

### Get Playlist
```http
GET /playlists/:playlistId
Authorization: Bearer <token>
```

### Get Current Playlist for Host
```http
GET /hosts/:hostId/playlist/now
Authorization: Bearer <token>
```

### Cancel Playlist (Admin)
```http
PATCH /playlists/:playlistId/cancel
Authorization: Bearer <admin-token>
```

---

## LiveKit Endpoints

### Get Viewer Token
```http
POST /livekit/token
Authorization: Bearer <token>
Content-Type: application/json

{
  "hostId": "hostUserId"
}
```

**Response:**
```json
{
  "token": "livekit-jwt-token",
  "roomName": "room-name",
  "wsUrl": "ws://localhost:7880"
}
```

### Get Host Token (Host Only)
```http
POST /livekit/host-token
Authorization: Bearer <host-token>
```

### Get Live Status (Host Only)
```http
GET /livekit/status
Authorization: Bearer <host-token>
```

**Response:**
```json
{
  "isLive": true,
  "isHostJoined": true,
  "currentItemType": "live",
  "startedAt": "2025-01-15T14:01:00.000Z",
  "endsAt": "2025-01-15T14:03:00.000Z",
  "originalEndsAt": "2025-01-15T14:03:00.000Z",
  "extensionSec": 0,
  "maxExtensionSec": 300,
  "gracePeriodEndsAt": "2025-01-15T14:01:30.000Z",
  "gracePeriodSec": 30
}
```

### Extend Live Session (Host Only)
```http
POST /livekit/extend
Authorization: Bearer <host-token>
Content-Type: application/json

{
  "extensionSec": 60
}
```

**Response:**
```json
{
  "success": true,
  "newEndsAt": "2025-01-15T14:04:00.000Z",
  "totalExtension": 60,
  "maxExtensionRemaining": 240,
  "compressedVideos": 2
}
```

### End Live Early (Host Only)
```http
POST /livekit/end-live
Authorization: Bearer <host-token>
```

---

## Follow Endpoints

### Follow Host
```http
POST /follow/:hostId
Authorization: Bearer <token>
```

### Unfollow Host
```http
DELETE /follow/:hostId
Authorization: Bearer <token>
```

### Check Follow Status
```http
GET /follow/:hostId/status
Authorization: Bearer <token>
```

**Response:**
```json
{
  "isFollowing": true
}
```

### Get Following (Hosts You Follow)
```http
GET /follow/following?limit=50&skip=0
Authorization: Bearer <token>
```

**Response:**
```json
{
  "hosts": [
    {
      "hostId": "hostId",
      "displayName": "Host Name",
      "email": "host@example.com",
      "followedAt": "2025-01-15T10:00:00.000Z"
    }
  ],
  "total": 10
}
```

### Get Host's Followers
```http
GET /follow/:hostId/followers?limit=50&skip=0
Authorization: Bearer <token>
```

### Get Follower Count
```http
GET /follow/:hostId/count
```

**Response:**
```json
{
  "hostId": "hostId",
  "followerCount": 1250
}
```

---

## Join Request Endpoints

### Request to Join Live (Fan)
```http
POST /join-requests/:hostId
Authorization: Bearer <token>
```

**Response:**
```json
{
  "success": true,
  "message": "Join request sent",
  "request": {
    "id": "requestId",
    "status": "pending",
    "expiresAt": "2025-01-15T14:02:00.000Z"
  }
}
```

### Get Pending Requests (Host Only)
```http
GET /join-requests/pending
Authorization: Bearer <host-token>
```

**Response:**
```json
{
  "requests": [
    {
      "id": "requestId",
      "fanId": "fanUserId",
      "fanName": "Fan Name",
      "fanEmail": "fan@example.com",
      "requestedAt": "2025-01-15T14:01:00.000Z",
      "expiresAt": "2025-01-15T14:02:00.000Z"
    }
  ],
  "count": 1,
  "maxFans": 4
}
```

### Approve Request (Host Only)
```http
POST /join-requests/:requestId/approve
Authorization: Bearer <host-token>
```

**Response:**
```json
{
  "success": true,
  "message": "Request approved",
  "request": {
    "id": "requestId",
    "fanId": "fanUserId",
    "fanName": "Fan Name",
    "status": "approved"
  },
  "fanToken": "livekit-token-for-fan",
  "wsUrl": "ws://localhost:7880"
}
```

### Reject Request (Host Only)
```http
POST /join-requests/:requestId/reject
Authorization: Bearer <host-token>
```

### Get Approved Fans Count (Host Only)
```http
GET /join-requests/fans-count
Authorization: Bearer <host-token>
```

**Response:**
```json
{
  "approvedFans": 2,
  "maxFans": 4,
  "slotsAvailable": 2
}
```

---

## Chat Endpoints

### Get Chat History
```http
GET /chat/:channelId/history?limit=50&before=2025-01-15T14:00:00.000Z
Authorization: Bearer <token>
```

**Response:**
```json
{
  "channelId": "hostId",
  "messages": [
    {
      "id": "messageId",
      "channelId": "hostId",
      "senderId": "userId",
      "senderRole": "fan",
      "senderName": "Fan Name",
      "messageType": "text",
      "content": "Hello everyone!",
      "createdAt": "2025-01-15T14:00:30.000Z"
    }
  ],
  "count": 50,
  "hasMore": true
}
```

### Delete Message
```http
DELETE /chat/:channelId/messages/:messageId
Authorization: Bearer <token>
```

### Get Online Users
```http
GET /chat/:channelId/online
Authorization: Bearer <token>
```

**Response:**
```json
{
  "channelId": "hostId",
  "users": [
    {
      "userId": "userId",
      "displayName": "User Name",
      "role": "fan"
    }
  ],
  "count": 15
}
```

### Get Channel Activity
```http
GET /chat/:channelId/activity?minutes=5
Authorization: Bearer <token>
```

**Response:**
```json
{
  "channelId": "hostId",
  "messageCount": 45,
  "onlineCount": 15,
  "periodMinutes": 5
}
```

---

## Error Responses

All errors return:
```json
{
  "error": "Error message"
}
```

### Common Status Codes

| Code | Meaning |
|------|---------|
| 200 | Success |
| 201 | Created |
| 400 | Bad Request |
| 401 | Unauthorized |
| 403 | Forbidden |
| 404 | Not Found |
| 500 | Server Error |

---

## Rate Limits

No rate limits in development. Configure for production.

---

## Pagination

Endpoints that return lists support:
- `limit`: Number of items (default: 50, max: 100)
- `skip`: Number of items to skip (for pagination)
- `before`: ISO date string (for cursor-based pagination)

