import { promises as fs } from "fs";
import path from "path";
import mysql from "mysql2/promise";

export function createPool({ host, port, user, password, database, socketPath }) {
    return mysql.createPool({
        host,
        socketPath,
        port: Number(port || 3306),
        user,
        password,
        database,
        connectionLimit: 10,
        waitForConnections: true,
        multipleStatements: true,
        namedPlaceholders: false,
        timezone: "Z",
        decimalNumbers: true,
    });
}

export async function exec(pool, sql) {
    await pool.query(sql);
}

export async function run(pool, sql, params = []) {
    const [result] = await pool.execute(sql, params);
    return result;
}

export async function get(pool, sql, params = []) {
    const [rows] = await pool.execute(sql, params);
    return rows?.[0] ?? null;
}

export async function all(pool, sql, params = []) {
    const [rows] = await pool.execute(sql, params);
    return rows ?? [];
}

async function ensureMigrationsTable(pool) {
    await exec(
        pool,
        `
        CREATE TABLE IF NOT EXISTS migrations (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            name VARCHAR(255) NOT NULL,
            applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            PRIMARY KEY (id),
            UNIQUE KEY uniq_migrations_name (name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `
    );
}

export async function migrate(pool, { migrationsDir }) {
    await ensureMigrationsTable(pool);

    const files = (await fs.readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();
    for (const name of files) {
        const already = await get(pool, "SELECT 1 AS ok FROM migrations WHERE name = ? LIMIT 1", [name]);
        if (already?.ok) continue;
        const sql = await fs.readFile(path.join(migrationsDir, name), "utf-8");
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            await conn.query(sql);
            await conn.execute("INSERT INTO migrations(name) VALUES (?)", [name]);
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    }
}

export async function initDb({ mysqlConfig, migrationsDir }) {
    const pool = createPool(mysqlConfig);
    await migrate(pool, { migrationsDir });
    return pool;
}
