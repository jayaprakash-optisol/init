import { Router } from 'express';
import authRoutes from './authRoutes';
import playlistRoutes from './playlistRoutes';
import livekitRoutes from './livekitRoutes';
import videoRoutes from './videoRoutes';
import chatRoutes from './chatRoutes';
import followRoutes from './followRoutes';
import joinRequestRoutes from './joinRequestRoutes';

const router = Router();

// Health check
router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// Mount routes
router.use('/auth', authRoutes);
router.use('/playlists', playlistRoutes);
router.use('/livekit', livekitRoutes);
router.use('/videos', videoRoutes);
router.use('/chat', chatRoutes);
router.use('/follow', followRoutes);
router.use('/join-requests', joinRequestRoutes);

// Additional playlist route for current host playlist
// This duplicates the route under playlists but provides a cleaner API
router.get('/hosts/:hostId/playlist/now', (req, res, next) => {
  // Forward to playlist routes handler
  req.url = `/hosts/${req.params.hostId}/now`;
  playlistRoutes(req, res, next);
});

export default router;

