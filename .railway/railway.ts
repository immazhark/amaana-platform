import { bucket, defineRailway, github, project, service } from "railway/iac";

export default defineRailway(() => {
  const indexedEclairHAAR = bucket("indexed-eclair-hAAR", { region: "iad" });
  const amaanaPublicMedia = bucket("amaana-public-media", { region: "iad" });
  const amaanaAssistanceStaging = bucket("amaana-assistance-staging", { region: "sin" });
  const amaanaPlatform = service("amaana-platform", {
    source: github("immazhark/amaana-platform", { branch: "main", checkSuites: false }),
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile", watchPatterns: ["src/**", "public/**", "prisma/**", "package.json", "package-lock.json", "next.config.ts", "tsconfig.json", "postcss.config.mjs", "Dockerfile"] },
    healthcheck: "/api/health/ready",
    healthcheckTimeout: 300,
    preDeploy: "node prisma/railway-predeploy.mjs",
    replicas: { "asia-southeast1-eqsg3a": 1 },
    deploy: { preDeployTimeoutSeconds: 300, restartPolicyMaxRetries: 3, sleepApplication: true },
    domains: ["amaanafoundation.org"],
  });
  const amaanaNotificationCron = service("amaana-notification-cron", {
    // cronSchedule from CaC: "*/5 * * * *"
    source: github("immazhark/amaana-platform", { branch: "main", checkSuites: false, rootDirectory: "/ops/notification-cron" }),
    build: { buildCommand: "echo 'Notification worker: no Next.js build required'", buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile", watchPatterns: ["/ops/notification-cron/**"] },
    start: "node run.mjs",
    replicas: { "iad": 1 },
    deploy: { cronSchedule: "*/5 * * * *", restartPolicyType: "NEVER" },
  });
  const amaanaRebuildPreview = service("amaana-rebuild-preview", {
    source: github("immazhark/amaana-platform", { branch: "phase-public-site-rebuild", commitSha: "974e925f0c53366e6525bfd7d7763b18d067692c" }),
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile", watchPatterns: ["src/**", "public/**", "prisma/**", "package.json", "package-lock.json", "next.config.ts", "tsconfig.json", "postcss.config.mjs", "Dockerfile"] },
    healthcheck: "/api/health/ready",
    healthcheckTimeout: 300,
    preDeploy: "node prisma/railway-predeploy.mjs",
    replicas: { "iad": 1 },
    deploy: { preDeployTimeoutSeconds: 300, restartPolicyMaxRetries: 3, sleepApplication: true },
  });

  return project("amaana-platform-staging", {
    variables: { managed: false },
    resources: [amaanaPlatform, amaanaNotificationCron, amaanaRebuildPreview, indexedEclairHAAR, amaanaPublicMedia, amaanaAssistanceStaging],
  });
});
