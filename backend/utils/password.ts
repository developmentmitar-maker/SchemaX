import crypto from "crypto";
import appConfig from "../config/app";

const SALT_LENGTH = 16;
const KEY_LENGTH = 64;
const ITERATIONS_BASE = 100000;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_LENGTH).toString("hex");
  const iterations = ITERATIONS_BASE + appConfig.auth.bcryptSaltRounds * 1000;

  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, iterations, KEY_LENGTH, "sha512", (err, derivedKey) => {
      if (err) reject(err);
      resolve(`${salt}:${iterations}:${derivedKey.toString("hex")}`);
    });
  });
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const [salt, iterationsStr, storedHash] = hash.split(":");
  const iterations = parseInt(iterationsStr);

  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, iterations, KEY_LENGTH, "sha512", (err, derivedKey) => {
      if (err) reject(err);
      resolve(crypto.timingSafeEqual(Buffer.from(storedHash, "hex"), derivedKey));
    });
  });
}

export function generateRandomToken(length: number = 32): string {
  return crypto.randomBytes(length).toString("hex");
}

export function generateApiKey(): { key: string; prefix: string; hash: string } {
  const prefix = `sk_${crypto.randomBytes(4).toString("hex")}`;
  const secret = crypto.randomBytes(32).toString("hex");
  const key = `${prefix}_${secret}`;
  const hash = crypto.createHash("sha256").update(key).digest("hex");
  return { key, prefix, hash };
}

export function hashApiKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex");
}

export function validatePasswordStrength(password: string): {
  isValid: boolean;
  errors: string[];
  score: number;
} {
  const errors: string[] = [];
  let score = 0;

  if (password.length < 8) {
    errors.push("Password must be at least 8 characters long");
  } else {
    score += Math.min(password.length / 4, 3);
  }

  if (!/[a-z]/.test(password)) {
    errors.push("Password must contain at least one lowercase letter");
  } else {
    score += 1;
  }

  if (!/[A-Z]/.test(password)) {
    errors.push("Password must contain at least one uppercase letter");
  } else {
    score += 1;
  }

  if (!/[0-9]/.test(password)) {
    errors.push("Password must contain at least one number");
  } else {
    score += 1;
  }

  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    errors.push("Password must contain at least one special character");
  } else {
    score += 2;
  }

  const commonPasswords = [
    "password", "12345678", "qwerty", "letmein", "monkey",
    "dragon", "master", "abc123", "login", "admin",
  ];

  if (commonPasswords.includes(password.toLowerCase())) {
    errors.push("Password is too common");
    score = 0;
  }

  return {
    isValid: errors.length === 0,
    errors,
    score: Math.min(Math.round(score), 10),
  };
}
