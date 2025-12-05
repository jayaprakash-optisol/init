export {
  createPlaylist,
  getPlaylistById,
  getCurrentPlaylistForHost,
  getCurrentItemInPlaylist,
  updatePlaylistStatus,
  cancelPlaylist,
  type CreatePlaylistInput,
} from './playlistService';

export {
  generateHostToken,
  generateViewerToken,
  validateHostLiveSlot,
  type TokenRequest,
  type TokenResponse,
} from './livekitService';

export {
  updateChannelState,
  getChannelState,
  getChannelStateWithDetails,
  clearChannelState,
  getAllActiveChannels,
  markHostJoined,
  extendLiveSession,
  getExpiredGracePeriodChannels,
  markAsAutoSkipped,
  HOST_GRACE_PERIOD_SEC,
  type ChannelStateUpdate,
} from './channelStateService';

export {
  register,
  login,
  verifyToken,
  getUserById,
  type LoginInput,
  type RegisterInput,
  type AuthResponse,
} from './authService';

export {
  sendMessage,
  sendSystemMessage,
  getChatHistory,
  deleteMessage,
  getRecentMessageCount,
  type SendMessageInput,
  type ChatMessageResponse,
} from './chatService';

export {
  checkAndAutoSkip,
  autoSkipLiveSlot,
  fillWithRandomVideos,
  getRandomVideosForDuration,
  handleHostEndedLiveEarly,
} from './autoSkipService';

export {
  followHost,
  unfollowHost,
  isFollowing,
  getFollowingHosts,
  getHostFollowers,
  getFollowerCount,
  getFollowerIds,
  notifyFollowersHostLive,
} from './followService';

export {
  createJoinRequest,
  getPendingRequests,
  approveJoinRequest,
  rejectJoinRequest,
  getApprovedFansCount,
  cleanupExpiredRequests,
  MAX_FANS_IN_LIVE,
  JOIN_REQUEST_EXPIRY_SEC,
} from './joinRequestService';

