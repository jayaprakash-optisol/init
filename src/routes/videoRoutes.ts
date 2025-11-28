import { Router, Request, Response } from 'express';
import { Video } from '../models';
import { authenticate, requireRole } from './middleware/auth';

const router = Router();

/**
 * POST /api/videos
 * Create a new video (Admin only)
 */
router.post(
  '/',
  authenticate,
  requireRole('admin'),
  async (req: Request, res: Response) => {
    try {
      const { title, url, durationSec } = req.body;

      if (!title || !url || !durationSec) {
        res.status(400).json({
          error: 'title, url, and durationSec are required',
        });
        return;
      }

      const video = new Video({
        title,
        url,
        durationSec,
        isActive: true,
      });

      await video.save();

      res.status(201).json(video);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create video';
      res.status(400).json({ error: message });
    }
  }
);

/**
 * GET /api/videos
 * List all active videos
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const videos = await Video.find({ isActive: true }).sort({ createdAt: -1 });
    res.json(videos);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch videos' });
  }
});

/**
 * GET /api/videos/:videoId
 * Get a video by ID
 */
router.get('/:videoId', async (req: Request, res: Response) => {
  try {
    const { videoId } = req.params;
    const video = await Video.findById(videoId);

    if (!video) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }

    res.json(video);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch video' });
  }
});

/**
 * PATCH /api/videos/:videoId
 * Update a video (Admin only)
 */
router.patch(
  '/:videoId',
  authenticate,
  requireRole('admin'),
  async (req: Request, res: Response) => {
    try {
      const { videoId } = req.params;
      const { title, url, durationSec, isActive } = req.body;

      const video = await Video.findByIdAndUpdate(
        videoId,
        {
          ...(title && { title }),
          ...(url && { url }),
          ...(durationSec && { durationSec }),
          ...(isActive !== undefined && { isActive }),
        },
        { new: true }
      );

      if (!video) {
        res.status(404).json({ error: 'Video not found' });
        return;
      }

      res.json(video);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update video';
      res.status(400).json({ error: message });
    }
  }
);

/**
 * DELETE /api/videos/:videoId
 * Soft delete a video (Admin only)
 */
router.delete(
  '/:videoId',
  authenticate,
  requireRole('admin'),
  async (req: Request, res: Response) => {
    try {
      const { videoId } = req.params;

      const video = await Video.findByIdAndUpdate(
        videoId,
        { isActive: false },
        { new: true }
      );

      if (!video) {
        res.status(404).json({ error: 'Video not found' });
        return;
      }

      res.json({ message: 'Video deleted', video });
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete video' });
    }
  }
);

export default router;

