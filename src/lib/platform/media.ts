import { randomUUID } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { HttpError, requireStaff, checkOrigin } from "./security";
import { tourImageUrlSchema } from "./validation";
import { database, localMode } from "./store";
export async function uploadMedia(request: Request) {
  await requireStaff(["admin"]);
  checkOrigin(request);
  const maxBytes = 5 * 1024 * 1024;
  const type = request.headers.get("content-type")?.split(";")[0];
  let bytes: Buffer;
  if (type === "application/json") {
    const raw = await readLimited(request, 5000);
    let source: string;
    try {
      source = tourImageUrlSchema.parse(JSON.parse(raw.toString()).source);
    } catch {
      throw new HttpError(400, "URL immagine non autorizzato");
    }
    if (/\.webp$/i.test(new URL(source, "https://local.invalid").pathname)) return { url: source };
    try {
      if (source.startsWith("/")) {
        const filename = `public${source}`;
        if ((await stat(filename)).size > maxBytes) throw new HttpError(413, "Immagine troppo grande: massimo 5 MB");
        bytes = await readFile(filename);
      } else {
        const response = await fetch(source, { redirect: "error", signal: AbortSignal.timeout(7000) });
        if (!response.ok) throw new Error("Foto non disponibile");
        bytes = await readLimited(response, maxBytes);
      }
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, "Impossibile importare l’immagine. Scaricala e caricala dal computer.");
    }
  } else {
    if (!["image/jpeg", "image/png", "image/webp"].includes(type || ""))
      throw new HttpError(400, "Usa immagini JPEG, PNG o WebP");
    bytes = await readLimited(request, maxBytes, "Immagine troppo grande: massimo 5 MB");

  }

  let image: Buffer;
  try {
    image = await sharp(bytes, { limitInputPixels: 40000000 })
      .rotate()
      .resize({ width: 1800, withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
  } catch {
    throw new HttpError(400, "Immagine non valida");
  }
  return storeMedia(`${randomUUID()}.webp`, image, "image/webp");
}

async function readLimited(request: Request | Response, max: number, tooLarge = "File troppo grande") {
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "File assente");
  let length = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > max) {
      await reader.cancel();
      throw new HttpError(413, tooLarge);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function storeMedia(key: string, body: Buffer, contentType: string) {
  if (localMode()) {
    await mkdir(".data/media", { recursive: true });
    await writeFile(`.data/media/${key}`, body, { mode: 0o600 });
    return { url: `/api/media/${key}` };
  }
  if (!process.env.MEDIA_BUCKET) {
    await database().mediaAsset.create({
      data: { id: key, data: new Uint8Array(body) },
    });
    return { url: `/api/media/${key}` };
  }
  if (
    !process.env.MEDIA_PUBLIC_BASE ||
    !process.env.SPACES_ENDPOINT ||
    !process.env.MEDIA_ACCESS_KEY_ID ||
    !process.env.MEDIA_SECRET_ACCESS_KEY
  )
    throw new HttpError(503, "Archivio file non configurato");
  const client = new S3Client({
    region: "us-east-1",
    endpoint: process.env.SPACES_ENDPOINT,
    credentials: {
      accessKeyId: process.env.MEDIA_ACCESS_KEY_ID,
      secretAccessKey: process.env.MEDIA_SECRET_ACCESS_KEY,
    },
  });
  await client.send(
    new PutObjectCommand({
      Bucket: process.env.MEDIA_BUCKET,
      Key: `tour/${key}`,
      Body: body,
      ContentType: contentType,
      CacheControl: key.endsWith(".webp") && !key.startsWith("support-") ? "public, max-age=31536000, immutable" : "private, max-age=86400",
      ACL: "public-read",
    }),
  );
  return {
    url: `${process.env.MEDIA_PUBLIC_BASE.replace(/\/$/, "")}/tour/${key}`,
  };
}

/** Screenshot o video breve allegato a un ticket, con nome file originale. */
export async function uploadSupportFile(request: Request) {
  await requireStaff(["admin"]);
  checkOrigin(request);
  const type = request.headers.get("content-type") || "";
  const image = ["image/jpeg", "image/png", "image/webp"].includes(type);
  const video = type === "video/mp4" || type === "video/webm";
  if (!image && !video)
    throw new HttpError(400, "Usa uno screenshot (JPEG, PNG, WebP) o un video breve MP4/WebM");
  let name = "allegato";
  try {
    name = decodeURIComponent(request.headers.get("x-file-name") || "allegato");
  } catch {
    name = "allegato";
  }
  name =
    name.replace(/[^\w.\- ()àèéìòùÀ-ÿ]+/g, " ").trim().slice(0, 120) ||
    "allegato";
  const raw = await readLimited(request, video ? 8 * 1024 * 1024 : 5 * 1024 * 1024);
  if (video) {
    const ext = type === "video/webm" ? "webm" : "mp4";
    const stored = await storeMedia(`${randomUUID()}.${ext}`, raw, type);
    return { ...stored, name, kind: "video" as const };
  }
  let imageBody: Buffer;
  try {
    imageBody = await sharp(raw, { limitInputPixels: 40000000 })
      .rotate()
      .resize({ width: 1800, withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
  } catch {
    throw new HttpError(400, "Immagine non valida");
  }
  const stored = await storeMedia(
    `${randomUUID()}.webp`,
    imageBody,
    "image/webp",
  );
  return { ...stored, name, kind: "image" as const };
}
