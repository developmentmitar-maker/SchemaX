import Database from "../config/database";

export interface AuditLog {
  id: string;
  user_id: string;
  workspace_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string;
  details: Record<string, unknown>;
  ip_address: string;
  user_agent: string;
  created_at: Date;
}

export interface ApiKey {
  id: string;
  user_id: string;
  workspace_id: string;
  name: string;
  key_hash: string;
  key_prefix: string;
  permissions: string[];
  is_active: boolean;
  last_used_at: Date | null;
  expires_at: Date | null;
  created_at: Date;
}

export interface Notification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  data: Record<string, unknown>;
  is_read: boolean;
  read_at: Date | null;
  created_at: Date;
}

class AuditLogModel {
  private db = Database.getInstance();
  static readonly TABLE = "audit_logs";

  static readonly CREATE_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS ${AuditLogModel.TABLE} (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id),
      workspace_id UUID REFERENCES workspaces(id),
      action VARCHAR(100) NOT NULL,
      resource_type VARCHAR(100) NOT NULL,
      resource_id VARCHAR(255) NOT NULL,
      details JSONB DEFAULT '{}',
      ip_address INET,
      user_agent TEXT,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON ${AuditLogModel.TABLE} (user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_workspace_id ON ${AuditLogModel.TABLE} (workspace_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON ${AuditLogModel.TABLE} (action);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON ${AuditLogModel.TABLE} (resource_type, resource_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON ${AuditLogModel.TABLE} (created_at);
  `;

  async create(data: Omit<AuditLog, "id" | "created_at">): Promise<AuditLog> {
    const result = await this.db.query(
      `INSERT INTO ${AuditLogModel.TABLE}
       (user_id, workspace_id, action, resource_type, resource_id, details, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [data.user_id, data.workspace_id, data.action, data.resource_type, data.resource_id,
       JSON.stringify(data.details), data.ip_address, data.user_agent]
    );
    return result.rows[0];
  }

  async findByUser(userId: string, page: number = 1, limit: number = 50): Promise<{ logs: AuditLog[]; total: number }> {
    const offset = (page - 1) * limit;
    const countResult = await this.db.query(
      `SELECT COUNT(*) as total FROM ${AuditLogModel.TABLE} WHERE user_id = $1`,
      [userId]
    );
    const total = parseInt(countResult.rows[0].total);
    const result = await this.db.query(
      `SELECT * FROM ${AuditLogModel.TABLE} WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );
    return { logs: result.rows, total };
  }

  async findByWorkspace(workspaceId: string, filters: {
    action?: string;
    resource_type?: string;
    from?: Date;
    to?: Date;
    page?: number;
    limit?: number;
  } = {}): Promise<{ logs: AuditLog[]; total: number }> {
    const conditions: string[] = ["workspace_id = $1"];
    const params: unknown[] = [workspaceId];
    let paramIndex = 2;

    if (filters.action) {
      conditions.push(`action = $${paramIndex++}`);
      params.push(filters.action);
    }
    if (filters.resource_type) {
      conditions.push(`resource_type = $${paramIndex++}`);
      params.push(filters.resource_type);
    }
    if (filters.from) {
      conditions.push(`created_at >= $${paramIndex++}`);
      params.push(filters.from);
    }
    if (filters.to) {
      conditions.push(`created_at <= $${paramIndex++}`);
      params.push(filters.to);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;
    const page = filters.page || 1;
    const limit = filters.limit || 50;
    const offset = (page - 1) * limit;

    const countResult = await this.db.query(
      `SELECT COUNT(*) as total FROM ${AuditLogModel.TABLE} ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0].total);

    params.push(limit, offset);
    const result = await this.db.query(
      `SELECT * FROM ${AuditLogModel.TABLE} ${whereClause} ORDER BY created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex}`,
      params
    );

    return { logs: result.rows, total };
  }

  async cleanup(olderThanDays: number = 90): Promise<number> {
    const result = await this.db.query(
      `DELETE FROM ${AuditLogModel.TABLE} WHERE created_at < NOW() - INTERVAL '1 day' * $1`,
      [olderThanDays]
    );
    return result.rowCount ?? 0;
  }
}

class ApiKeyModel {
  private db = Database.getInstance();
  static readonly TABLE = "api_keys";

