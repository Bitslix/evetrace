import { closeComputePool } from "./compute/pool";
import { createContext } from "./context";
import { jobs } from "./jobs";
import { Runner } from "./runner";

const ctx = createContext();
const runner = new Runner(ctx, jobs);

process.on("SIGINT", () => runner.stop());
process.on("SIGTERM", () => runner.stop());

ctx.log(`[worker] started (${ctx.isDev ? "development" : "production"}), ${jobs.length} job types`);
runner.startSchedules();
await runner.loop();
await closeComputePool();
ctx.db.$client.close();
ctx.log("[worker] stopped");
