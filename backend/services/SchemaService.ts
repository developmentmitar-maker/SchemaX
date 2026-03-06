import SchemaModel, { CreateSchemaDTO, UpdateSchemaDTO, Schema, SchemaVersion } from "../models/Schema";
import { AuditLogModel } from "../models/AuditLog";
import { NotificationModel } from "../models/AuditLog";
import { validateJsonSchema, generateSchemaFromSample, diffSchemas } from "../utils/schemaValidator";
import type { SchemaValidationResult, SchemaDiff } from "../utils/schemaValidator";

export interface SchemaSearchFilters {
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
}

class SchemaService {
  private schemaModel = new SchemaModel();
  private auditLogModel = new AuditLogModel();
  private notificationModel = new NotificationModel();

  async listSchemas(filters: SchemaSearchFilters): Promise<{
    schemas: Schema[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = filters.page || 1;
    const limit = Math.min(filters.limit || 20, 100);

    const { schemas, total } = await this.schemaModel.findAll({
      ...filters,
      page,
      limit,
    });

    return {
      schemas,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getSchema(id: string): Promise<Schema> {
    const schema = await this.schemaModel.findById(id);
    if (!schema) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }
    return schema;
  }

  async getSchemaBySlug(slug: string, workspaceId: string): Promise<Schema> {
    const schema = await this.schemaModel.findBySlug(slug, workspaceId);
    if (!schema) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }
    return schema;
  }

  async createSchema(
    data: CreateSchemaDTO,
    userId: string,
    ipAddress: string = "",
    userAgent: string = ""
  ): Promise<Schema> {
    if (data.content && Object.keys(data.content).length > 0) {
      const validationResult = validateJsonSchema(data.content);
      if (!validationResult.isValid) {
        throw new SchemaServiceError(
          "INVALID_SCHEMA",
          `Schema validation failed: ${validationResult.errors.map((e) => e.message).join(", ")}`
        );
      }
    }

    const schema = await this.schemaModel.create(data);

    await this.schemaModel.createVersion({
      schema_id: schema.id,
      version: "1.0.0",
      content: schema.content,
      raw_content: schema.raw_content,
      change_log: "Initial version",
      created_by: userId,
    });

    await this.auditLogModel.create({
      user_id: userId,
      workspace_id: data.workspace_id,
      action: "schema.created",
      resource_type: "schema",
      resource_id: schema.id,
      details: { name: schema.name, type: schema.schema_type },
      ip_address: ipAddress,
      user_agent: userAgent,
    });

    return schema;
  }

  async updateSchema(
    id: string,
    data: UpdateSchemaDTO,
    userId: string,
    ipAddress: string = "",
    userAgent: string = ""
  ): Promise<Schema> {
    const existing = await this.schemaModel.findById(id);
    if (!existing) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }

    if (data.content && Object.keys(data.content).length > 0) {
      const validationResult = validateJsonSchema(data.content);
      if (!validationResult.isValid) {
        throw new SchemaServiceError(
          "INVALID_SCHEMA",
          `Schema validation failed: ${validationResult.errors.map((e) => e.message).join(", ")}`
        );
      }
    }

    const updated = await this.schemaModel.update(id, data);
    if (!updated) {
      throw new SchemaServiceError("UPDATE_FAILED", "Failed to update schema");
    }

    await this.auditLogModel.create({
      user_id: userId,
      workspace_id: existing.workspace_id,
      action: "schema.updated",
      resource_type: "schema",
      resource_id: id,
      details: { fields: Object.keys(data) },
      ip_address: ipAddress,
      user_agent: userAgent,
    });

    return updated;
  }

  async deleteSchema(
    id: string,
    userId: string,
    ipAddress: string = "",
    userAgent: string = ""
  ): Promise<void> {
    const existing = await this.schemaModel.findById(id);
    if (!existing) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }

    await this.schemaModel.delete(id);

