import Database from "../config/database";

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  description: string;
  owner_id: string;
  is_public: boolean;
  settings: Record<string, unknown>;
  member_count: number;
  schema_count: number;
  created_at: Date;
  updated_at: Date;
}

export type CreateWorkspaceDTO = Pick<Workspace, "name" | "description" | "owner_id"> & {
  is_public?: boolean;
  settings?: Record<string, unknown>;
};

export type UpdateWorkspaceDTO = Partial<Pick<Workspace, "name" | "description" | "is_public" | "settings">>;

export interface WorkspaceMember {
  id: string;
  workspace_id: string;
  user_id: string;
  role: "owner" | "admin" | "member" | "guest";
  joined_at: Date;
}

export interface WorkspaceInvite {
  id: string;
  workspace_id: string;
  email: string;
  role: WorkspaceMember["role"];
  token: string;
  expires_at: Date;
  accepted_at: Date | null;
  created_by: string;
  created_at: Date;
}

class WorkspaceModel {
  private db = Database.getInstance();

  static readonly TABLE = "workspaces";
  static readonly MEMBERS_TABLE = "workspace_members";
  static readonly INVITES_TABLE = "workspace_invites";

  static readonly CREATE_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS ${WorkspaceModel.TABLE} (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name VARCHAR(255) NOT NULL,
      slug VARCHAR(255) UNIQUE NOT NULL,
      description TEXT,
      owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      is_public BOOLEAN NOT NULL DEFAULT false,
      settings JSONB DEFAULT '{}',
      member_count INTEGER NOT NULL DEFAULT 1,
      schema_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_workspaces_owner_id ON ${WorkspaceModel.TABLE} (owner_id);
    CREATE INDEX IF NOT EXISTS idx_workspaces_slug ON ${WorkspaceModel.TABLE} (slug);
    CREATE INDEX IF NOT EXISTS idx_workspaces_is_public ON ${WorkspaceModel.TABLE} (is_public);

    CREATE TABLE IF NOT EXISTS ${WorkspaceModel.MEMBERS_TABLE} (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL REFERENCES ${WorkspaceModel.TABLE}(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role VARCHAR(20) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member', 'guest')),
      joined_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      UNIQUE(workspace_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_workspace_members_workspace_id ON ${WorkspaceModel.MEMBERS_TABLE} (workspace_id);
    CREATE INDEX IF NOT EXISTS idx_workspace_members_user_id ON ${WorkspaceModel.MEMBERS_TABLE} (user_id);

    CREATE TABLE IF NOT EXISTS ${WorkspaceModel.INVITES_TABLE} (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL REFERENCES ${WorkspaceModel.TABLE}(id) ON DELETE CASCADE,
      email VARCHAR(255) NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'member',
      token VARCHAR(255) UNIQUE NOT NULL,
      expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
      accepted_at TIMESTAMP WITH TIME ZONE,
      created_by UUID NOT NULL REFERENCES users(id),
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_workspace_invites_token ON ${WorkspaceModel.INVITES_TABLE} (token);
    CREATE INDEX IF NOT EXISTS idx_workspace_invites_email ON ${WorkspaceModel.INVITES_TABLE} (email);
  `;

  private generateSlug(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  }

  async findAll(userId: string, page: number = 1, limit: number = 20): Promise<{ workspaces: Workspace[]; total: number }> {
    const offset = (page - 1) * limit;

    const countResult = await this.db.query(
      `SELECT COUNT(DISTINCT w.id) as total
       FROM ${WorkspaceModel.TABLE} w
       LEFT JOIN ${WorkspaceModel.MEMBERS_TABLE} m ON w.id = m.workspace_id
       WHERE w.owner_id = $1 OR m.user_id = $1 OR w.is_public = true`,
      [userId]
    );
    const total = parseInt(countResult.rows[0].total);

    const result = await this.db.query(
      `SELECT DISTINCT w.*, m.role as member_role
       FROM ${WorkspaceModel.TABLE} w
       LEFT JOIN ${WorkspaceModel.MEMBERS_TABLE} m ON w.id = m.workspace_id AND m.user_id = $1
       WHERE w.owner_id = $1 OR m.user_id = $1 OR w.is_public = true
       ORDER BY w.updated_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );

    return { workspaces: result.rows, total };
  }

  async findById(id: string): Promise<Workspace | null> {
    const result = await this.db.query(
      `SELECT * FROM ${WorkspaceModel.TABLE} WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async findBySlug(slug: string): Promise<Workspace | null> {
    const result = await this.db.query(
      `SELECT * FROM ${WorkspaceModel.TABLE} WHERE slug = $1`,
      [slug]
    );
    return result.rows[0] || null;
  }

  async create(data: CreateWorkspaceDTO): Promise<Workspace> {
    const slug = this.generateSlug(data.name);
    const client = await this.db.getClient();

    try {
      await client.query("BEGIN");

      const result = await client.query(
        `INSERT INTO ${WorkspaceModel.TABLE} (name, slug, description, owner_id, is_public, settings)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [data.name, slug, data.description, data.owner_id, data.is_public || false, JSON.stringify(data.settings || {})]
      );

      const workspace = result.rows[0];

      await client.query(
        `INSERT INTO ${WorkspaceModel.MEMBERS_TABLE} (workspace_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [workspace.id, data.owner_id]
      );

      await client.query("COMMIT");
      return workspace;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async update(id: string, data: UpdateWorkspaceDTO): Promise<Workspace | null> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        if (key === "settings") {
          fields.push(`${key} = $${paramIndex}`);
          values.push(JSON.stringify(value));
        } else if (key === "name") {
          fields.push(`${key} = $${paramIndex}`);
          values.push(value);
          paramIndex++;
          fields.push(`slug = $${paramIndex}`);
          values.push(this.generateSlug(value as string));
        } else {
          fields.push(`${key} = $${paramIndex}`);
          values.push(value);
        }
        paramIndex++;
      }
    }

    if (fields.length === 0) return this.findById(id);

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const result = await this.db.query(
      `UPDATE ${WorkspaceModel.TABLE} SET ${fields.join(", ")} WHERE id = $${paramIndex} RETURNING *`,
      values
    );
    return result.rows[0] || null;
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM ${WorkspaceModel.TABLE} WHERE id = $1`,
      [id]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async addMember(workspaceId: string, userId: string, role: WorkspaceMember["role"] = "member"): Promise<WorkspaceMember> {
    const client = await this.db.getClient();
    try {
      await client.query("BEGIN");

      const result = await client.query(
        `INSERT INTO ${WorkspaceModel.MEMBERS_TABLE} (workspace_id, user_id, role)
         VALUES ($1, $2, $3) RETURNING *`,
        [workspaceId, userId, role]
      );

      await client.query(
        `UPDATE ${WorkspaceModel.TABLE} SET member_count = member_count + 1, updated_at = NOW() WHERE id = $1`,
        [workspaceId]
      );

      await client.query("COMMIT");
      return result.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async removeMember(workspaceId: string, userId: string): Promise<boolean> {
    const client = await this.db.getClient();
    try {
      await client.query("BEGIN");

      const result = await client.query(
        `DELETE FROM ${WorkspaceModel.MEMBERS_TABLE} WHERE workspace_id = $1 AND user_id = $2 AND role != 'owner'`,
        [workspaceId, userId]
      );

      if ((result.rowCount ?? 0) > 0) {
        await client.query(
          `UPDATE ${WorkspaceModel.TABLE} SET member_count = member_count - 1, updated_at = NOW() WHERE id = $1`,
          [workspaceId]
        );
      }

      await client.query("COMMIT");
      return (result.rowCount ?? 0) > 0;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async updateMemberRole(workspaceId: string, userId: string, role: WorkspaceMember["role"]): Promise<WorkspaceMember | null> {
    const result = await this.db.query(
      `UPDATE ${WorkspaceModel.MEMBERS_TABLE} SET role = $1 WHERE workspace_id = $2 AND user_id = $3 RETURNING *`,
      [role, workspaceId, userId]
    );
    return result.rows[0] || null;
  }

  async getMembers(workspaceId: string): Promise<(WorkspaceMember & { email: string; username: string; first_name: string; last_name: string })[]> {
    const result = await this.db.query(
      `SELECT m.*, u.email, u.username, u.first_name, u.last_name
       FROM ${WorkspaceModel.MEMBERS_TABLE} m
       JOIN users u ON m.user_id = u.id
       WHERE m.workspace_id = $1
       ORDER BY m.joined_at ASC`,
      [workspaceId]
    );
    return result.rows;
  }

  async isMember(workspaceId: string, userId: string): Promise<boolean> {
    const result = await this.db.query(
      `SELECT id FROM ${WorkspaceModel.MEMBERS_TABLE} WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, userId]
    );
    return result.rows.length > 0;
  }

  async getMemberRole(workspaceId: string, userId: string): Promise<string | null> {
    const result = await this.db.query(
      `SELECT role FROM ${WorkspaceModel.MEMBERS_TABLE} WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, userId]
    );
    return result.rows[0]?.role || null;
  }

  async createInvite(data: {
    workspace_id: string;
    email: string;
    role: WorkspaceMember["role"];
    token: string;
    expires_at: Date;
    created_by: string;
  }): Promise<WorkspaceInvite> {
    const result = await this.db.query(
      `INSERT INTO ${WorkspaceModel.INVITES_TABLE} (workspace_id, email, role, token, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [data.workspace_id, data.email, data.role, data.token, data.expires_at, data.created_by]
    );
    return result.rows[0];
  }

  async findInviteByToken(token: string): Promise<WorkspaceInvite | null> {
    const result = await this.db.query(
      `SELECT * FROM ${WorkspaceModel.INVITES_TABLE} WHERE token = $1 AND expires_at > NOW() AND accepted_at IS NULL`,
      [token]
    );
    return result.rows[0] || null;
  }

  async acceptInvite(token: string): Promise<WorkspaceInvite | null> {
    const result = await this.db.query(
      `UPDATE ${WorkspaceModel.INVITES_TABLE} SET accepted_at = NOW() WHERE token = $1 RETURNING *`,
      [token]
    );
    return result.rows[0] || null;
  }
}

export default WorkspaceModel;
