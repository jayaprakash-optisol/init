import { createServer } from 'http';
import { createApp } from './app';
import { env, validateEnv, connectDatabase, disconnectDatabase, closeRedisConnection } from './config';
import { initializeSocketIO, closeSocketIO } from './realtime';
import { initializeWorkers, shutdownWorkers } from './queues';

// Track shutdown state
let isShuttingDown = false;

/**
 * Start the server
 */
async function startServer(): Promise<void> {
  try {
    console.log('🚀 Starting Live Streaming Backend...\n');

    // Validate environment
    validateEnv();

    // Connect to MongoDB
    await connectDatabase();

    // Create Express app
    const app = createApp();

    // Create HTTP server
    const httpServer = createServer(app);

    // Initialize Socket.IO
    initializeSocketIO(httpServer);

    // Initialize BullMQ workers
    initializeWorkers();

    // Start listening
    httpServer.listen(env.port, () => {
      console.log(`
╔════════════════════════════════════════════════════════════╗
║                                                            ║
║   🎬 Live Streaming Backend Running                        ║
║                                                            ║
║   Server:    http://localhost:${env.port}                       ║
║   API:       http://localhost:${env.port}/api                   ║
║   Health:    http://localhost:${env.port}/api/health            ║
║   Socket.IO: ws://localhost:${env.port}                         ║
║                                                            ║
║   Environment: ${env.nodeEnv.padEnd(40)}║
║                                                            ║
╚════════════════════════════════════════════════════════════╝
      `);
    });

    // Graceful shutdown handlers
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));

    // Handle uncaught exceptions
    process.on('uncaughtException', (error) => {
      console.error('❌ Uncaught Exception:', error);
      gracefulShutdown('uncaughtException');
    });

    process.on('unhandledRejection', (reason) => {
      console.error('❌ Unhandled Rejection:', reason);
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

/**
 * Gracefully shutdown the server
 */
async function gracefulShutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    console.log('⏳ Shutdown already in progress...');
    return;
  }

  isShuttingDown = true;
  console.log(`\n🛑 Received ${signal}, shutting down gracefully...`);

  try {
    // Shutdown workers first
    await shutdownWorkers();

    // Close Socket.IO
    await closeSocketIO();

    // Close Redis connection
    await closeRedisConnection();

    // Disconnect from MongoDB
    await disconnectDatabase();

    console.log('✅ Graceful shutdown complete');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error during shutdown:', error);
    process.exit(1);
  }
}

// Start the server
startServer();

