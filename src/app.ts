import express, { Express, Request, Response, NextFunction } from "express";
import cors from "cors";
import routes from "./routes";

/**
 * Create and configure Express application
 */
export function createApp(): Express {
  const app = express();

  // CORS configuration
  const isDev = process.env.NODE_ENV !== "production";

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (like mobile apps, curl, Postman, local HTML files)
        if (!origin) return callback(null, true);

        // In development, allow all origins
        if (isDev) return callback(null, true);

        // In production, check against allowed origins
        const allowedOrigins = (process.env.CORS_ORIGIN || "").split(",").map((o) => o.trim());
        if (allowedOrigins.includes(origin)) {
          return callback(null, true);
        }

        callback(new Error("Not allowed by CORS"));
      },
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      credentials: true,
    })
  );

  // Body parsing middleware
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: true }));

  // Request logging in development
  if (process.env.NODE_ENV !== "production") {
    app.use((req: Request, res: Response, next: NextFunction) => {
      console.log(`${req.method} ${req.path}`);
      next();
    });
  }

  // Mount API routes
  app.use("/api", routes);

  // Root route
  app.get("/", (req: Request, res: Response) => {
    res.json({
      name: "Live Streaming Backend",
      version: "1.0.0",
      docs: "/api/health",
    });
  });

  // 404 handler
  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: "Not Found",
      path: req.path,
    });
  });

  // Global error handler
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    console.error("❌ Unhandled error:", err);

    res.status(500).json({
      error: process.env.NODE_ENV === "production" ? "Internal Server Error" : err.message,
    });
  });

  return app;
}
