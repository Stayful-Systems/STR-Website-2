import { test } from "node:test";
import assert from "node:assert/strict";
import { exportSPKI, generateKeyPair, SignJWT } from "jose";
import { verifyHandover } from "./verify.ts";

const NOW = 1_800_000_000;
const now = new Date(NOW * 1000);

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { extractable: true });
  return { privateKey, pem: await exportSPKI(publicKey) };
}

async function mint(key: CryptoKey | Uint8Array, alg: string, over: { iss?: string; aud?: string; iat?: number; exp?: number } = {}) {
  const iat = over.iat ?? NOW;
  return new SignJWT({})
    .setProtectedHeader({ alg })
    .setIssuer(over.iss ?? "stayful-academy")
    .setSubject("user-1")
    .setAudience(over.aud ?? "intelligence")
    .setJti("jti-1")
    .setIssuedAt(iat)
    .setExpirationTime(over.exp ?? iat + 60)
    .sign(key);
}

test("a valid EdDSA token passes", async () => {
  const { privateKey, pem } = await setup();
  const r = await verifyHandover(await mint(privateKey, "EdDSA"), { publicKeyPem: pem, now });
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.sub, "user-1");
});

test("a missing public key is invalid", async () => {
  const { privateKey } = await setup();
  assert.equal((await verifyHandover(await mint(privateKey, "EdDSA"), { publicKeyPem: null, now })).ok, false);
});

test("HS256 is refused", async () => {
  const { pem } = await setup();
  const tok = await mint(new TextEncoder().encode("x".repeat(40)), "HS256");
  assert.equal((await verifyHandover(tok, { publicKeyPem: pem, now })).ok, false);
});

test("alg none is refused", async () => {
  const { pem } = await setup();
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const tok = `${b({ alg: "none", typ: "JWT" })}.${b({ iss: "stayful-academy", sub: "u", aud: "intelligence", jti: "j", iat: NOW, exp: NOW + 60 })}.`;
  assert.equal((await verifyHandover(tok, { publicKeyPem: pem, now })).ok, false);
});

test("audience leads is refused", async () => {
  const { privateKey, pem } = await setup();
  assert.equal((await verifyHandover(await mint(privateKey, "EdDSA", { aud: "leads" }), { publicKeyPem: pem, now })).ok, false);
});

test("an expired token is refused", async () => {
  const { privateKey, pem } = await setup();
  const tok = await mint(privateKey, "EdDSA", { iat: NOW - 600, exp: NOW - 540 });
  assert.equal((await verifyHandover(tok, { publicKeyPem: pem, now })).ok, false);
});

test("a lifetime over 60 seconds is refused", async () => {
  const { privateKey, pem } = await setup();
  assert.equal((await verifyHandover(await mint(privateKey, "EdDSA", { exp: NOW + 120 }), { publicKeyPem: pem, now })).ok, false);
});

test("the wrong issuer is refused", async () => {
  const { privateKey, pem } = await setup();
  assert.equal((await verifyHandover(await mint(privateKey, "EdDSA", { iss: "someone-else" }), { publicKeyPem: pem, now })).ok, false);
});

test("a token signed by a different key is refused", async () => {
  const a = await setup();
  const b = await setup();
  assert.equal((await verifyHandover(await mint(a.privateKey, "EdDSA"), { publicKeyPem: b.pem, now })).ok, false);
});
