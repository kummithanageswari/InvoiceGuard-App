import { GoogleGenAI, type Model } from '@google/genai';
import { getGeminiEnv } from '@/lib/env';

export class GeminiConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeminiConfigurationError';
  }
}

export interface GeminiModelVerification {
  model: string;
  verified: boolean;
  supportsGenerateContent: boolean;
  supportsDocumentInput: boolean;
  supportsStructuredOutput: boolean;
  reason?: string;
}

const UNSUPPORTED_MODEL_PATTERNS = [
  /embedding/i,
  /imagen/i,
  /veo/i,
  /lyria/i,
  /-tts\b/i,
  /transcribe/i,
  /\baqa\b/i,
  /virtual-try-on/i,
  /image-segmentation/i,
];

let cachedClientKey: string | null = null;
let cachedClient: GoogleGenAI | null = null;
const verifiedModelCache = new Map<string, GeminiModelVerification>();

export function getGeminiClient(): GoogleGenAI {
  const { GEMINI_API_KEY } = getGeminiEnv();
  if (!cachedClient || cachedClientKey !== GEMINI_API_KEY) {
    cachedClient = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
    cachedClientKey = GEMINI_API_KEY;
  }
  return cachedClient;
}

export function resetGeminiCaches(): void {
  cachedClientKey = null;
  cachedClient = null;
  verifiedModelCache.clear();
}

export function evaluateModelMetadata(
  configuredModel: string,
  modelInfo: Model
): GeminiModelVerification {
  const actions = modelInfo.supportedActions ?? [];
  const supportsGenerateContent =
    actions.length === 0 || actions.includes('generateContent');

  const isNonMultimodalOrSpecialized = UNSUPPORTED_MODEL_PATTERNS.some((pattern) =>
    pattern.test(configuredModel) || pattern.test(modelInfo.name ?? '')
  );

  if (!supportsGenerateContent) {
    return {
      model: configuredModel,
      verified: false,
      supportsGenerateContent: false,
      supportsDocumentInput: false,
      supportsStructuredOutput: false,
      reason: `Configured GEMINI_MODEL "${configuredModel}" does not advertise generateContent support.`,
    };
  }

  if (isNonMultimodalOrSpecialized) {
    return {
      model: configuredModel,
      verified: false,
      supportsGenerateContent,
      supportsDocumentInput: false,
      supportsStructuredOutput: false,
      reason: `Configured GEMINI_MODEL "${configuredModel}" is not a multimodal document-to-JSON model.`,
    };
  }

  return {
    model: configuredModel,
    verified: true,
    supportsGenerateContent: true,
    supportsDocumentInput: true,
    supportsStructuredOutput: true,
  };
}

export async function verifyConfiguredGeminiModel(
  client: GoogleGenAI = getGeminiClient(),
  forceRefresh = false
): Promise<GeminiModelVerification> {
  const { GEMINI_MODEL } = getGeminiEnv();

  if (!forceRefresh) {
    const cached = verifiedModelCache.get(GEMINI_MODEL);
    if (cached) {
      return cached;
    }
  }

  for (const pattern of UNSUPPORTED_MODEL_PATTERNS) {
    if (pattern.test(GEMINI_MODEL)) {
      throw new GeminiConfigurationError(
        `Configured GEMINI_MODEL "${GEMINI_MODEL}" does not support multimodal document input and structured JSON output.`
      );
    }
  }

  let modelInfo: Model;
  try {
    modelInfo = await client.models.get({ model: GEMINI_MODEL });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Unable to query Gemini model metadata.';
    throw new GeminiConfigurationError(
      `Failed to verify configured GEMINI_MODEL "${GEMINI_MODEL}": ${message}`
    );
  }

  const verification = evaluateModelMetadata(GEMINI_MODEL, modelInfo);
  if (!verification.verified) {
    throw new GeminiConfigurationError(
      verification.reason ??
        `Configured GEMINI_MODEL "${GEMINI_MODEL}" failed capability verification.`
    );
  }

  verifiedModelCache.set(GEMINI_MODEL, verification);
  return verification;
}
