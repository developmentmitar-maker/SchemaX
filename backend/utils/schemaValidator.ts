export interface SchemaValidationResult {
  isValid: boolean;
  errors: SchemaValidationError[];
  warnings: SchemaValidationWarning[];
  stats: SchemaStats;
}

export interface SchemaValidationError {
  path: string;
  message: string;
  code: string;
  severity: "error";
}

export interface SchemaValidationWarning {
  path: string;
  message: string;
  code: string;
  severity: "warning";
}

export interface SchemaStats {
  totalProperties: number;
  requiredProperties: number;
  optionalProperties: number;
  nestedDepth: number;
  hasRecursion: boolean;
  typeDistribution: Record<string, number>;
}

export function validateJsonSchema(schema: unknown): SchemaValidationResult {
  const errors: SchemaValidationError[] = [];
  const warnings: SchemaValidationWarning[] = [];
  const stats: SchemaStats = {
    totalProperties: 0,
    requiredProperties: 0,
    optionalProperties: 0,
    nestedDepth: 0,
    hasRecursion: false,
    typeDistribution: {},
  };

  if (typeof schema !== "object" || schema === null) {
    errors.push({
      path: "$",
      message: "Schema must be a non-null object",
      code: "INVALID_ROOT",
      severity: "error",
    });
    return { isValid: false, errors, warnings, stats };
  }

  const schemaObj = schema as Record<string, unknown>;

  if (!schemaObj.type && !schemaObj.$ref && !schemaObj.oneOf && !schemaObj.anyOf && !schemaObj.allOf) {
    warnings.push({
      path: "$",
      message: "Schema should define a type, $ref, or composition keyword",
      code: "MISSING_TYPE",
      severity: "warning",
    });
  }

  validateSchemaNode(schemaObj, "$", errors, warnings, stats, 0, new Set());

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    stats,
  };
}

function validateSchemaNode(
  node: Record<string, unknown>,
  path: string,
  errors: SchemaValidationError[],
  warnings: SchemaValidationWarning[],
  stats: SchemaStats,
  depth: number,
  visited: Set<unknown>
): void {
  if (depth > 20) {
    errors.push({
      path,
      message: "Schema exceeds maximum nesting depth of 20",
      code: "MAX_DEPTH_EXCEEDED",
      severity: "error",
    });
    return;
  }

  if (visited.has(node)) {
    stats.hasRecursion = true;
    return;
  }
  visited.add(node);

  stats.nestedDepth = Math.max(stats.nestedDepth, depth);

  const validTypes = ["string", "number", "integer", "boolean", "object", "array", "null"];

  if (node.type) {
    const types = Array.isArray(node.type) ? node.type : [node.type];
    for (const t of types) {
      if (!validTypes.includes(t as string)) {
        errors.push({
          path: `${path}.type`,
          message: `Invalid type "${t}". Must be one of: ${validTypes.join(", ")}`,
          code: "INVALID_TYPE",
          severity: "error",
        });
      } else {
        stats.typeDistribution[t as string] = (stats.typeDistribution[t as string] || 0) + 1;
      }
    }
  }

  if (node.type === "object" && node.properties) {
    const properties = node.properties as Record<string, unknown>;
    const required = (node.required as string[]) || [];

    for (const [propName, propValue] of Object.entries(properties)) {
      stats.totalProperties++;
      if (required.includes(propName)) {
        stats.requiredProperties++;
      } else {
        stats.optionalProperties++;
      }

      if (typeof propValue === "object" && propValue !== null) {
        validateSchemaNode(
          propValue as Record<string, unknown>,
          `${path}.properties.${propName}`,
          errors,
          warnings,
          stats,
          depth + 1,
          visited
        );
      }
    }

    for (const reqProp of required) {
      if (!properties[reqProp]) {
        errors.push({
          path: `${path}.required`,
          message: `Required property "${reqProp}" is not defined in properties`,
          code: "MISSING_REQUIRED_PROPERTY",
          severity: "error",
        });
      }
    }
  }

  if (node.type === "array" && node.items) {
    if (typeof node.items === "object" && node.items !== null) {
      validateSchemaNode(
        node.items as Record<string, unknown>,
        `${path}.items`,
        errors,
        warnings,
        stats,
        depth + 1,
        visited
      );
    }
  }

  if (node.type === "string") {
    if (node.minLength !== undefined && node.maxLength !== undefined) {
      if ((node.minLength as number) > (node.maxLength as number)) {
        errors.push({
          path: `${path}`,
          message: "minLength cannot be greater than maxLength",
          code: "INVALID_LENGTH_CONSTRAINT",
          severity: "error",
        });
      }
    }

    if (node.pattern) {
      try {
        new RegExp(node.pattern as string);
      } catch {
        errors.push({
          path: `${path}.pattern`,
          message: `Invalid regex pattern: ${node.pattern}`,
          code: "INVALID_PATTERN",
          severity: "error",
        });
      }
    }
  }

  if (node.type === "number" || node.type === "integer") {
    if (node.minimum !== undefined && node.maximum !== undefined) {
      if ((node.minimum as number) > (node.maximum as number)) {
        errors.push({
          path: `${path}`,
          message: "minimum cannot be greater than maximum",
          code: "INVALID_RANGE",
          severity: "error",
        });
      }
    }
  }

  const compositionKeywords = ["oneOf", "anyOf", "allOf"] as const;
  for (const keyword of compositionKeywords) {
    if (node[keyword]) {
      const items = node[keyword] as unknown[];
      if (!Array.isArray(items) || items.length === 0) {
        errors.push({
          path: `${path}.${keyword}`,
          message: `${keyword} must be a non-empty array`,
          code: "INVALID_COMPOSITION",
          severity: "error",
        });
      } else {
        for (let i = 0; i < items.length; i++) {
          if (typeof items[i] === "object" && items[i] !== null) {
            validateSchemaNode(
              items[i] as Record<string, unknown>,
              `${path}.${keyword}[${i}]`,
              errors,
              warnings,
              stats,
              depth + 1,
              visited
            );
          }
        }
      }
    }
  }

  if (node.enum) {
    if (!Array.isArray(node.enum) || node.enum.length === 0) {
      errors.push({
        path: `${path}.enum`,
        message: "enum must be a non-empty array",
        code: "INVALID_ENUM",
        severity: "error",
      });
    }

    const uniqueValues = new Set(node.enum.map((v: unknown) => JSON.stringify(v)));
    if (uniqueValues.size !== (node.enum as unknown[]).length) {
      warnings.push({
        path: `${path}.enum`,
        message: "enum contains duplicate values",
        code: "DUPLICATE_ENUM_VALUES",
        severity: "warning",
      });
    }
  }

  if (!node.description && depth === 0) {
    warnings.push({
      path,
      message: "Root schema should have a description",
      code: "MISSING_DESCRIPTION",
      severity: "warning",
    });
  }

  visited.delete(node);
}

