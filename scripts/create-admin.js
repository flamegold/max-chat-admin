import "dotenv/config";
import bcrypt from "bcryptjs";
import { createPool } from "../db/connection.js";

const username = process.argv[2] || "";
if (process.stdin.isTTY || !/^[a-zA-Z0-9_.-]{1,64}$/.test(username)) {
    console.error("Usage: provide a password over stdin to npm run admin:create -- USERNAME");
    process.exit(2);
}
let password = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) {
    password += chunk;
    if (Buffer.byteLength(password) > 74) throw new Error("Password is too long");
}
password = password.replace(/\r?\n$/, "");
if ([...password].length < 16 || Buffer.byteLength(password) > 72 ||
    !/\p{Lu}/u.test(password) || !/\p{Ll}/u.test(password) ||
    !/\d/.test(password) || !/[^\p{L}\p{N}\s]/u.test(password)) {
    throw new Error("Use at least 16 characters, with uppercase, lowercase, a digit and a symbol");
}
const db = createPool({
    socketPath: process.env.MYSQL_SOCKET || undefined,
    host: process.env.MYSQL_HOST || "127.0.0.1",
    port: process.env.MYSQL_PORT || 3306,
    user: process.env.MYSQL_USER || "botinfo",
    password: process.env.MYSQL_PASSWORD || "",
    database: process.env.MYSQL_DATABASE || "max_chat_admin",
});
try {
    const hash = await bcrypt.hash(password, 12);
    await db.execute("INSERT INTO users (username, password_hash) VALUES (?, ?)", [username, hash]);
    console.log("Account created:", username);
} catch (error) {
    console.error(error.code === "ER_DUP_ENTRY" ? "This username already exists" : "Cannot create account: " + (error.code || "database error"));
    process.exitCode = 1;
} finally {
    await db.end();
}
