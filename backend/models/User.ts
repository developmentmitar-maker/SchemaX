import Database from "../config/database";

export interface User {
  id: string;
  email: string;
  username: string;
  password_hash: string;
  first_name: string;
  last_name: string;
  avatar_url: string | null;
  role: "admin" | "editor" | "viewer";
  is_active: boolean;
  is_email_verified: boolean;
  last_login_at: Date | null;
  login_attempts: number;
  locked_until: Date | null;
  created_at: Date;
  updated_at: Date;
}

export type CreateUserDTO = Pick<User, "email" | "username" | "first_name" | "last_name"> & {
  password: string;
  role?: User["role"];
};

export type UpdateUserDTO = Partial<Pick<User, "first_name" | "last_name" | "avatar_url" | "role" | "is_active">>;

export type PublicUser = Omit<User, "password_hash" | "login_attempts" | "locked_until">;

class UserModel {
  private db = Database.getInstance();

  static readonly TABLE = "users";

  static readonly CREATE_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS ${UserModel.TABLE} (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email VARCHAR(255) UNIQUE NOT NULL,
      username VARCHAR(100) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      first_name VARCHAR(100) NOT NULL,
      last_name VARCHAR(100) NOT NULL,
      avatar_url TEXT,
      role VARCHAR(20) NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin', 'editor', 'viewer')),
      is_active BOOLEAN NOT NULL DEFAULT true,
      is_email_verified BOOLEAN NOT NULL DEFAULT false,
      last_login_at TIMESTAMP WITH TIME ZONE,
      login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON ${UserModel.TABLE} (email);
    CREATE INDEX IF NOT EXISTS idx_users_username ON ${UserModel.TABLE} (username);
    CREATE INDEX IF NOT EXISTS idx_users_role ON ${UserModel.TABLE} (role);
    CREATE INDEX IF NOT EXISTS idx_users_is_active ON ${UserModel.TABLE} (is_active);
  `;

  async findAll(page: number = 1, limit: number = 20): Promise<{ users: PublicUser[]; total: number }> {
    const offset = (page - 1) * limit;

    const countResult = await this.db.query(
      `SELECT COUNT(*) as total FROM ${UserModel.TABLE} WHERE is_active = true`
    );
    const total = parseInt(countResult.rows[0].total);

    const result = await this.db.query(
      `SELECT id, email, username, first_name, last_name, avatar_url, role,
              is_active, is_email_verified, last_login_at, created_at, updated_at
       FROM ${UserModel.TABLE}
       WHERE is_active = true
       ORDER BY created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    return { users: result.rows, total };
  }

  async findById(id: string): Promise<PublicUser | null> {
    const result = await this.db.query(
      `SELECT id, email, username, first_name, last_name, avatar_url, role,
              is_active, is_email_verified, last_login_at, created_at, updated_at
       FROM ${UserModel.TABLE}
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const result = await this.db.query(
      `SELECT * FROM ${UserModel.TABLE} WHERE email = $1`,
      [email]
    );
    return result.rows[0] || null;
  }

  async findByUsername(username: string): Promise<User | null> {
    const result = await this.db.query(
      `SELECT * FROM ${UserModel.TABLE} WHERE username = $1`,
      [username]
    );
    return result.rows[0] || null;
  }

  async create(data: CreateUserDTO & { password_hash: string }): Promise<PublicUser> {
    const result = await this.db.query(
      `INSERT INTO ${UserModel.TABLE} (email, username, password_hash, first_name, last_name, role)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, username, first_name, last_name, avatar_url, role,
                 is_active, is_email_verified, last_login_at, created_at, updated_at`,
      [data.email, data.username, data.password_hash, data.first_name, data.last_name, data.role || "viewer"]
    );
    return result.rows[0];
  }

  async update(id: string, data: UpdateUserDTO): Promise<PublicUser | null> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        fields.push(`${key} = $${paramIndex}`);
        values.push(value);
        paramIndex++;
      }
    }

    if (fields.length === 0) return this.findById(id);

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const result = await this.db.query(
      `UPDATE ${UserModel.TABLE}
       SET ${fields.join(", ")}
       WHERE id = $${paramIndex}
       RETURNING id, email, username, first_name, last_name, avatar_url, role,
                 is_active, is_email_verified, last_login_at, created_at, updated_at`,
      values
    );
    return result.rows[0] || null;
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE ${UserModel.TABLE} SET is_active = false, updated_at = NOW() WHERE id = $1`,
      [id]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async hardDelete(id: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM ${UserModel.TABLE} WHERE id = $1`,
      [id]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async updateLoginAttempts(id: string, attempts: number, lockedUntil: Date | null = null): Promise<void> {
    await this.db.query(
      `UPDATE ${UserModel.TABLE}
       SET login_attempts = $1, locked_until = $2, updated_at = NOW()
       WHERE id = $3`,
      [attempts, lockedUntil, id]
    );
  }

  async updateLastLogin(id: string): Promise<void> {
    await this.db.query(
      `UPDATE ${UserModel.TABLE}
       SET last_login_at = NOW(), login_attempts = 0, locked_until = NULL, updated_at = NOW()
       WHERE id = $1`,
      [id]
    );
  }

  async verifyEmail(id: string): Promise<void> {
    await this.db.query(
      `UPDATE ${UserModel.TABLE} SET is_email_verified = true, updated_at = NOW() WHERE id = $1`,
      [id]
    );
  }

  async updatePassword(id: string, passwordHash: string): Promise<void> {
    await this.db.query(
      `UPDATE ${UserModel.TABLE} SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
      [passwordHash, id]
    );
  }

  async search(query: string, page: number = 1, limit: number = 20): Promise<{ users: PublicUser[]; total: number }> {
    const offset = (page - 1) * limit;
    const searchPattern = `%${query}%`;

    const countResult = await this.db.query(
      `SELECT COUNT(*) as total FROM ${UserModel.TABLE}
       WHERE is_active = true AND (
         email ILIKE $1 OR username ILIKE $1 OR first_name ILIKE $1 OR last_name ILIKE $1
       )`,
      [searchPattern]
    );
    const total = parseInt(countResult.rows[0].total);

    const result = await this.db.query(
      `SELECT id, email, username, first_name, last_name, avatar_url, role,
              is_active, is_email_verified, last_login_at, created_at, updated_at
       FROM ${UserModel.TABLE}
       WHERE is_active = true AND (
         email ILIKE $1 OR username ILIKE $1 OR first_name ILIKE $1 OR last_name ILIKE $1
       )
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [searchPattern, limit, offset]
    );

    return { users: result.rows, total };
  }

  async countByRole(): Promise<Record<string, number>> {
    const result = await this.db.query(
      `SELECT role, COUNT(*) as count FROM ${UserModel.TABLE}
       WHERE is_active = true GROUP BY role`
    );
    const counts: Record<string, number> = {};
    for (const row of result.rows) {
      counts[row.role] = parseInt(row.count);
    }
    return counts;
  }
}

export default UserModel;