    await this.auditLogModel.create({
      user_id: userId,
      workspace_id: existing.workspace_id,
      action: "schema.deleted",
      resource_type: "schema",
      resource_id: id,
      details: { name: existing.name },
      ip_address: ipAddress,
      user_agent: userAgent,
    });
  }

  async publishSchema(
    id: string,
    userId: string,
    ipAddress: string = "",
    userAgent: string = ""
  ): Promise<Schema> {
    const schema = await this.schemaModel.findById(id);
    if (!schema) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }

    if (schema.is_published) {
      throw new SchemaServiceError("ALREADY_PUBLISHED", "Schema is already published");
    }

    const validationResult = validateJsonSchema(schema.content);
    if (!validationResult.isValid) {
      throw new SchemaServiceError(
        "INVALID_SCHEMA",
        "Schema must be valid before publishing"
      );
    }

    const published = await this.schemaModel.publish(id);
    if (!published) {
      throw new SchemaServiceError("PUBLISH_FAILED", "Failed to publish schema");
    }

    await this.auditLogModel.create({
      user_id: userId,
      workspace_id: schema.workspace_id,
      action: "schema.published",
      resource_type: "schema",
      resource_id: id,
      details: { name: schema.name, version: schema.version },
      ip_address: ipAddress,
      user_agent: userAgent,
    });

    return published;
  }

  async unpublishSchema(id: string, userId: string): Promise<Schema> {
    const schema = await this.schemaModel.findById(id);
    if (!schema) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }

    const unpublished = await this.schemaModel.unpublish(id);
    if (!unpublished) {
      throw new SchemaServiceError("UNPUBLISH_FAILED", "Failed to unpublish schema");
    }

    return unpublished;
  }

  async createVersion(
    schemaId: string,
    data: { version: string; content: Record<string, unknown>; raw_content: string; change_log: string },
    userId: string
  ): Promise<SchemaVersion> {
    const schema = await this.schemaModel.findById(schemaId);
    if (!schema) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }

    const existingVersion = await this.schemaModel.getVersion(schemaId, data.version);
    if (existingVersion) {
      throw new SchemaServiceError("VERSION_EXISTS", `Version ${data.version} already exists`);
    }

    if (data.content && Object.keys(data.content).length > 0) {
      const validationResult = validateJsonSchema(data.content);
      if (!validationResult.isValid) {
        throw new SchemaServiceError(
          "INVALID_SCHEMA",
          `Schema validation failed: ${validationResult.errors.map((e) => e.message).join(", ")}`
        );
      }
    }

    const version = await this.schemaModel.createVersion({
      schema_id: schemaId,
      version: data.version,
      content: data.content,
      raw_content: data.raw_content,
      change_log: data.change_log,
      created_by: userId,
    });

    await this.schemaModel.update(schemaId, {
      content: data.content,
      raw_content: data.raw_content,
    });

    return version;
  }

  async getVersions(schemaId: string): Promise<SchemaVersion[]> {
    const schema = await this.schemaModel.findById(schemaId);
    if (!schema) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }
    return this.schemaModel.getVersions(schemaId);
  }

  async compareVersions(
    schemaId: string,
    version1: string,
    version2: string
  ): Promise<{ diffs: SchemaDiff[]; version1: SchemaVersion; version2: SchemaVersion }> {
    const result = await this.schemaModel.compareVersions(schemaId, version1, version2);
    if (!result) {
      throw new SchemaServiceError("VERSION_NOT_FOUND", "One or both versions not found");
    }

    const diffs = diffSchemas(
      result.version1.content as Record<string, unknown>,
      result.version2.content as Record<string, unknown>
    );

    return {
      diffs,
      version1: result.version1,
      version2: result.version2,
    };
  }

  async validateSchema(content: unknown): Promise<SchemaValidationResult> {
    return validateJsonSchema(content);
  }

  async generateFromSample(sample: unknown, name: string): Promise<Record<string, unknown>> {
    return generateSchemaFromSample(sample, name);
  }

  async toggleStar(schemaId: string, userId: string): Promise<{ starred: boolean }> {
    const schema = await this.schemaModel.findById(schemaId);
    if (!schema) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }

    const starred = await this.schemaModel.toggleStar(schemaId, userId);

    if (starred && schema.owner_id !== userId) {
      await this.notificationModel.create({
        user_id: schema.owner_id,
        type: "schema.starred",
        title: "Schema Starred",
        message: `Someone starred your schema "${schema.name}"`,
        data: { schema_id: schemaId },
      });
    }

    return { starred };
  }

  async downloadSchema(id: string): Promise<{ schema: Schema; content: string }> {
    const schema = await this.schemaModel.findById(id);
    if (!schema) {
      throw new SchemaServiceError("SCHEMA_NOT_FOUND", "Schema not found");
    }

    await this.schemaModel.incrementDownloadCount(id);

    return {
      schema,
      content: schema.raw_content || JSON.stringify(schema.content, null, 2),
    };
  }

  async getPopularSchemas(limit: number = 10): Promise<Schema[]> {
    return this.schemaModel.getPopular(limit);
  }

  async getRecentSchemas(limit: number = 10): Promise<Schema[]> {
    return this.schemaModel.getRecent(limit);
  }

  async getSchemasByTag(tag: string, page: number = 1, limit: number = 20): Promise<{ schemas: Schema[]; total: number }> {
    return this.schemaModel.getByTag(tag, page, limit);
  }

  async getWorkspaceStats(workspaceId: string) {
    return this.schemaModel.getStats(workspaceId);
  }
}

export class SchemaServiceError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "SchemaServiceError";
  }
}

export default SchemaService;
