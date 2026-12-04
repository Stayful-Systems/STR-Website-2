import { importSPKI, jwtVerify } from "jose";

/**
 * Receiver side of the academy handover token (Batch 3 member feeds).
 * Copy of the academy's reference verifier: EdDSA only (so "none" and HS256
 * forgeries die), iss "stayful-academy", aud "intelligence", 5 s clock
 * tolerance, every claim required, and a token may not live longer than 60 s.
 * The public key comes from ACADEMY_HANDOVER_PUBLIC_KEY; missing means every
 * token is invalid. Never log a token or a key.
 */

export const HANDOVER_ISSUER = "stayful-academy";
export const HANDOVER_AUDIENCE = "intelligence";
export const HANDOVER_LIFETIME_SECONDS = 60;
export const HANDOVER_CLOCK_TOLERANCE_SECONDS = 5;

export type VerifyResult =
  | { ok: true; sub: string; jti: string; iat: number; exp: number }
  | { ok: false; reason: "invalid" };

export async function verifyHandover(
  token: string,
  opts: { audience?: string; publicKeyPem?: string | null; now?: Date } = {},
): Promise<VerifyResult> {
  const pem = opts.publicKeyPem === undefined ? process.env.ACADEMY_HANDOVER_PUBLIC_KEY : opts.publicKeyPem;
  if (!pem || !token) return { ok: false, reason: "invalid" };
  try {
    // A key pasted into an env var often has its newlines escaped as \n.
    const key = await importSPKI(pem.replace(/\\n/g, "\n"), "EdDSA");
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["EdDSA"],
      issuer: HANDOVER_ISSUER,
      audience: opts.audience ?? HANDOVER_AUDIENCE,
      clockTolerance: HANDOVER_CLOCK_TOLERANCE_SECONDS,
      currentDate: opts.now,
      requiredClaims: ["sub", "jti", "iat", "exp", "iss", "aud"],
    });
    if (typeof payload.sub !== "string" || !payload.sub) return { ok: false, reason: "invalid" };
    if (typeof payload.jti !== "string" || !payload.jti) return { ok: false, reason: "invalid" };
    if (typeof payload.exp !== "number" || typeof payload.iat !== "number") return { ok: false, reason: "invalid" };
    if (payload.exp - payload.iat > HANDOVER_LIFETIME_SECONDS) return { ok: false, reason: "invalid" };
    return { ok: true, sub: payload.sub, jti: payload.jti, iat: payload.iat, exp: payload.exp };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}
