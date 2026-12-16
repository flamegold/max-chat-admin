import dotenv from "dotenv";
import { createPool } from "../db/connection.js";
import { getUserByUsername } from "../models/users.js";
import { createTwofaClient } from "../controllers/twofa.js";
dotenv.config();
const [mode, username] = process.argv.slice(2);
if (!["link", "status", "recovery"].includes(mode) || !username) {
    console.error("Usage: node scripts/max-2fa-admin.js {status|link|recovery} USERNAME");
    process.exit(2);
}
const hub = createTwofaClient({base:process.env.BOTINFO_TWOFA_URL,secret:process.env.BOTINFO_TWOFA_SECRET || ""});
const db = createPool({socketPath:process.env.MYSQL_SOCKET || undefined,host:process.env.MYSQL_HOST || "127.0.0.1",port:process.env.MYSQL_PORT || 3306,
    user:process.env.MYSQL_USER || "botinfo",password:process.env.MYSQL_PASSWORD || "",database:process.env.MYSQL_DATABASE || "max_chat_admin"});
try {
    const user = await getUserByUsername(db, username);
    if (!user) throw new Error("User not found");
    const id = String(user.id);
    const status = await hub("GET", "/link/status?user_id=" + encodeURIComponent(id));
    if (!status.ok) throw new Error("MAX hub status unavailable");
    if (mode === "status") console.log(status.linked ? "linked" : "not linked");
    if (mode === "link") {
        if (status.linked) throw new Error("Already linked; do not overwrite the enrolled MAX account");
        const response = await hub("POST", "/link/start", {user_id:id,user_label:user.display_name || user.username});
        if (!response.ok || !response.link_url) throw new Error("Cannot issue MAX enrolment link");
        console.log(response.link_url);
    }
    if (mode === "recovery") {
        if (!status.linked) throw new Error("MAX is not linked");
        const response = await hub("POST", "/recovery/generate", {user_id:id});
        if (!response.ok || !Array.isArray(response.codes)) throw new Error("Cannot issue recovery codes");
        console.log(response.codes.join("\n"));
    }
} catch (error) { console.error(error.message);process.exitCode=1; }
finally { await db.end(); }
