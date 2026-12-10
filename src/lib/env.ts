import { z } from 'zod';

export class EnvConfigError extends Error {
  public readonly missingOrInvalidKeys: string[];

  constructor(message: string, missingOrInvalidKeys: string[]) {
    super(message);
    this.name = 'EnvConfigError';
    this.missingOrInvalidKeys = missingOrInvalidKeys;
  }
}

const mongoUriSchema = z
  .string({ error: 'MONGODB_URI is required.' })
  .trim()
  .min(1, 'MONGODB_URI cannot be empty.')
  .refine(
    (val) => val.startsWith('mongodb://') || val.startsWith('mongodb+srv://'),
    'MONGODB_URI must start with mongodb:// or mongodb+srv://'
  );

const mongoDbNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(63)
  .refine(
    (val) => !/[\/\\. "$*<>:|?]/.test(val),
    'MONGODB_DB_NAME contains invalid MongoDB database name characters.'
  )
  .optional();

const geminiApiKeySchema = z
  .string({ error: 'GEMINI_API_KEY is required.' })
  .trim()
  .min(1, 'GEMINI_API_KEY cannot be empty.');

const geminiModelSchema = z
  .string({ error: 'GEMINI_MODEL is required and must not be hardcoded.' })
  .trim()
  .min(1, 'GEMINI_MODEL cannot be empty.');

const demoTokenSchema = z
  .string({ error: 'DEMO_ACCESS_TOKEN is required.' })
  .trim()
  .min(8, 'DEMO_ACCESS_TOKEN must be at least 8 characters long.');

const financialToleranceSchema = z
  .string()
  .trim()
  .optional()
  .default('0.01')
  .refine((val) => {
    const num = Number(val);
    return Number.isFinite(num) && num >= 0 && num <= 1;
  }, 'FINANCIAL_TOLERANCE_GBP must be a valid non-negative number <= 1.');

const geminiTimeoutSchema = z.coerce
  .number()
  .int()
  .min(1000)
  .max(120000)
  .optional()
  .default(55000);

const rateLimitMaxSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(10000)
  .optional()
  .default(60);

const rateLimitWindowSchema = z.coerce
  .number()
  .int()
  .min(1000)
  .max(3600000)
  .optional()
  .default(60000);

const publicDemoModeSchema = z
  .enum(['true', 'false'])
  .optional()
  .default('false')
  .transform((val) => val === 'true');

const publicDemoBaselineIdsSchema = z
  .string()
  .optional()
  .default('')
  .transform((raw) =>
    raw
      .split(',')
      .map((item) => item.trim())
      .filter((item) => /^[a-f0-9]{24}$/i.test(item))
  );

const publicUploadRateLimitMaxSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(1000)
  .optional()
  .default(10);

const publicUploadRateLimitWindowSchema = z.coerce
  .number()
  .int()
  .min(1000)
  .max(3600000)
  .optional()
  .default(600000);

const envSchema = z.object({
  MONGODB_URI: mongoUriSchema,
  MONGODB_DB_NAME: mongoDbNameSchema,
  GEMINI_API_KEY: geminiApiKeySchema,
  GEMINI_MODEL: geminiModelSchema,
  DEMO_ACCESS_TOKEN: demoTokenSchema,
  PUBLIC_DEMO_MODE: publicDemoModeSchema,
  FINANCIAL_TOLERANCE_GBP: financialToleranceSchema,
  GEMINI_TIMEOUT_MS: geminiTimeoutSchema,
  RATE_LIMIT_MAX_REQUESTS: rateLimitMaxSchema,
  RATE_LIMIT_WINDOW_MS: rateLimitWindowSchema,
  PUBLIC_UPLOAD_RATE_LIMIT_MAX: publicUploadRateLimitMaxSchema,
  PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS: publicUploadRateLimitWindowSchema,
});

export type AppEnv = z.infer<typeof envSchema>;

function parseOrThrow<T extends z.ZodTypeAny>(
  schema: T,
  raw: unknown
): z.infer<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const keys = Array.from(
      new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'ENV')))
    );
    const details = parsed.error.issues
      .map((issue) => `${String(issue.path[0] ?? 'ENV')}: ${issue.message}`)
      .join('; ');
    throw new EnvConfigError(
      `Invalid environment configuration (${details}). Check .env against .env.example.`,
      keys
    );
  }
  return parsed.data;
}

