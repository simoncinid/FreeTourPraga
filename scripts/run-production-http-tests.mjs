import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";
import { randomBytes, scryptSync } from "node:crypto";
import { PrismaClient } from "@prisma/client";
const base = new URL(
  process.env.DATABASE_URL ||
    `postgresql://${process.env.USER}@localhost:5432/postgres`,
);
if (!["localhost", "127.0.0.1"].includes(base.hostname))
  throw Error("Il collaudo produzione è consentito solo su PostgreSQL locale.");
base.pathname = "/postgres";
const databaseName = `ftp_test_http_${randomBytes(6).toString("hex")}`;
const testUrl = new URL(base);
testUrl.pathname = "/" + databaseName;
const admin = new PrismaClient({
  datasources: { db: { url: base.toString() } },
});
const salt = randomBytes(16).toString("hex"),
  passwordHash = `${salt}:${scryptSync("PragaLocale!2026", salt, 64).toString("hex")}`;
const smtpTemp = await mkdtemp(join(tmpdir(), "ftp-smtp-"));
const certPath = join(smtpTemp, "cert.pem"),
  keyPath = join(smtpTemp, "key.pem");
const certResult = spawnSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    keyPath,
    "-out",
    certPath,
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=DNS:localhost,IP:127.0.0.1",
  ],
  { stdio: "ignore" },
);
if (certResult.status !== 0)
  throw Error("Cannot generate isolated SMTP test certificate");
const capturedEmails = [];
const smtp = new SMTPServer({
  key: await readFile(keyPath),
  cert: await readFile(certPath),
  authOptional: true,
  disabledCommands: ["AUTH"],
  onData(stream, session, callback) {
    const chunks = [];
    stream.on("data", (data) => chunks.push(data));
    stream.on("end", () => {
      if (!session.secure)
        return callback(Error("STARTTLS required in SMTP test"));
      capturedEmails.push(Buffer.concat(chunks));
      callback();
    });
    stream.on("error", callback);
  },
});
await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
const smtpPort = smtp.server.address().port;
const uwtRecipients = ["staff@example.com", "uwt@example.com", "archive@example.com"];
const env = {
  ...process.env,
  NODE_ENV: "production",
  SITE_PREVIEW: "false",
  DATABASE_URL: testUrl.toString(),
  PLATFORM_STORAGE: "postgres",
  NEXT_DIST_DIR: ".next-http",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3101",
  SESSION_SECRET: randomBytes(48).toString("base64url"),
  BOOKING_LINK_SECRET: randomBytes(48).toString("base64url"),
  STAFF_USERS: JSON.stringify([
    { email: "admin@freetourpraga.local", role: "admin", passwordHash },
    { email: "operator@freetourpraga.local", role: "operator", passwordHash },
  ]),
  STRIPE_SECRET_KEY: "",
  RESEND_API_KEY: "",
  UWT_BOOKING_EMAILS: uwtRecipients.join(","),
  SMTP_HOST: "localhost",
  SMTP_PORT: String(smtpPort),
  SMTP_FROM: "FreeTourPraga QA <no-reply@example.com>",
  SMTP_USER: "",
  NODE_EXTRA_CA_CERTS: certPath,
  IMAP_HOST: "",
  TWILIO_CONTENT_SID: "",
  CRON_SECRET: randomBytes(32).toString("hex"),
};
async function run(command, args, childEnv = env) {
  await new Promise((resolve, reject) => {
    const p = spawn(command, args, { env: childEnv, stdio: "inherit" });
    p.once("error", reject);
    p.once("exit", (code) =>
      code === 0 ? resolve() : reject(Error(`${command} ${args[0]}: ${code}`)),
    );
  });
}
async function resetTestLimits() {
  assert.match(testUrl.pathname, /^\/ftp_test_http_[a-z0-9_]+$/);
  const qa = new PrismaClient({
    datasources: { db: { url: testUrl.toString() } },
  });
  try {
    await qa.$executeRaw`UPDATE "PlatformState" SET data = jsonb_set(data, '{rateLimits}', '{}'::jsonb) WHERE id = 'main'`;
    await qa.platformState.deleteMany({ where: { id: "login-rate-limits" } });
  } finally {
    await qa.$disconnect();
  }
}
let server,
  created = false;
