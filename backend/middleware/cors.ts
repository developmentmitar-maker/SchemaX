import { NextRequest, NextResponse } from "next/server";

export interface CorsConfig {
  allowedOrigins: string[];
  allowedMethods: string[];
  allowedHeaders: string[];
  exposedHeaders: string[];
  maxAge: number;
  credentials: boolean;
}

const defaultCorsConfig: CorsConfig = {
  allowedOrigins: (process.env.CORS_ORIGINS || "http://localhost:3000").split(","),
  allowedMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "X-API-Key"],
  exposedHeaders: ["X-Total-Count", "X-Page", "X-Per-Page", "X-RateLimit-Limit", "X-RateLimit-Remaining"],
  maxAge: 86400,
  credentials: true,
};

export function corsMiddleware(config: Partial<CorsConfig> = {}) {
  const options = { ...defaultCorsConfig, ...config };

  return function handleCors(request: NextRequest): NextResponse | null {
    const origin = request.headers.get("origin");

    const isAllowed =
      options.allowedOrigins.includes("*") ||
      (origin && options.allowedOrigins.includes(origin));

    if (request.method === "OPTIONS") {
      const response = new NextResponse(null, { status: 204 });

      if (isAllowed && origin) {
        response.headers.set("Access-Control-Allow-Origin", origin);
      }

      response.headers.set("Access-Control-Allow-Methods", options.allowedMethods.join(", "));
      response.headers.set("Access-Control-Allow-Headers", options.allowedHeaders.join(", "));
      response.headers.set("Access-Control-Expose-Headers", options.exposedHeaders.join(", "));
      response.headers.set("Access-Control-Max-Age", String(options.maxAge));

      if (options.credentials) {
        response.headers.set("Access-Control-Allow-Credentials", "true");
      }

      return response;
    }

    return null;
  };
}

export function applyCorsHeaders(response: NextResponse, request: NextRequest, config: Partial<CorsConfig> = {}): NextResponse {
  const options = { ...defaultCorsConfig, ...config };
  const origin = request.headers.get("origin");

  const isAllowed =
    options.allowedOrigins.includes("*") ||
    (origin && options.allowedOrigins.includes(origin));

  if (isAllowed && origin) {
    response.headers.set("Access-Control-Allow-Origin", origin);
  }

  if (options.credentials) {
    response.headers.set("Access-Control-Allow-Credentials", "true");
  }

  response.headers.set("Access-Control-Expose-Headers", options.exposedHeaders.join(", "));

  return response;
}