  static readonly CREATE_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS ${ApiKeyModel.TABLE} (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      key_hash VARCHAR(255) NOT NULL,
      key_prefix VARCHAR(10) NOT NULL,
      permissions TEXT[] DEFAULT '{}',
      is_active BOOLEAN NOT NULL DEFAULT true,
      last_used_at TIMESTAMP WITH TIME ZONE,
      expires_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON ${ApiKeyModel.TABLE} (user_id);
    CREATE INDEX IF NOT EXISTS idx_api_keys_workspace_id ON ${ApiKeyModel.TABLE} (workspace_id);
    CREATE INDEX IF NOT EXISTS idx_api_keys_key_prefix ON ${ApiKeyModel.TABLE} (key_prefix);
  `;

  async create(data: Omit<ApiKey, "id" | "last_used_at" | "created_at">): Promise<ApiKey> {
    const result = await this.db.query(
      `INSERT INTO ${ApiKeyModel.TABLE}
       (user_id, workspace_id, name, key_hash, key_prefix, permissions, is_active, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [data.user_id, data.workspace_id, data.name, data.key_hash, data.key_prefix,
       data.permissions, data.is_active, data.expires_at]
    );
    return result.rows[0];
  }

  async findByPrefix(prefix: string): Promise<ApiKey | null> {
    const result = await this.db.query(
      `SELECT * FROM ${ApiKeyModel.TABLE} WHERE key_prefix = $1 AND is_active = true`,
      [prefix]
    );
    return result.rows[0] || null;
  }

  async findByUser(userId: string): Promise<ApiKey[]> {
    const result = await this.db.query(
      `SELECT id, user_id, workspace_id, name, key_prefix, permissions, is_active, last_used_at, expires_at, created_at
       FROM ${ApiKeyModel.TABLE} WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return result.rows;
  }

  async updateLastUsed(id: string): Promise<void> {
    await this.db.query(
      `UPDATE ${ApiKeyModel.TABLE} SET last_used_at = NOW() WHERE id = $1`,
      [id]
    );
  }

  async revoke(id: string, userId: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE ${ApiKeyModel.TABLE} SET is_active = false WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );
    return (result.rowCount ?? 0) > 0;
  }
}

class NotificationModel {
  private db = Database.getInstance();
  static readonly TABLE = "notifications";

  static readonly CREATE_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS ${NotificationModel.TABLE} (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type VARCHAR(50) NOT NULL,
      title VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      data JSONB DEFAULT '{}',
      is_read BOOLEAN NOT NULL DEFAULT false,
      read_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON ${NotificationModel.TABLE} (user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON ${NotificationModel.TABLE} (is_read);
    CREATE INDEX IF NOT EXISTS idx_notifications_type ON ${NotificationModel.TABLE} (type);
  `;

  async create(data: Omit<Notification, "id" | "is_read" | "read_at" | "created_at">): Promise<Notification> {
    const result = await this.db.query(
      `INSERT INTO ${NotificationModel.TABLE} (user_id, type, title, message, data)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [data.user_id, data.type, data.title, data.message, JSON.stringify(data.data)]
    );
    return result.rows[0];
  }

  async findByUser(userId: string, unreadOnly: boolean = false, page: number = 1, limit: number = 20): Promise<{ notifications: Notification[]; total: number; unread: number }> {
    const offset = (page - 1) * limit;
    const whereClause = unreadOnly
      ? "WHERE user_id = $1 AND is_read = false"
      : "WHERE user_id = $1";

    const countResult = await this.db.query(
      `SELECT COUNT(*) as total FROM ${NotificationModel.TABLE} ${whereClause}`,
      [userId]
    );
    const total = parseInt(countResult.rows[0].total);

    const unreadResult = await this.db.query(
      `SELECT COUNT(*) as unread FROM ${NotificationModel.TABLE} WHERE user_id = $1 AND is_read = false`,
      [userId]
    );
    const unread = parseInt(unreadResult.rows[0].unread);

    const result = await this.db.query(
      `SELECT * FROM ${NotificationModel.TABLE} ${whereClause} ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );

    return { notifications: result.rows, total, unread };
  }

  async markAsRead(id: string, userId: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE ${NotificationModel.TABLE} SET is_read = true, read_at = NOW() WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async markAllAsRead(userId: string): Promise<number> {
    const result = await this.db.query(
      `UPDATE ${NotificationModel.TABLE} SET is_read = true, read_at = NOW() WHERE user_id = $1 AND is_read = false`,
      [userId]
    );
    return result.rowCount ?? 0;
  }

  async delete(id: string, userId: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM ${NotificationModel.TABLE} WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async cleanup(olderThanDays: number = 30): Promise<number> {
    const result = await this.db.query(
      `DELETE FROM ${NotificationModel.TABLE} WHERE is_read = true AND created_at < NOW() - INTERVAL '1 day' * $1`,
      [olderThanDays]
    );
    return result.rowCount ?? 0;
  }
}

export { AuditLogModel, ApiKeyModel, NotificationModel };
