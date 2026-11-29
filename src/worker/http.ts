import type { D1Database, R2Bucket } from "@cloudflare/workers-types";

export type Env = {
  my_app_db: D1Database;
  FOOD_PHOTOS: R2Bucket;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUDIENCE?: string;
  ADMIN_DEV_TOKEN?: string;
};

export const apiHeaders = { "X-Robots-Tag": "noindex", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public fieldErrors?: Record<string, string>) {
    super(message);
  }
}

export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: apiHeaders });
}

export function missing() {
  return new HttpError(404, "not_found", "対象の情報が見つかりません。");
}

export async function readBytes(request: Request, limit: number) {
  if (Number(request.headers.get("Content-Length")) > limit) {
    throw new HttpError(413, "too_large", "送信できる容量を超えています。");
  }
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new HttpError(413, "too_large", "送信できる容量を超えています。");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function invalid(message: string, fieldErrors?: Record<string, string>) {
  return new HttpError(400, "invalid_input", message, fieldErrors);
}

export async function readJson(request: Request) {
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "unsupported_type", "JSONを送信してください。");
  }
  const bytes = await readBytes(request, 32 * 1024);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw invalid("入力を読み取れませんでした。");
  }
  if (!isRecord(value)) throw invalid("入力を読み取れませんでした。");
  return value;
}

export function checkWriteOrigin(request: Request, url: URL) {
  const origin = request.headers.get("Origin");
  if ((origin && origin !== url.origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") {
    throw new HttpError(403, "invalid_origin", "この画面から操作をやり直してください。");
  }
}

export async function rows<T>(db: D1Database, sql: string, ...values: unknown[]) {
  return (await db.prepare(sql).bind(...values).all<T>()).results;
}
