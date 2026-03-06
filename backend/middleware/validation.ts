import { NextRequest, NextResponse } from "next/server";
import { ZodError, ZodSchema } from "zod";

export function validateBody<T>(schema: ZodSchema<T>) {
  return async function (request: NextRequest): Promise<{ data: T } | NextResponse> {
    try {
      const body = await request.json();
      const data = schema.parse(body);
      return { data };
    } catch (error) {
      if (error instanceof ZodError) {
        const formattedErrors = error.errors.map((err) => ({
          field: err.path.join("."),
          message: err.message,
          code: err.code,
        }));

        return NextResponse.json(
          {
            error: "Validation failed",
            details: formattedErrors,
          },
          { status: 400 }
        );
      }

      if (error instanceof SyntaxError) {
        return NextResponse.json(
          { error: "Invalid JSON in request body" },
          { status: 400 }
        );
      }

      return NextResponse.json(
        { error: "An unexpected error occurred during validation" },
        { status: 500 }
      );
    }
  };
}

export function validateQuery<T>(schema: ZodSchema<T>) {
  return function (request: NextRequest): { data: T } | NextResponse {
    try {
      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const data = schema.parse(searchParams);
      return { data };
    } catch (error) {
      if (error instanceof ZodError) {
        const formattedErrors = error.errors.map((err) => ({
          field: err.path.join("."),
          message: err.message,
          code: err.code,
        }));

        return NextResponse.json(
          {
            error: "Invalid query parameters",
            details: formattedErrors,
          },
          { status: 400 }
        );
      }

      return NextResponse.json(
        { error: "An unexpected error occurred during validation" },
        { status: 500 }
      );
    }
  };
}

export function validateParams<T>(schema: ZodSchema<T>) {
  return function (params: Record<string, string>): { data: T } | NextResponse {
    try {
      const data = schema.parse(params);
      return { data };
    } catch (error) {
      if (error instanceof ZodError) {
        const formattedErrors = error.errors.map((err) => ({
          field: err.path.join("."),
          message: err.message,
          code: err.code,
        }));

        return NextResponse.json(
          {
            error: "Invalid path parameters",
            details: formattedErrors,
          },
          { status: 400 }
        );
      }

      return NextResponse.json(
        { error: "An unexpected error occurred during validation" },
        { status: 500 }
      );
    }
  };
}

export function sanitizeString(input: string): string {
  return input
    .replace(/[<>]/g, "")
    .replace(/javascript:/gi, "")
    .replace(/on\w+=/gi, "")
    .trim();
}

export function sanitizeObject<T extends Record<string, unknown>>(obj: T): T {
  const sanitized = { ...obj };
  for (const key of Object.keys(sanitized)) {
    const value = sanitized[key];
    if (typeof value === "string") {
      (sanitized as Record<string, unknown>)[key] = sanitizeString(value);
    } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      (sanitized as Record<string, unknown>)[key] = sanitizeObject(value as Record<string, unknown>);
    }
  }
  return sanitized;
}
