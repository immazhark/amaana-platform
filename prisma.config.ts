import { defineConfig } from "prisma/config";

// Prisma 7: the CLI reads the connection from here, not from schema.prisma.
// generate and validate need no connection, so a missing URL must not fail them; migrate fails clearly without one.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
