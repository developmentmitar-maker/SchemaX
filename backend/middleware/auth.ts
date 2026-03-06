import { NextRequest, NextResponse } from "next/server";
import { verifyToken, TokenPayload } from "../utils/jwt";

export interface AuthenticatedRequest extends NextRequest {
  user?: TokenPayload;
}

export async function authMiddleware(
  request: NextRequest
): Promise<{ user: TokenPayload } | NextResponse> {
  const authHeader = request.headers.get("authorization");

  if (!authHeader) {
    return NextResponse.json(
      { error: "Authorization header is required" },
      { status: 401 }
    );
  }

  if (!authHeader.startsWith("Bearer ")) {
    return NextResponse.json(
      { error: "Invalid authorization format. Use: Bearer <token>" },
      { status: 401 }
    );
  }

  const token = authHeader.substring(7);

  if (!token || token.trim() === "") {
    return NextResponse.json(
      { error: "Token is required" },
      { status: 401 }
    );
  }

  try {
    const payload = verifyToken(token);
    return { user: payload };
  } catch {
    return NextResponse.json(
      { error: "Invalid or expired token" },
      { status: 401 }
    );
  }
}

export function requireRole(...roles: string[]) {
  return async function (request: NextRequest): Promise<{ user: TokenPayload } | NextResponse> {
    const authResult = await authMiddleware(request);

    if (authResult instanceof NextResponse) {
      return authResult;
    }

    if (!roles.includes(authResult.user.role)) {
      return NextResponse.json(
        { error: "Insufficient permissions" },
        { status: 403 }
      );
    }

    return authResult;
  };
}

export function requireWorkspaceAccess(requiredRole?: string) {
  return async function (
    request: NextRequest,
    workspaceId: string
  ): Promise<{ user: TokenPayload; memberRole: string } | NextResponse> {
    const authResult = await authMiddleware(request);

    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { WorkspaceModel } = await import("../models");
    const workspaceModel = new WorkspaceModel();

    const memberRole = await workspaceModel.getMemberRole(workspaceId, authResult.user.id);

    if (!memberRole) {
      const workspace = await workspaceModel.findById(workspaceId);
      if (!workspace || !workspace.is_public) {
        return NextResponse.json(
          { error: "Access denied to this workspace" },
          { status: 403 }
        );
      }
      return { user: authResult.user, memberRole: "guest" };
    }

    if (requiredRole) {
      const roleHierarchy: Record<string, number> = {
        owner: 4,
        admin: 3,
        member: 2,
        guest: 1,
      };

      if ((roleHierarchy[memberRole] || 0) < (roleHierarchy[requiredRole] || 0)) {
        return NextResponse.json(
          { error: "Insufficient workspace permissions" },
          { status: 403 }
        );
      }
    }

    return { user: authResult.user, memberRole };
  };
}
