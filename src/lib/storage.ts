import "server-only";
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";

// Original uploaded files are kept so a report can be checked against its source.
// Production: a private Vercel Blob store. Local: ./.data/uploads.
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const LOCAL_DIR = path.join(process.cwd(), ".data", "uploads");

export async function saveFile(key: string, data: Buffer, contentType: string): Promise<string> {
  if (useBlob()) {
    const { put } = await import("@vercel/blob");
    const r = await put(key, data, { access: "private", contentType, addRandomSuffix: true });
    return r.pathname;
  }
  const safe = key.replace(/[^a-zA-Z0-9._/-]/g, "_");
  const full = path.join(LOCAL_DIR, safe);
  if (!full.startsWith(LOCAL_DIR)) throw new Error("Bad storage key");
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
  return safe;
}

export async function readStoredFile(storageKey: string): Promise<Buffer | null> {
  if (useBlob()) {
    const { get } = await import("@vercel/blob");
    const r = await get(storageKey, { access: "private" });
    if (!r?.stream) return null;
    return Buffer.from(await new Response(r.stream).arrayBuffer());
  }
  const full = path.join(LOCAL_DIR, storageKey);
  if (!full.startsWith(LOCAL_DIR)) return null;
  try {
    return await readFile(full);
  } catch {
    return null;
  }
}
