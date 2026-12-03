// TODO: consider using a more robust validation and parsing library
export const parseIntParam = (value: unknown, fallback: number) => {
  const parsed = typeof value === "string" ? parseInt(value, 10) : NaN;
  return Number.isNaN(parsed) ? fallback : parsed;
};

export const parseStringParam = (
  value: unknown,
  fallback: string | undefined,
) => {
  return typeof value === "string" ? value : fallback;
};

export const parseBooleanParam = (
  value: unknown,
  fallback: boolean | undefined,
) => {
  if (typeof value === "string") {
    if (value.toLowerCase() === "true") return true;
    if (value.toLowerCase() === "false") return false;
  }
  return fallback;
};
