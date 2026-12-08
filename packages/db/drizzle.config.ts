import { defineConfig } from "drizzle-kit";
import { resolveDatabasePath } from "./src/paths";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dbCredentials: {
    url: resolveDatabasePath(),
  },
});