try {
  await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
  created = true;
  await run(process.execPath, [
    "node_modules/prisma/build/index.js",
    "migrate",
    "deploy",
  ]);
  await run("npm", ["run", "build"]);
  server = spawn(process.execPath, [".next-http/standalone/server.js"], {
    env: { ...env, PORT: "3101", HOSTNAME: "127.0.0.1" },
    detached: true,
    stdio: ["ignore", "inherit", "inherit"],
  });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw Error("Server produzione QA terminato");
    try {
      if (
        (
          await fetch("http://localhost:3101/api/platform/health", {
            signal: AbortSignal.timeout(1500),
          })
        ).ok
      ) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) throw Error("Server produzione QA non disponibile");
  const testEnv = {
    ...process.env,
    TEST_URL: "http://localhost:3101",
    HTTP_TEST_PRODUCTION: "1",
  };
  await run(process.execPath, ["scripts/http-smoke.mjs"], testEnv);
  await run(process.execPath, ["scripts/http-e2e.mjs"], testEnv);
  if (process.env.RUN_TOUR_PRICE_TESTS === "1") {
    await resetTestLimits();
    await run(process.execPath, ["scripts/tour-price-e2e.mjs"], testEnv);
  }
  if (process.env.RUN_SPECIFICATIONS_TESTS === "1") {
    await resetTestLimits();
    await run(process.execPath, ["scripts/specifications-e2e.mjs"], testEnv);
  }
  if (process.env.RUN_BROWSER_TESTS === "1")
    await run(process.execPath, ["scripts/browser-e2e.mjs"], testEnv);
  await run(process.execPath, [
    "scripts/import-seo-content.mjs",
    "--postgres",
    "--editorial",
    "--apply",
  ]);
  if (process.env.RUN_COMPLETION_TESTS === "1") {
    await run(
      process.execPath,
      [
        "--import",
        "tsx",
        "scripts/apply-specifications-postgres.ts",
        "--apply",
      ],
      { ...env, TEST_POSTGRES: "1" },
    );
    await resetTestLimits();
    await run(
      process.execPath,
      ["scripts/technical-completion-e2e.mjs"],
      testEnv,
    );
    await resetTestLimits();
    await run(process.execPath, ["scripts/format-toolbar-e2e.mjs"], testEnv);
    await resetTestLimits();
    await run(process.execPath, ["scripts/visual-content-e2e.mjs"], testEnv);
  }
  await run(
    process.execPath,
    ["--import", "tsx", "scripts/apply-tour-pages.ts", "--apply"],
    {
      ...env,
      TOUR_PAGES_CONFIRM_DATABASE: databaseName,
      TOUR_PAGES_BACKUP_DIR: smtpTemp,
    },
  );
  for (let i = 0; i < 5; i++) {
    const response = await fetch(
      "http://localhost:3101/api/platform/cron?task=jobs",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
      },
    );
    assert.equal(response.status, 200);
    const result = await response.json();
    if (!result.jobs.length) break;
  }
  const parsedEmails = await Promise.all(
    capturedEmails.map((raw) => simpleParser(raw)),
  );
  const uwtReceipts = parsedEmails.filter((message) =>
    message.subject === "Reserva it.freetourpraga.com italiano",
  );
  assert.ok(uwtReceipts.length >= 2, "SMTP must deliver UWT booking notifications");
  for (const message of uwtReceipts) {
    assert.equal(message.from?.value[0]?.address, "info@it.freetourpraga.com");
    const name = message.text?.match(/^De: (.+)$/m)?.[1];
    const date = message.text?.match(/^Fecha: (.+)$/m)?.[1];
    assert.ok(name && date);
    assert.equal(message.from?.value[0]?.name, `${name}  ${date}`);
    const to = Array.isArray(message.to) ? message.to : [message.to];
    assert.deepEqual(to.flatMap((header) => header.value.map(({ address }) => address)), uwtRecipients);
    assert.deepEqual(
      message.text?.split(/\r?\n\r?\n/, 12).map((line) => line.split(":", 1)[0]),
      [
        "Tour", "De", "Email", "Teléfono", "Fecha", "Hora",
        "Cantidad de personas", "Niños", "Total a pagar",
        "Idioma del Tour", "Afiliado", "Mensaje",
      ],
    );
    assert.ok(message.text?.trimEnd().endsWith(
      "Este e-mail se ha enviado vía FORMULARIO DE RESERVAS desde Free Tour Praga http://freetourpraga.com",
    ));
    assert.match(message.html, /<title>Reserva it\.freetourpraga\.com italiano<\/title>/);
    assert.match(message.html, /<p>Afiliado: [^<]+<\/p><p>Mensaje:/);
    assert.match(message.html, /<p>--<br>\s*Este e-mail se ha enviado vía FORMULARIO DE RESERVAS/);
    assert.doesNotMatch(message.html, /<img\b/i);
  }
  assert.ok(
    parsedEmails.some((message) =>
      message.attachments.some(
        (file) =>
          file.filename?.endsWith(".ics") &&
          file.content.toString().includes("BEGIN:VCALENDAR"),
      ),
    ),
    "SMTP must deliver the actual calendar attachment",
  );
  assert.ok(
    parsedEmails.some(
      (message) =>
        message.text?.includes("Punto d'incontro") &&
        message.html?.includes("gestisci-prenotazione"),
    ),
    "SMTP must deliver booking details and scoped links",
  );
  if (process.env.RUN_COMPLETION_TESTS === "1")
    assert.ok(
      parsedEmails.some(
        (message) =>
          message.text?.includes(
            "QA SOLO TEST: beneficiario e IBAN di esempio",
          ) && message.text?.includes("Pagamento tramite bonifico"),
      ),
      "SMTP must include the bank-transfer instructions frozen at checkout",
    );
  console.log(
    `PASS SMTP: ${parsedEmails.length} messages received by isolated STARTTLS server; booking HTML and ICS attachments verified. No internet email sent.`,
  );
  await run(
    process.execPath,
    ["scripts/check-seo.mjs", "--url", "http://localhost:3101"],
    testEnv,
  );
  console.log(
    "PASS: production build + isolated PostgreSQL + complete HTTP workflows. External services disabled.",
  );
} finally {
  if (server) {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (created)
    await admin.$executeRawUnsafe(
      `DROP DATABASE "${databaseName}" WITH (FORCE)`,
    );
  await admin.$disconnect();
  await new Promise((resolve) => smtp.close(resolve));
  await rm(smtpTemp, { recursive: true, force: true });
}