export function getEnv(): AppEnv {
  return parseOrThrow(envSchema, {
    MONGODB_URI: process.env.MONGODB_URI,
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME?.trim() || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    DEMO_ACCESS_TOKEN: process.env.DEMO_ACCESS_TOKEN,
    PUBLIC_DEMO_MODE:
      process.env.PUBLIC_DEMO_MODE?.trim().toLowerCase() || undefined,
    FINANCIAL_TOLERANCE_GBP: process.env.FINANCIAL_TOLERANCE_GBP || undefined,
    GEMINI_TIMEOUT_MS: process.env.GEMINI_TIMEOUT_MS || undefined,
    RATE_LIMIT_MAX_REQUESTS: process.env.RATE_LIMIT_MAX_REQUESTS || undefined,
    RATE_LIMIT_WINDOW_MS: process.env.RATE_LIMIT_WINDOW_MS || undefined,
    PUBLIC_UPLOAD_RATE_LIMIT_MAX:
      process.env.PUBLIC_UPLOAD_RATE_LIMIT_MAX || undefined,
    PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS:
      process.env.PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS || undefined,
  });
}

export function getDatabaseEnv(): {
  MONGODB_URI: string;
  MONGODB_DB_NAME?: string;
} {
  return parseOrThrow(
    z.object({
      MONGODB_URI: mongoUriSchema,
      MONGODB_DB_NAME: mongoDbNameSchema,
    }),
    {
      MONGODB_URI: process.env.MONGODB_URI,
      MONGODB_DB_NAME: process.env.MONGODB_DB_NAME?.trim() || undefined,
    }
  );
}

export function getGeminiEnv(): {
  GEMINI_API_KEY: string;
  GEMINI_MODEL: string;
  GEMINI_TIMEOUT_MS: number;
} {
  return parseOrThrow(
    z.object({
      GEMINI_API_KEY: geminiApiKeySchema,
      GEMINI_MODEL: geminiModelSchema,
      GEMINI_TIMEOUT_MS: geminiTimeoutSchema,
    }),
    {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GEMINI_MODEL: process.env.GEMINI_MODEL,
      GEMINI_TIMEOUT_MS: process.env.GEMINI_TIMEOUT_MS || undefined,
    }
  );
}

export function getAuthEnv(): { DEMO_ACCESS_TOKEN: string } {
  return parseOrThrow(z.object({ DEMO_ACCESS_TOKEN: demoTokenSchema }), {
    DEMO_ACCESS_TOKEN: process.env.DEMO_ACCESS_TOKEN,
  });
}

export function getRateLimitEnv(): {
  RATE_LIMIT_MAX_REQUESTS: number;
  RATE_LIMIT_WINDOW_MS: number;
} {
  return parseOrThrow(
    z.object({
      RATE_LIMIT_MAX_REQUESTS: rateLimitMaxSchema,
      RATE_LIMIT_WINDOW_MS: rateLimitWindowSchema,
    }),
    {
      RATE_LIMIT_MAX_REQUESTS: process.env.RATE_LIMIT_MAX_REQUESTS || undefined,
      RATE_LIMIT_WINDOW_MS: process.env.RATE_LIMIT_WINDOW_MS || undefined,
    }
  );
}

export function getPublicUploadRateLimitEnv(): {
  PUBLIC_UPLOAD_RATE_LIMIT_MAX: number;
  PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS: number;
} {
  return parseOrThrow(
    z.object({
      PUBLIC_UPLOAD_RATE_LIMIT_MAX: publicUploadRateLimitMaxSchema,
      PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS: publicUploadRateLimitWindowSchema,
    }),
    {
      PUBLIC_UPLOAD_RATE_LIMIT_MAX:
        process.env.PUBLIC_UPLOAD_RATE_LIMIT_MAX || undefined,
      PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS:
        process.env.PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS || undefined,
    }
  );
}

export function getPublicDemoModeEnv(): { PUBLIC_DEMO_MODE: boolean } {
  return parseOrThrow(z.object({ PUBLIC_DEMO_MODE: publicDemoModeSchema }), {
    PUBLIC_DEMO_MODE:
      process.env.PUBLIC_DEMO_MODE?.trim().toLowerCase() || undefined,
  });
}

export function getPublicDemoBaselineIds(): string[] {
  return parseOrThrow(
    z.object({ PUBLIC_DEMO_BASELINE_IDS: publicDemoBaselineIdsSchema }),
    {
      PUBLIC_DEMO_BASELINE_IDS: process.env.PUBLIC_DEMO_BASELINE_IDS,
    }
  ).PUBLIC_DEMO_BASELINE_IDS;
}

export function getEnvHealthStatus(): {
  configured: boolean;
  missingOrInvalidKeys: string[];
  geminiModelConfigured: boolean;
} {
  try {
    const env = getEnv();
    return {
      configured: true,
      missingOrInvalidKeys: [],
      geminiModelConfigured: env.GEMINI_MODEL.length > 0,
    };
  } catch (err) {
    if (err instanceof EnvConfigError) {
      return {
        configured: false,
        missingOrInvalidKeys: err.missingOrInvalidKeys,
        geminiModelConfigured: Boolean(process.env.GEMINI_MODEL?.trim()),
      };
    }
    return {
      configured: false,
      missingOrInvalidKeys: ['UNKNOWN'],
      geminiModelConfigured: false,
    };
  }
}
