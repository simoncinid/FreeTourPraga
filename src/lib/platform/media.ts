import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { HttpError, requireStaff, checkOrigin } from "./security";
import { tourImageUrlSchema } from "./validation";
import { database, localMode } from "./store";
import type { PlatformState } from "./model";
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

export type GalleryMediaItem = {
  url: string;
  label: string;
  category: "Caricate" | "Tour" | "Blog" | "Sito";
};

function humanizeImageFilename(filename: string) {
  return filename
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function scanPublicImages(dir: string, prefix = "/images"): Promise<GalleryMediaItem[]> {
  const results: GalleryMediaItem[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(...(await scanPublicImages(full, rel)));
    } else if (
      /\.(?:webp|jpe?g|png|avif)$/i.test(entry.name) &&
      !/^(?:email-logo|icon|favicon)/i.test(entry.name)
    ) {
      results.push({
        url: rel,
        label: humanizeImageFilename(entry.name) || entry.name,
        category: "Sito",
      });
    }
  }
  return results;
}

/** Elenco deduplicato delle immagini disponibili nella galleria interna del sito. */
export async function listMedia(s: PlatformState): Promise<GalleryMediaItem[]> {
  const byUrl = new Map<string, GalleryMediaItem>();
  const add = (
    url: string | undefined,
    label: string | undefined,
    category: GalleryMediaItem["category"],
  ) => {
    const clean = (url || "").trim();
    if (!clean) return;
    if (!/^\/(?!\/)|^https:\/\//.test(clean)) return;
    const existing = byUrl.get(clean);
    const cleanLabel = (label || "").trim();
    if (!existing) {
      byUrl.set(clean, {
        url: clean,
        label: cleanLabel || humanizeImageFilename(clean.split("/").pop() || "Foto"),
        category,
      });
    } else if (existing.label === "Foto caricata" && cleanLabel) {
      existing.label = cleanLabel;
    }
  };

  // 1. Foto caricate dallo staff (localMode o DB)
  if (localMode()) {
    try {
      const files = await readdir(".data/media");
      const webps = files.filter((f) => /\.webp$/i.test(f) && !f.startsWith("support-"));
      const stats = await Promise.all(
        webps.map(async (name) => {
          try {
            const info = await stat(join(".data/media", name));
            return { name, mtimeMs: info.mtimeMs };
          } catch {
            return { name, mtimeMs: 0 };
          }
        }),
      );
      stats.sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const file of stats.slice(0, 200)) {
        add(`/api/media/${file.name}`, "Foto caricata", "Caricate");
      }
    } catch {
      // Directory .data/media might not exist yet.
    }
  } else if (!process.env.MEDIA_BUCKET) {
    try {
      const rows = await database().mediaAsset.findMany({
        select: { id: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
      for (const row of rows) {
        if (/\.webp$/i.test(row.id) && !row.id.startsWith("support-")) {
          add(`/api/media/${row.id}`, "Foto caricata", "Caricate");
        }
      }
    } catch {
      // Ignore transient read errors so other sources remain available.
    }
  }

  // 2. Foto usate nei tour
  for (const tour of s.tours) {
    add(tour.imageUrl, tour.title, "Tour");
    for (const photo of tour.galleryImages ?? []) {
      add(photo.url, photo.alt || tour.title, "Tour");
    }
  }

  // 3. Foto usate negli articoli del blog / informazioni utili
  for (const article of s.siteContent?.gallery ?? []) {
    add(article.imageUrl, article.imageAlt || article.title, "Blog");
    for (const block of article.blocks ?? []) {
      if (block.type === "image" || block.type === "split") {
        add(block.imageUrl, block.alt || article.title, "Blog");
      }
    }
  }

  // 4. Foto statiche in public/images
  const publicImages = await scanPublicImages(join(process.cwd(), "public", "images"));
  for (const item of publicImages) {
    add(item.url, item.label, "Sito");
  }

  return [...byUrl.values()];
}
