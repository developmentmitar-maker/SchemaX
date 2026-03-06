import { NextRequest, NextResponse } from "next/server";

interface RateLimitEntry {
  count: number;
  resetTime: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

const CLEANUP_INTERVAL = 60000;
let lastCleanup = Date.now();

function cleanup() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;
  lastCleanup = now;

  for (const [key, entry] of rateLimitStore.entries()) {
    if (now > entry.resetTime) {
      rateLimitStore.delete(key);
    }
  }
}

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  message?: string;
  keyGenerator?: (request: NextRequest) => string;
  skipSuccessfulRequests?: boolean;
  skipFailedRequests?: boolean;
  headers?: boolean;
}

const defaultConfig: RateLimitConfig = {
  windowMs: 15 * 60 * 1000,
  maxRequests: 100,
  message: "Too many requests, please try again later.",
  headers: true,
};

export function rateLimit(config: Partial<RateLimitConfig> = {}) {
  const options = { ...defaultConfig, ...config };

  return async function rateLimitMiddleware(
    request: NextRequest
  ): Promise<NextResponse | null> {
    cleanup();

    const key = options.keyGenerator
      ? options.keyGenerator(request)
      : getClientIp(request);

    const now = Date.now();
    let entry = rateLimitStore.get(key);

    if (!entry || now > entry.resetTime) {
      entry = {
        count: 0,
        resetTime: now + options.windowMs,
      };
      rateLimitStore.set(key, entry);
    }

    entry.count++;

    if (entry.count > options.maxRequests) {
      const retryAfter = Math.ceil((entry.resetTime - now) / 1000);

      const response = NextResponse.json(
        {
          error: options.message,
          retryAfter,
        },
        { status: 429 }
      );

      if (options.headers) {
        response.headers.set("Retry-After", String(retryAfter));
        response.headers.set("X-RateLimit-Limit", String(options.maxRequests));
        response.headers.set("X-RateLimit-Remaining", "0");
        response.headers.set("X-RateLimit-Reset", String(Math.ceil(entry.resetTime / 1000)));
      }

      return response;
    }

    return null;
  };
}

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  const realIp = request.headers.get("x-real-ip");
  if (realIp) {
    return realIp;
  }
  return "unknown";
}

export const apiRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  maxRequests: 100,
});

export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: "Too many authentication attempts. Please try again later.",
});

export const uploadRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 20,
  message: "Upload limit exceeded. Please try again later.",
});

export const searchRateLimit = rateLimit({
  windowMs: 60 * 1000,
  maxRequests: 30,
  message: "Too many search requests. Please slow down.",
});
