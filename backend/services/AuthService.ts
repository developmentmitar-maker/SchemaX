import UserModel, { CreateUserDTO, UpdateUserDTO, PublicUser } from "../models/User";
import { hashPassword, verifyPassword, generateToken, generateRefreshToken, validatePasswordStrength } from "../utils";
import { AuditLogModel } from "../models/AuditLog";
import appConfig from "../config/app";

export interface LoginResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

export interface RegisterResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

class AuthService {
  private userModel = new UserModel();
  private auditLogModel = new AuditLogModel();

  async register(data: CreateUserDTO, ipAddress: string = "", userAgent: string = ""): Promise<RegisterResult> {
    const passwordValidation = validatePasswordStrength(data.password);
    if (!passwordValidation.isValid) {
      throw new AuthError("PASSWORD_WEAK", `Password requirements not met: ${passwordValidation.errors.join(", ")}`);
    }

    const existingEmail = await this.userModel.findByEmail(data.email);
    if (existingEmail) {
      throw new AuthError("EMAIL_EXISTS", "An account with this email already exists");
    }

    const existingUsername = await this.userModel.findByUsername(data.username);
    if (existingUsername) {
      throw new AuthError("USERNAME_EXISTS", "This username is already taken");
    }

    const passwordHash = await hashPassword(data.password);

    const user = await this.userModel.create({
      ...data,
      password_hash: passwordHash,
    });

    const accessToken = generateToken({
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
    });

    const refreshToken = generateRefreshToken();

    await this.auditLogModel.create({
      user_id: user.id,
      workspace_id: null,
      action: "user.registered",
      resource_type: "user",
      resource_id: user.id,
      details: { method: "email" },
      ip_address: ipAddress,
      user_agent: userAgent,
    });

    return { user, accessToken, refreshToken };
  }

  async login(email: string, password: string, ipAddress: string = "", userAgent: string = ""): Promise<LoginResult> {
    const user = await this.userModel.findByEmail(email);
    if (!user) {
      throw new AuthError("INVALID_CREDENTIALS", "Invalid email or password");
    }

    if (!user.is_active) {
      throw new AuthError("ACCOUNT_DISABLED", "Your account has been disabled. Contact support.");
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      const remainingMs = new Date(user.locked_until).getTime() - Date.now();
      const remainingMin = Math.ceil(remainingMs / 60000);
      throw new AuthError(
        "ACCOUNT_LOCKED",
        `Account is temporarily locked. Try again in ${remainingMin} minutes.`
      );
    }

    const isPasswordValid = await verifyPassword(password, user.password_hash);
    if (!isPasswordValid) {
      const attempts = user.login_attempts + 1;

      if (attempts >= appConfig.auth.maxLoginAttempts) {
        const lockedUntil = new Date(Date.now() + appConfig.auth.lockoutDuration);
        await this.userModel.updateLoginAttempts(user.id, attempts, lockedUntil);

        await this.auditLogModel.create({
          user_id: user.id,
          workspace_id: null,
          action: "user.locked",
          resource_type: "user",
          resource_id: user.id,
          details: { reason: "max_login_attempts", attempts },
          ip_address: ipAddress,
          user_agent: userAgent,
        });

        throw new AuthError("ACCOUNT_LOCKED", "Too many failed attempts. Account temporarily locked.");
      }

      await this.userModel.updateLoginAttempts(user.id, attempts);

      await this.auditLogModel.create({
        user_id: user.id,
        workspace_id: null,
        action: "user.login_failed",
        resource_type: "user",
        resource_id: user.id,
        details: { attempts },
        ip_address: ipAddress,
        user_agent: userAgent,
      });

      throw new AuthError("INVALID_CREDENTIALS", "Invalid email or password");
    }

    await this.userModel.updateLastLogin(user.id);

    const accessToken = generateToken({
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
    });

    const refreshToken = generateRefreshToken();

    await this.auditLogModel.create({
      user_id: user.id,
      workspace_id: null,
      action: "user.logged_in",
      resource_type: "user",
      resource_id: user.id,
      details: {},
      ip_address: ipAddress,
      user_agent: userAgent,
    });

    const publicUser: PublicUser = {
      id: user.id,
      email: user.email,
      username: user.username,
      first_name: user.first_name,
      last_name: user.last_name,
      avatar_url: user.avatar_url,
      role: user.role,
      is_active: user.is_active,
      is_email_verified: user.is_email_verified,
      last_login_at: user.last_login_at,
      created_at: user.created_at,
      updated_at: user.updated_at,
    };

    return { user: publicUser, accessToken, refreshToken };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    ipAddress: string = "",
    userAgent: string = ""
  ): Promise<void> {
    const user = await this.userModel.findByEmail("");
    if (!user) {
      throw new AuthError("USER_NOT_FOUND", "User not found");
    }

    const isCurrentValid = await verifyPassword(currentPassword, user.password_hash);
    if (!isCurrentValid) {
      throw new AuthError("INVALID_CREDENTIALS", "Current password is incorrect");
    }

    const passwordValidation = validatePasswordStrength(newPassword);
    if (!passwordValidation.isValid) {
      throw new AuthError("PASSWORD_WEAK", `Password requirements not met: ${passwordValidation.errors.join(", ")}`);
    }

    const newHash = await hashPassword(newPassword);
    await this.userModel.updatePassword(userId, newHash);

    await this.auditLogModel.create({
      user_id: userId,
      workspace_id: null,
      action: "user.password_changed",
      resource_type: "user",
      resource_id: userId,
      details: {},
      ip_address: ipAddress,
      user_agent: userAgent,
    });
  }

  async getProfile(userId: string): Promise<PublicUser | null> {
    return this.userModel.findById(userId);
  }

  async updateProfile(userId: string, data: UpdateUserDTO): Promise<PublicUser | null> {
    return this.userModel.update(userId, data);
  }

  async verifyEmail(userId: string): Promise<void> {
    await this.userModel.verifyEmail(userId);
  }
}

export class AuthError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "AuthError";
  }
}

export default AuthService;
