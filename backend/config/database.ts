import { Pool, PoolConfig } from "pg";

interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
  ssl: boolean | object;
}

const environments: Record<string, DatabaseConfig> = {
  development: {
    host: process.env.DB_HOST || "localhost",
    port: parseInt(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME || "schemax_dev",
    user: process.env.DB_USER || "postgres",
    password: process.env.DB_PASSWORD || "",
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
    ssl: false,
  },
  test: {
    host: process.env.DB_HOST || "localhost",
    port: parseInt(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME || "schemax_test",
    user: process.env.DB_USER || "postgres",
    password: process.env.DB_PASSWORD || "",
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
    ssl: false,
  },
  production: {
    host: process.env.DB_HOST || "",
    port: parseInt(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME || "schemax_prod",
    user: process.env.DB_USER || "",
    password: process.env.DB_PASSWORD || "",
    max: 50,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    ssl: { rejectUnauthorized: false },
  },
};

const env = process.env.NODE_ENV || "development";
const config = environments[env];

class Database {
  private static instance: Database;
  private pool: Pool;
  private isConnected: boolean = false;

  private constructor(poolConfig: PoolConfig) {
    this.pool = new Pool(poolConfig);

    this.pool.on("error", (err) => {
      console.error("Unexpected error on idle database client", err);
      this.isConnected = false;
    });

    this.pool.on("connect", () => {
      this.isConnected = true;
    });
  }

  static getInstance(): Database {
    if (!Database.instance) {
      Database.instance = new Database(config);
    }
    return Database.instance;
  }

  getPool(): Pool {
    return this.pool;
  }

  async query(text: string, params?: unknown[]) {
    const start = Date.now();
    const result = await this.pool.query(text, params);
    const duration = Date.now() - start;
    console.log("Executed query", { text: text.substring(0, 100), duration, rows: result.rowCount });
    return result;
  }

  async getClient() {
    const client = await this.pool.connect();
    const release = client.release.bind(client);
    const timeout = setTimeout(() => {
      console.error("A client has been checked out for more than 5 seconds!");
    }, 5000);

    client.release = () => {
      clearTimeout(timeout);
      return release();
    };

    return client;
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.pool.query("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
    this.isConnected = false;
  }

  getStatus() {
    return {
      connected: this.isConnected,
      totalCount: this.pool.totalCount,
      idleCount: this.pool.idleCount,
      waitingCount: this.pool.waitingCount,
    };
  }
}

export default Database;
export { config, environments };
