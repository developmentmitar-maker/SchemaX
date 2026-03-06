import { NextRequest, NextResponse } from "next/server";

export interface RequestLogger {
  method: string;
  url: string;
  status: number;
  duration: number;
  ip: string;
  userAgent: string;
  timestamp: string;
}

export function loggingMiddleware() {
  return async function logRequest(
    request: NextRequest,
    handler: () => Promise<NextResponse>
  ): Promise<NextResponse> {
    const startTime = Date.now();
    const requestId = generateRequestId();

    const logEntry: Partial<RequestLogger> = {
      method: request.method,
      url: request.nextUrl.pathname,
      ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
      timestamp: new Date().toISOString(),
    };

    console.log(`[${requestId}] --> ${logEntry.method} ${logEntry.url}`);

    try {
      const response = await handler();
      const duration = Date.now() - startTime;

      logEntry.status = response.status;
      logEntry.duration = duration;

      const logLevel = response.status >= 500 ? "error" : response.status >= 400 ? "warn" : "info";
      const logFn = logLevel === "error" ? console.error : logLevel === "warn" ? console.warn : console.log;

      logFn(
        `[${requestId}] <-- ${logEntry.method} ${logEntry.url} ${logEntry.status} ${duration}ms`
      );

      response.headers.set("X-Request-Id", requestId);
      response.headers.set("X-Response-Time", `${duration}ms`);

      return response;
    } catch (error) {
      const duration = Date.now() - startTime;
      console.error(
        `[${requestId}] !!! ${logEntry.method} ${logEntry.url} ERROR ${duration}ms`,
        error
      );
      throw error;
    }
  };
}

function generateRequestId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `req_${timestamp}_${random}`;
}

export function errorHandler(error: unknown): NextResponse {
  console.error("Unhandled error:", error);

  if (error instanceof SyntaxError) {
    return NextResponse.json(
      { error: "Invalid JSON in request body" },
      { status: 400 }
    );
  }

  if (error instanceof TypeError) {
    return NextResponse.json(
      { error: "Type error in request processing" },
      { status: 400 }
    );
  }

  const isProduction = process.env.NODE_ENV === "production";

  return NextResponse.json(
    {
      error: "Internal server error",
      ...(isProduction ? {} : { message: error instanceof Error ? error.message : "Unknown error" }),
    },
    { status: 500 }
  );
}
