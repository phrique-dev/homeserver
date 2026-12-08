/**
 * Lê um valor de query/header como texto limpo.
 */
export function readString(value: unknown, fallback: string): string {
  if (typeof value === "string") {
    const trimmed: string = value.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (Array.isArray(value)) {
    const first: unknown = value[0];
    if (typeof first === "string" && first.trim().length > 0) return first.trim();
  }

  return fallback;
}

/**
 * Converte um corpo de requisição em objeto indexável.
 */
export function toRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null) return value as Record<string, unknown>;
  return {};
}

/**
 * Lê uma lista de strings (ids, nomes, etc).
 */
export function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const items: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      const trimmed: string = item.trim();
      if (trimmed.length > 0) items.push(trimmed);
    }
  }

  return items;
}

/**
 * Remove caminhos e caracteres inválidos do nome de um arquivo.
 */
export function sanitizeFileName(value: string): string {
  const base: string = value.split(/[\\/]/).pop() ?? value;
  const cleaned: string = base.replace(/[\u0000-\u001f<>:"|?*]/g, "_").trim();
  const limited: string = cleaned.slice(0, 120);
  return limited.length > 0 ? limited : "arquivo";
}
