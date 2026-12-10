import { mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createContext } from "./context";
import { jobs, jobsByType } from "./jobs";
import { Runner } from "./runner";
import { seed } from "./seed";

const [command, ...args] = process.argv.slice(2);

const usage = `evetrace worker CLI

  pnpm worker run <job-type> [json-payload]      run one job immediately (no queue)
  pnpm worker enqueue <job-type> [json-payload]  put a job on the queue
  pnpm worker status                             queue statistics per job type
  pnpm worker jobs                               list known job types
  pnpm worker backup <file>                      consistent copy of the database, safe while running,
                                                 checked with PRAGMA quick_check
  pnpm worker seed --corp <id> | --alliance <id> | --character <id>
                   [--depth 1|2] [--pages 2] [--max-members 500]
                                                 crawl one entity + its members completely (dev data)

Job types: ${jobs.map((j) => j.type).join(", ")}
`;

async function main() {
  if (!command || command === "help") return console.log(usage);
  const ctx = createContext();
  try {
    switch (command) {
      case "run": {
        const def = jobsByType.get(args[0] ?? "");
        if (!def) throw new Error(`Unknown job type "${args[0]}"`);
        const payload = args[1] ? JSON.parse(args[1]) : {};
        await new Runner(ctx, jobs).execute(def, { id: -1, type: def.type, payload, attempts: 1 });
        break;
      }
      case "enqueue": {
        if (!args[0]) throw new Error("job type missing");
        ctx.queue.enqueue(args[0], args[1] ? JSON.parse(args[1]) : {}, { priority: 10 });
        console.log(`enqueued ${args[0]}`);
        break;
      }
      case "status":
        console.table(ctx.queue.stats());
        break;
      case "seed": {
        const flag = (name: string) => {
          const i = args.indexOf(`--${name}`);
          return i >= 0 && args[i + 1] ? Number(args[i + 1]) : undefined;
        };
        const opts = {
          corp: flag("corp"),
          alliance: flag("alliance"),
          character: flag("character"),
          depth: flag("depth") ?? 1,
          pages: flag("pages") ?? 2,
          maxMembers: flag("max-members") ?? 500,
        };
        if (!opts.corp && !opts.alliance && !opts.character)
          throw new Error("seed needs --corp, --alliance or --character");
        await seed(ctx, opts);
        break;
      }
      case "backup": {
        if (!args[0]) throw new Error("backup needs a target file, e.g. backups/evetrace.db");
        // pnpm runs this from apps/worker; resolve the path against where the command was typed.
        const target = resolve(process.env.INIT_CWD ?? process.cwd(), args[0]);
        mkdirSync(dirname(target), { recursive: true });
        const t = Date.now();
        // SQLite's online backup API. After the first step it copies everything in one: a backup
        // taken in small steps starts over whenever the running worker writes, and on a busy
        // database of several GB it might never finish. One step reads a single snapshot; in WAL
        // mode the worker keeps writing meanwhile.
        await ctx.db.$client.backup(target, { progress: () => 2 ** 30 });
        const mb = (statSync(target).size / 1048576).toFixed(1);
        console.log(`backup written to ${target} (${mb} MB in ${((Date.now() - t) / 1000).toFixed(1)} s)`);
        // A backup that cannot be opened is no backup: check the copy, never the live database.
        // Opened with the driver of the live connection (the worker has no direct dependency on it).
        const Driver = ctx.db.$client.constructor as new (
          file: string,
          options: { readonly: boolean; fileMustExist: boolean },
        ) => typeof ctx.db.$client;
        const copy = new Driver(target, { readonly: true, fileMustExist: true });
        try {
          const rows = copy.pragma("quick_check") as { quick_check: string }[];
          const result = rows.map((r) => r.quick_check);
          if (result.length !== 1 || result[0] !== "ok")
            throw new Error(`backup check failed: ${result.slice(0, 5).join("; ")}`);
          console.log("backup check: ok");
        } finally {
          copy.close();
        }
        break;
      }
      case "jobs":
        console.table(
          jobs.map((j) => ({ type: j.type, schedule: j.schedule ?? "-", concurrency: j.concurrency })),
        );
        break;
      default:
        console.log(usage);
        process.exitCode = 1;
    }
  } finally {
    ctx.db.$client.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
