import { openDb, runMigrations } from "./client";
import { resolveDatabasePath } from "./paths";

const db = openDb();
runMigrations(db);
console.log(`Migrations applied to ${resolveDatabasePath()}`);
db.$client.close();
