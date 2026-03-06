interface AppConfig {
  app: {
    name: string;
    version: string;
    port: number;
    env: string;
    apiPrefix: string;
    corsOrigins: string[];
    rateLimitWindow: number;
    rateLimitMax: number;
  };
  auth: {
    jwtSecret: string;
    jwtExpiresIn: string;
    refreshTokenExpiresIn: string;
    bcryptSaltRounds: number;
    sessionTimeout: number;
    maxLoginAttempts: number;
    lockoutDuration: number;
  };
  email: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    password: string;
    from: string;
  };
  storage: {
    provider: string;
    bucket: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    maxFileSize: number;
    allowedMimeTypes: string[];
  };
  cache: {
    host: string;
    port: number;
    password: string;
    ttl: number;
    prefix: string;
  };
  logging: {
    level: string;
    format: string;
    directory: string;
    maxFiles: number;
    maxSize: string;
  };
  pagination: {
    defaultPage: number;
    defaultLimit: number;
    maxLimit: number;
  };
  security: {
    helmetEnabled: boolean;
    csrfEnabled: boolean;
    xssProtection: boolean;
    contentSecurityPolicy: boolean;
  };
}

const appConfig: AppConfig = {
  app: {
    name: process.env.APP_NAME || "SchemaX",
    version: process.env.APP_VERSION || "1.0.0",
    port: parseInt(process.env.PORT || "4000"),
    env: process.env.NODE_ENV || "development",
    apiPrefix: process.env.API_PREFIX || "/api/v1",
    corsOrigins: (process.env.CORS_ORIGINS || "http://localhost:3000").split(","),
    rateLimitWindow: parseInt(process.env.RATE_LIMIT_WINDOW || "900000"),
    rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || "100"),
  },
  auth: {
    jwtSecret: process.env.JWT_SECRET || "change-this-secret-in-production",
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1h",
    refreshTokenExpiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || "7d",
    bcryptSaltRounds: parseInt(process.env.BCRYPT_SALT_ROUNDS || "12"),
    sessionTimeout: parseInt(process.env.SESSION_TIMEOUT || "3600000"),
    maxLoginAttempts: parseInt(process.env.MAX_LOGIN_ATTEMPTS || "5"),
    lockoutDuration: parseInt(process.env.LOCKOUT_DURATION || "900000"),
  },
  email: {
    host: process.env.EMAIL_HOST || "smtp.gmail.com",
    port: parseInt(process.env.EMAIL_PORT || "587"),
    secure: process.env.EMAIL_SECURE === "true",
    user: process.env.EMAIL_USER || "",
    password: process.env.EMAIL_PASSWORD || "",
    from: process.env.EMAIL_FROM || "noreply@schemax.com",
  },
  storage: {
    provider: process.env.STORAGE_PROVIDER || "local",
    bucket: process.env.STORAGE_BUCKET || "schemax-uploads",
    region: process.env.STORAGE_REGION || "us-east-1",
    accessKeyId: process.env.STORAGE_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY || "",
    maxFileSize: parseInt(process.env.MAX_FILE_SIZE || "10485760"),
    allowedMimeTypes: (
      process.env.ALLOWED_MIME_TYPES ||
      "image/jpeg,image/png,image/gif,application/pdf,application/json"
    ).split(","),
  },
  cache: {
    host: process.env.REDIS_HOST || "localhost",
    port: parseInt(process.env.REDIS_PORT || "6379"),
    password: process.env.REDIS_PASSWORD || "",
    ttl: parseInt(process.env.CACHE_TTL || "3600"),
    prefix: process.env.CACHE_PREFIX || "schemax:",
  },
  logging: {
    level: process.env.LOG_LEVEL || "info",
    format: process.env.LOG_FORMAT || "json",
    directory: process.env.LOG_DIRECTORY || "./logs",
    maxFiles: parseInt(process.env.LOG_MAX_FILES || "14"),
    maxSize: process.env.LOG_MAX_SIZE || "20m",
  },
  pagination: {
    defaultPage: 1,
    defaultLimit: 20,
    maxLimit: 100,
  },
  security: {
    helmetEnabled: process.env.HELMET_ENABLED !== "false",
    csrfEnabled: process.env.CSRF_ENABLED !== "false",
    xssProtection: process.env.XSS_PROTECTION !== "false",
    contentSecurityPolicy: process.env.CSP_ENABLED !== "false",
  },
};

export default appConfig;
export type { AppConfig };
