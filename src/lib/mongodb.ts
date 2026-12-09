import mongoose from 'mongoose';
import { getDatabaseEnv } from '@/lib/env';

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  var __mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = globalThis.__mongooseCache ?? {
  conn: null,
  promise: null,
};

globalThis.__mongooseCache = cached;

export class DatabaseConnectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseConnectionError';
  }
}

export async function connectToDatabase(): Promise<typeof mongoose> {
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  const { MONGODB_URI, MONGODB_DB_NAME } = getDatabaseEnv();

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(MONGODB_URI, {
        ...(MONGODB_DB_NAME ? { dbName: MONGODB_DB_NAME } : {}),
        bufferCommands: false,
        serverSelectionTimeoutMS: 5000,
        maxPoolSize: 10,
      })
      .catch((error: unknown) => {
        cached.promise = null;
        const reason =
          error instanceof Error ? error.message : 'Unknown MongoDB connection error';
        throw new DatabaseConnectionError(
          `Failed to connect to MongoDB: ${reason}`
        );
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

export async function disconnectFromDatabase(): Promise<void> {
  if (cached.conn) {
    await mongoose.disconnect();
    cached.conn = null;
    cached.promise = null;
  }
}

export async function getDatabaseHealth(): Promise<{
  status: 'up' | 'down';
  latencyMs?: number;
  error?: string;
}> {
  const start = Date.now();
  try {
    const conn = await connectToDatabase();
    const db = conn.connection.db;
    if (!db) {
      return { status: 'down', error: 'Database handle is unavailable.' };
    }
    await db.admin().ping();
    return {
      status: 'up',
      latencyMs: Date.now() - start,
    };
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Database health check failed.';
    return {
      status: 'down',
      error: message,
    };
  }
}
