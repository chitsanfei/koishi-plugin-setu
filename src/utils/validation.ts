export function validatePicSize(
  size?: string,
): size is "original" | "regular" | "small" | "thumb" | "mini" {
  return (
    !!size && ["original", "regular", "small", "thumb", "mini"].includes(size)
  );
}

export function validateReplyNumber(num: number): boolean {
  return num >= 1 && num <= 10;
}

export function validateR18Value(
  r18: number | undefined,
  allowR18: boolean,
): number {
  if (!allowR18) return 0;
  return r18 || 0;
}

export interface R18OptionResult {
  enabled: boolean;
  error?: undefined;
}

export interface InvalidR18OptionResult {
  enabled?: undefined;
  error: string;
}

export function parseR18Option(
  value: unknown,
): R18OptionResult | InvalidR18OptionResult {
  if (value === undefined || value === "0" || value === 0 || value === false) {
    return { enabled: false };
  }
  if (value === "1" || value === 1) {
    return { enabled: true };
  }
  return {
    error:
      "参数 -r/--r18 仅支持 0（关闭）或 1（开启），请使用 setu -r 0 或 setu -r 1",
  };
}

export function normalizeImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) return null;
    return parsed.href;
  } catch {
    return null;
  }
}
