import Database from "../config/database";

export interface Schema {
  id: string;
  name: string;
  slug: string;
  description: string;
  version: string;
  schema_type: "json" | "graphql" | "protobuf" | "avro" | "openapi" | "custom";
  content: Record<string, unknown>;
  raw_content: string;
  is_published: boolean;
  is_deprecated: boolean;
  owner_id: string;
  workspace_id: string;
  parent_schema_id: string | null;
  tags: string[];
  metadata: Record<string, unknown>;
  validation_rules: Record<string, unknown>;
  download_count: number;
  star_count: number;
  created_at: Date;
  updated_at: Date;
  published_at: Date | null;
}

export type CreateSchemaDTO = Pick<
  Schema,
  "name" | "description" | "schema_type" | "content" | "raw_content" | "owner_id" | "workspace_id"
> & {
  tags?: string[];
  metadata?: Record<string, unknown>;
  validation_rules?: Record<string, unknown>;
  parent_schema_id?: string;
};

export type UpdateSchemaDTO = Partial<
  Pick<Schema, "name" | "description" | "content" | "raw_content" | "tags" | "metadata" | "validation_rules" | "is_published" | "is_deprecated">
>;

export interface SchemaVersion {
  id: string;
  schema_id: string;
  version: string;
  content: Record<string, unknown>;
  raw_content: string;
  change_log: string;
  created_by: string;
  created_at: Date;
}

class SchemaModel {
  private db = Database.getInstance();

  static readonly TABLE = "schemas";
  static readonly VERSIONS_TABLE = "schema_versions";

  static readonly CREATE_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS ${SchemaModel.TABLE} (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name VARCHAR(255) NOT NULL,
      slug VARCHAR(255) NOT NULL,
      description TEXT,
      version VARCHAR(50) NOT NULL DEFAULT '1.0.0',
      schema_type VARCHAR(20) NOT NULL CHECK (schema_type IN ('json', 'graphql', 'protobuf', 'avro', 'openapi', 'custom')),
      content JSONB NOT NULL DEFAULT '{}',
      raw_content TEXT NOT NULL DEFAULT '',
      is_published BOOLEAN NOT NULL DEFAULT false,
      is_deprecated BOOLEAN NOT NULL DEFAULT false,
      owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      parent_schema_id UUID REFERENCES ${SchemaModel.TABLE}(id) ON DELETE SET NULL,
      tags TEXT[] DEFAULT '{}',
      metadata JSONB DEFAULT '{}',
      validation_rules JSONB DEFAULT '{}',
      download_count INTEGER NOT NULL DEFAULT 0,
      star_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      published_at TIMESTAMP WITH TIME ZONE,
      UNIQUE(slug, workspace_id)
    );

    CREATE INDEX IF NOT EXISTS idx_schemas_owner_id ON ${SchemaModel.TABLE} (owner_id);
    CREATE INDEX IF NOT EXISTS idx_schemas_workspace_id ON ${SchemaModel.TABLE} (workspace_id);
    CREATE INDEX IF NOT EXISTS idx_schemas_schema_type ON ${SchemaModel.TABLE} (schema_type);
    CREATE INDEX IF NOT EXISTS idx_schemas_is_published ON ${SchemaModel.TABLE} (is_published);
    CREATE INDEX IF NOT EXISTS idx_schemas_slug ON ${SchemaModel.TABLE} (slug);
    CREATE INDEX IF NOT EXISTS idx_schemas_tags ON ${SchemaModel.TABLE} USING GIN (tags);
    CREATE INDEX IF NOT EXISTS idx_schemas_content ON ${SchemaModel.TABLE} USING GIN (content);

    CREATE TABLE IF NOT EXISTS ${SchemaModel.VERSIONS_TABLE} (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      schema_id UUID NOT NULL REFERENCES ${SchemaModel.TABLE}(id) ON DELETE CASCADE,
      version VARCHAR(50) NOT NULL,
      content JSONB NOT NULL,
      raw_content TEXT NOT NULL,
      change_log TEXT,
      created_by UUID NOT NULL REFERENCES users(id),
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      UNIQUE(schema_id, version)
    );