export function generateSchemaFromSample(sample: unknown, name: string = "Generated"): Record<string, unknown> {
  const schema: Record<string, unknown> = {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: name,
    description: `Auto-generated schema for ${name}`,
  };

  Object.assign(schema, inferType(sample));
  return schema;
}

function inferType(value: unknown): Record<string, unknown> {
  if (value === null) {
    return { type: "null" };
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return { type: "array", items: {} };
    }

    const itemSchemas = value.map((item) => inferType(item));
    const uniqueTypes = new Set(itemSchemas.map((s) => JSON.stringify(s)));

    if (uniqueTypes.size === 1) {
      return { type: "array", items: itemSchemas[0] };
    }

    return { type: "array", items: { oneOf: Array.from(uniqueTypes).map((t) => JSON.parse(t)) } };
  }

  if (typeof value === "object") {
    const properties: Record<string, unknown> = {};
    const required: string[] = [];

    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      properties[key] = inferType(val);
      if (val !== null && val !== undefined) {
        required.push(key);
      }
    }

    return {
      type: "object",
      properties,
      required: required.length > 0 ? required : undefined,
    };
  }

  switch (typeof value) {
    case "string": {
      const schema: Record<string, unknown> = { type: "string" };
      if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?/.test(value)) {
        schema.format = "date-time";
      } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        schema.format = "email";
      } else if (/^https?:\/\//.test(value)) {
        schema.format = "uri";
      } else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
        schema.format = "uuid";
      }
      return schema;
    }
    case "number":
      return Number.isInteger(value) ? { type: "integer" } : { type: "number" };
    case "boolean":
      return { type: "boolean" };
    default:
      return {};
  }
}

export function mergeSchemas(...schemas: Record<string, unknown>[]): Record<string, unknown> {
  if (schemas.length === 0) return {};
  if (schemas.length === 1) return schemas[0];

  return {
    allOf: schemas,
  };
}

export function diffSchemas(
  oldSchema: Record<string, unknown>,
  newSchema: Record<string, unknown>,
  path: string = "$"
): SchemaDiff[] {
  const diffs: SchemaDiff[] = [];

  const oldKeys = new Set(Object.keys(oldSchema));
  const newKeys = new Set(Object.keys(newSchema));

  for (const key of newKeys) {
    if (!oldKeys.has(key)) {
      diffs.push({
        path: `${path}.${key}`,
        type: "added",
        newValue: newSchema[key],
      });
    }
  }

  for (const key of oldKeys) {
    if (!newKeys.has(key)) {
      diffs.push({
        path: `${path}.${key}`,
        type: "removed",
        oldValue: oldSchema[key],
      });
    }
  }

  for (const key of oldKeys) {
    if (newKeys.has(key)) {
      const oldVal = oldSchema[key];
      const newVal = newSchema[key];

      if (typeof oldVal === "object" && typeof newVal === "object" && oldVal !== null && newVal !== null) {
        diffs.push(
          ...diffSchemas(
            oldVal as Record<string, unknown>,
            newVal as Record<string, unknown>,
            `${path}.${key}`
          )
        );
      } else if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
        diffs.push({
          path: `${path}.${key}`,
          type: "changed",
          oldValue: oldVal,
          newValue: newVal,
        });
      }
    }
  }

  return diffs;
}

export interface SchemaDiff {
  path: string;
  type: "added" | "removed" | "changed";
  oldValue?: unknown;
  newValue?: unknown;
}
