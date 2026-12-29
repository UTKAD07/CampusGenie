export const SESSION_STORAGE_KEY = "campusgenie_session_id";
export const SESSION_HEADER_NAME = "x-session-id";

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidSessionId(value: unknown): value is string {
  return typeof value === "string" && UUID_V4_PATTERN.test(value.trim());
}

export function normalizeSessionId(value: unknown): string | null {
  if (!isValidSessionId(value)) return null;
  return value.trim().toLowerCase();
}
