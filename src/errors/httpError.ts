export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = (code: string, message: string) =>
  new HttpError(404, code, message);
export const forbidden = (message: string) =>
  new HttpError(403, "FORBIDDEN", message);
export const badRequest = (code: string, message: string) =>
  new HttpError(400, code, message);
export const conflict = (code: string, message: string) =>
  new HttpError(409, code, message);

/** Prisma error code: "P2002" = unique violation, "P2003" = foreign key violation. */
export function prismaCode(e: unknown): string | undefined {
  if (typeof e === "object" && e !== null && "code" in e) {
    const code = (e as { code: unknown }).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}