    CREATE INDEX IF NOT EXISTS idx_schema_versions_schema_id ON ${SchemaModel.VERSIONS_TABLE} (schema_id);
  `;

  private generateSlug(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  }

  async findAll(filters: {
    workspace_id?: string;
    owner_id?: string;
    schema_type?: string;
    is_published?: boolean;
    tags?: string[];
    search?: string;
    page?: number;
    limit?: number;
    sort_by?: string;
    sort_order?: "asc" | "desc";
  }): Promise<{ schemas: Schema[]; total: number }> {
    const conditions: string[] = ["is_deprecated = false"];
    const params: unknown[] = [];
    let paramIndex = 1;

    if (filters.workspace_id) {
      conditions.push(`workspace_id = $${paramIndex++}`);
      params.push(filters.workspace_id);
    }
    if (filters.owner_id) {
      conditions.push(`owner_id = $${paramIndex++}`);
      params.push(filters.owner_id);
    }
    if (filters.schema_type) {
      conditions.push(`schema_type = $${paramIndex++}`);
      params.push(filters.schema_type);
    }
    if (filters.is_published !== undefined) {
      conditions.push(`is_published = $${paramIndex++}`);
      params.push(filters.is_published);
    }
    if (filters.tags && filters.tags.length > 0) {
      conditions.push(`tags && $${paramIndex++}`);
      params.push(filters.tags);
    }
    if (filters.search) {
      conditions.push(`(name ILIKE $${paramIndex} OR description ILIKE $${paramIndex})`);
      params.push(`%${filters.search}%`);
      paramIndex++;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countResult = await this.db.query(
      `SELECT COUNT(*) as total FROM ${SchemaModel.TABLE} ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0].total);

    const page = filters.page || 1;
    const limit = filters.limit || 20;
    const offset = (page - 1) * limit;
    const sortBy = filters.sort_by || "created_at";
    const sortOrder = filters.sort_order || "desc";

    const allowedSortFields = ["name", "created_at", "updated_at", "download_count", "star_count", "version"];
    const safeSortBy = allowedSortFields.includes(sortBy) ? sortBy : "created_at";
    const safeSortOrder = sortOrder === "asc" ? "ASC" : "DESC";

    params.push(limit, offset);

    const result = await this.db.query(
      `SELECT * FROM ${SchemaModel.TABLE} ${whereClause}
       ORDER BY ${safeSortBy} ${safeSortOrder}
       LIMIT $${paramIndex++} OFFSET $${paramIndex}`,
      params
    );

    return { schemas: result.rows, total };
  }

  async findById(id: string): Promise<Schema | null> {
    const result = await this.db.query(
      `SELECT * FROM ${SchemaModel.TABLE} WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async findBySlug(slug: string, workspaceId: string): Promise<Schema | null> {
    const result = await this.db.query(
      `SELECT * FROM ${SchemaModel.TABLE} WHERE slug = $1 AND workspace_id = $2`,
      [slug, workspaceId]
    );
    return result.rows[0] || null;
  }

  async create(data: CreateSchemaDTO): Promise<Schema> {
    const slug = this.generateSlug(data.name);

    const result = await this.db.query(
      `INSERT INTO ${SchemaModel.TABLE}
       (name, slug, description, schema_type, content, raw_content, owner_id, workspace_id,
        parent_schema_id, tags, metadata, validation_rules)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        data.name,
        slug,
        data.description,
        data.schema_type,
        JSON.stringify(data.content),
        data.raw_content,
        data.owner_id,
        data.workspace_id,
        data.parent_schema_id || null,
        data.tags || [],
        JSON.stringify(data.metadata || {}),
        JSON.stringify(data.validation_rules || {}),
      ]
    );
    return result.rows[0];
  }

  async update(id: string, data: UpdateSchemaDTO): Promise<Schema | null> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        if (key === "content" || key === "metadata" || key === "validation_rules") {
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
      `UPDATE ${SchemaModel.TABLE}
       SET ${fields.join(", ")}
       WHERE id = $${paramIndex}
       RETURNING *`,
      values
    );
    return result.rows[0] || null;
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE ${SchemaModel.TABLE} SET is_deprecated = true, updated_at = NOW() WHERE id = $1`,
      [id]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async publish(id: string): Promise<Schema | null> {
    const result = await this.db.query(
      `UPDATE ${SchemaModel.TABLE}
       SET is_published = true, published_at = NOW(), updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id]
    );
    return result.rows[0] || null;
  }

  async unpublish(id: string): Promise<Schema | null> {
    const result = await this.db.query(
      `UPDATE ${SchemaModel.TABLE}
       SET is_published = false, published_at = NULL, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id]
    );
    return result.rows[0] || null;
  }

  async incrementDownloadCount(id: string): Promise<void> {
    await this.db.query(
      `UPDATE ${SchemaModel.TABLE} SET download_count = download_count + 1 WHERE id = $1`,
      [id]
    );
  }

  async toggleStar(schemaId: string, userId: string): Promise<boolean> {
    const existing = await this.db.query(
      `SELECT id FROM schema_stars WHERE schema_id = $1 AND user_id = $2`,
      [schemaId, userId]
    );

    if (existing.rows.length > 0) {
      await this.db.query(
        `DELETE FROM schema_stars WHERE schema_id = $1 AND user_id = $2`,
        [schemaId, userId]
      );
      await this.db.query(
        `UPDATE ${SchemaModel.TABLE} SET star_count = star_count - 1 WHERE id = $1`,
        [schemaId]
      );
      return false;
    } else {
      await this.db.query(
        `INSERT INTO schema_stars (schema_id, user_id) VALUES ($1, $2)`,
        [schemaId, userId]
      );
      await this.db.query(
        `UPDATE ${SchemaModel.TABLE} SET star_count = star_count + 1 WHERE id = $1`,
        [schemaId]
      );
      return true;
    }
  }

  async createVersion(data: {
    schema_id: string;
    version: string;
    content: Record<string, unknown>;
    raw_content: string;
    change_log: string;
    created_by: string;
  }): Promise<SchemaVersion> {
    const result = await this.db.query(
      `INSERT INTO ${SchemaModel.VERSIONS_TABLE}
       (schema_id, version, content, raw_content, change_log, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [data.schema_id, data.version, JSON.stringify(data.content), data.raw_content, data.change_log, data.created_by]
    );

    await this.db.query(
      `UPDATE ${SchemaModel.TABLE} SET version = $1, updated_at = NOW() WHERE id = $2`,
      [data.version, data.schema_id]
    );

    return result.rows[0];
  }

  async getVersions(schemaId: string): Promise<SchemaVersion[]> {
    const result = await this.db.query(
      `SELECT * FROM ${SchemaModel.VERSIONS_TABLE} WHERE schema_id = $1 ORDER BY created_at DESC`,
      [schemaId]
    );
    return result.rows;
  }

  async getVersion(schemaId: string, version: string): Promise<SchemaVersion | null> {
    const result = await this.db.query(
      `SELECT * FROM ${SchemaModel.VERSIONS_TABLE} WHERE schema_id = $1 AND version = $2`,
      [schemaId, version]
    );
    return result.rows[0] || null;
  }

  async getPopular(limit: number = 10): Promise<Schema[]> {
    const result = await this.db.query(
      `SELECT * FROM ${SchemaModel.TABLE}
       WHERE is_published = true AND is_deprecated = false
       ORDER BY star_count DESC, download_count DESC
       LIMIT $1`,
      [limit]
    );
    return result.rows;
  }

  async getRecent(limit: number = 10): Promise<Schema[]> {
    const result = await this.db.query(
      `SELECT * FROM ${SchemaModel.TABLE}
       WHERE is_published = true AND is_deprecated = false
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    );
    return result.rows;
  }

  async getByTag(tag: string, page: number = 1, limit: number = 20): Promise<{ schemas: Schema[]; total: number }> {
    const offset = (page - 1) * limit;

    const countResult = await this.db.query(
      `SELECT COUNT(*) as total FROM ${SchemaModel.TABLE}
       WHERE $1 = ANY(tags) AND is_published = true AND is_deprecated = false`,
      [tag]
    );
    const total = parseInt(countResult.rows[0].total);

    const result = await this.db.query(
      `SELECT * FROM ${SchemaModel.TABLE}
       WHERE $1 = ANY(tags) AND is_published = true AND is_deprecated = false
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [tag, limit, offset]
    );

    return { schemas: result.rows, total };
  }

  async compareVersions(schemaId: string, v1: string, v2: string): Promise<{ version1: SchemaVersion; version2: SchemaVersion } | null> {
    const [ver1, ver2] = await Promise.all([
      this.getVersion(schemaId, v1),
      this.getVersion(schemaId, v2),
    ]);

    if (!ver1 || !ver2) return null;
    return { version1: ver1, version2: ver2 };
  }

  async getStats(workspaceId: string): Promise<{
    total: number;
    published: number;
    deprecated: number;
    byType: Record<string, number>;
    totalDownloads: number;
    totalStars: number;
  }> {
    const result = await this.db.query(
      `SELECT
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE is_published = true) as published,
        COUNT(*) FILTER (WHERE is_deprecated = true) as deprecated,
        COALESCE(SUM(download_count), 0) as total_downloads,
        COALESCE(SUM(star_count), 0) as total_stars
       FROM ${SchemaModel.TABLE}
       WHERE workspace_id = $1`,
      [workspaceId]
    );

    const typeResult = await this.db.query(
      `SELECT schema_type, COUNT(*) as count
       FROM ${SchemaModel.TABLE}
       WHERE workspace_id = $1 AND is_deprecated = false
       GROUP BY schema_type`,
      [workspaceId]
    );

    const byType: Record<string, number> = {};
    for (const row of typeResult.rows) {
      byType[row.schema_type] = parseInt(row.count);
    }

    const stats = result.rows[0];
    return {
      total: parseInt(stats.total),
      published: parseInt(stats.published),
      deprecated: parseInt(stats.deprecated),
      byType,
      totalDownloads: parseInt(stats.total_downloads),
      totalStars: parseInt(stats.total_stars),
    };
  }
}

export default SchemaModel;
