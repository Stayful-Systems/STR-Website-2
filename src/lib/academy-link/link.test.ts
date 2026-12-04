import { test } from "node:test";
import assert from "node:assert/strict";
import { claimHandover, ilikeExact, linkAcademyUser, planLink } from "./link.ts";

test("an existing link wins even when the email differs", () => {
  assert.deepEqual(
    planLink({ existingLinkProfileId: "p1", status: "active", email: "new@x.co", emailProved: true, profileIdForEmail: "p2", profileEmailConfirmed: true }),
    { kind: "use_link", profileId: "p1" },
  );
});

test("an existing link is used even when the member is no longer active", () => {
  assert.equal(planLink({ existingLinkProfileId: "p1", status: "none", email: null, emailProved: false, profileIdForEmail: null }).kind, "use_link");
});

test("no link, active, existing email: link the existing profile", () => {
  assert.deepEqual(
    planLink({ existingLinkProfileId: null, status: "active", email: "a@x.co", emailProved: true, profileIdForEmail: "p2", profileEmailConfirmed: true }),
    { kind: "link_existing", profileId: "p2" },
  );
});

test("no link, active, new email: create", () => {
  assert.deepEqual(
    planLink({ existingLinkProfileId: null, status: "active", email: "a@x.co", emailProved: true, profileIdForEmail: null }),
    { kind: "create", email: "a@x.co" },
  );
});

test("no link and not active: nothing, even when the email matches a profile", () => {
  assert.deepEqual(planLink({ existingLinkProfileId: null, status: "none", email: null, emailProved: false, profileIdForEmail: null }), { kind: "nothing" });
  assert.deepEqual(planLink({ existingLinkProfileId: null, status: "paused", email: "a@x.co", emailProved: true, profileIdForEmail: "p2" }), { kind: "nothing" });
});

test("existing link + unproven email still signs in", () => {
  assert.deepEqual(
    planLink({ existingLinkProfileId: "p1", status: "active", email: null, emailProved: false, profileIdForEmail: null }),
    { kind: "use_link", profileId: "p1" },
  );
});

test("no link, active, unproven: needs_proof (even when the email matches a profile)", () => {
  assert.deepEqual(planLink({ existingLinkProfileId: null, status: "active", email: null, emailProved: false, profileIdForEmail: null }), { kind: "needs_proof" });
  assert.deepEqual(planLink({ existingLinkProfileId: null, status: "active", email: "a@x.co", emailProved: false, profileIdForEmail: "p2" }), { kind: "needs_proof" });
});

test("no link, active, proven, match is an admin: refused", () => {
  assert.deepEqual(
    planLink({ existingLinkProfileId: null, status: "active", email: "a@x.co", emailProved: true, profileIdForEmail: "p2", profileIsAdmin: true }),
    { kind: "refused" },
  );
});

test("unproven: nothing is looked up, created or linked", async () => {
  const touched: string[] = [];
  const q = (table: string) => {
    touched.push(table);
    const api = { select: () => api, eq: () => api, maybeSingle: async () => ({ data: null }), insert: async () => ({ error: null }), update: () => api };
    return api;
  };
  const admin = { from: q, auth: { admin: { createUser: async () => { touched.push("createUser"); return { data: null, error: null }; } } } };
  const r = await linkAcademyUser(admin as never, { academyUserId: "a1", status: "active", email: null, firstName: null, emailProved: false });
  assert.deepEqual(r, { ok: false, reason: "needs_proof" });
  assert.deepEqual(touched, ["academy_links"]);
});

test("proven + match that is an admin email: refused, no link row", async () => {
  const inserted: unknown[] = [];
  const q = () => {
    const api = {
      select: () => api, eq: () => api, ilike: () => api,
      limit: async () => ({ data: [{ id: "adm", email: "zac@stayful.co.uk" }] }),
      maybeSingle: async () => ({ data: null }),
      insert: async (row: unknown) => { inserted.push(row); return { error: null }; },
      update: () => api,
    };
    return api;
  };
  const auth = { admin: { getUserById: async () => ({ data: { user: { email: "zac@stayful.co.uk", email_confirmed_at: "x" } } }) } };
  const r = await linkAcademyUser({ from: q, auth } as never, { academyUserId: "a1", status: "active", email: "zac@stayful.co.uk", firstName: null, emailProved: true });
  assert.deepEqual(r, { ok: false, reason: "refused" });
  assert.equal(inserted.length, 0);
});

function fakeClaims() {
  const seen = new Set<string>();
  return {
    from: () => ({
      insert: async (row: { jti: string }) => {
        if (seen.has(row.jti)) return { error: { code: "23505", message: "duplicate key" } };
        seen.add(row.jti);
        return { error: null };
      },
    }),
  } as never;
}

test("a token id can be claimed once; the replay is refused", async () => {
  const db = fakeClaims();
  assert.equal(await claimHandover(db, "jti-1"), true);
  assert.equal(await claimHandover(db, "jti-1"), false);
  assert.equal(await claimHandover(db, "jti-2"), true);
});

test("the email pattern escapes wildcards so only that address matches", () => {
  assert.equal(ilikeExact(" Jane_Doe%x\\@Y.co "), "Jane\\_Doe\\%x\\\\@Y.co");
});

test("a mixed-case stored email is found and linked (case-insensitive lookup)", async () => {
  const stored = [{ id: "p9", email: "Zac@Example.com" }];
  let pattern = "";
  const inserted: unknown[] = [];
  const q = (table: string) => {
    const api = {
      select: () => api,
      eq: () => api,
      ilike: (_c: string, p: string) => { pattern = p; return api; },
      limit: async () => ({ data: stored.filter((r) => r.email.toLowerCase() === pattern.toLowerCase()) }),
      maybeSingle: async () => (table === "profiles" ? { data: stored[0] } : { data: null }),
      insert: async (row: unknown) => { inserted.push(row); return { error: null }; },
      update: () => api,
    };
    return api;
  };
  const auth = { admin: { getUserById: async () => ({ data: { user: { email: "Zac@Example.com", email_confirmed_at: "2026-01-01" } } }) } };
  const r = await linkAcademyUser({ from: q, auth } as never, { academyUserId: "a1", status: "active", email: "zac@example.com", firstName: null, emailProved: true });
  assert.deepEqual(r, { ok: true, profileId: "p9", email: "Zac@Example.com" });
  assert.equal(inserted.length, 1);
});

test("planner: matched profile unconfirmed -> refused; confirmed -> link_existing; existing link wins", () => {
  const base = { existingLinkProfileId: null, status: "active" as const, email: "a@x.co", emailProved: true, profileIdForEmail: "p2" };
  assert.deepEqual(planLink({ ...base, profileEmailConfirmed: false }), { kind: "refused" });
  assert.deepEqual(planLink({ ...base }), { kind: "refused" });
  assert.deepEqual(planLink({ ...base, profileEmailConfirmed: true }), { kind: "link_existing", profileId: "p2" });
  assert.deepEqual(planLink({ ...base, existingLinkProfileId: "p1", profileEmailConfirmed: false }), { kind: "use_link", profileId: "p1" });
});

function matchDb(opts: { user: { email: string | null; email_confirmed_at: string | null }; insertError?: { code: string } }) {
  const inserted: unknown[] = [];
  const q = (table: string) => {
    const api = {
      select: () => api, eq: () => api, ilike: () => api,
      limit: async () => ({ data: [{ id: "p9", email: "zac@example.com" }] }),
      maybeSingle: async () => ({ data: null }),
      insert: async (row: unknown) => { if (table === "academy_links") inserted.push(row); return { error: opts.insertError ?? null }; },
      update: () => api,
    };
    return api;
  };
  const auth = { admin: { getUserById: async () => ({ data: { user: opts.user } }) } };
  return { db: { from: q, auth } as never, inserted };
}
const IN = { academyUserId: "a1", status: "active" as const, email: "zac@example.com", firstName: null, emailProved: true };

test("unconfirmed matched account: refused, no link row; confirmed one links (control)", async () => {
  const bad = matchDb({ user: { email: "zac@example.com", email_confirmed_at: null } });
  assert.deepEqual(await linkAcademyUser(bad.db, IN), { ok: false, reason: "refused" });
  assert.equal(bad.inserted.length, 0);
  const wrong = matchDb({ user: { email: "other@example.com", email_confirmed_at: "2026-01-01" } });
  assert.deepEqual(await linkAcademyUser(wrong.db, IN), { ok: false, reason: "refused" });
  const good = matchDb({ user: { email: "ZAC@example.com", email_confirmed_at: "2026-01-01" } });
  assert.deepEqual(await linkAcademyUser(good.db, IN), { ok: true, profileId: "p9", email: "ZAC@example.com" });
  assert.equal(good.inserted.length, 1);
});

test("link insert unique clash on profile_id (other academy user) -> refused, not failed", async () => {
  const m = matchDb({ user: { email: "zac@example.com", email_confirmed_at: "2026-01-01" }, insertError: { code: "23505" } });
  assert.deepEqual(await linkAcademyUser(m.db, IN), { ok: false, reason: "refused" });
  const other = matchDb({ user: { email: "zac@example.com", email_confirmed_at: "2026-01-01" }, insertError: { code: "XX000" } });
  assert.deepEqual(await linkAcademyUser(other.db, IN), { ok: false, reason: "failed" });
});

test("insert race for the same academy user re-reads and succeeds", async () => {
  const q = (table: string) => {
    const api = {
      select: () => api, eq: () => api, ilike: () => api,
      limit: async () => ({ data: [{ id: "p9", email: "zac@example.com" }] }),
      maybeSingle: async () => ({ data: table === "academy_links" ? { profile_id: "p9" } : null }),
      insert: async () => ({ error: { code: "23505" } }),
      update: () => api,
    };
    return api;
  };
  const auth = { admin: { getUserById: async () => ({ data: { user: { email: "zac@example.com", email_confirmed_at: "x" } } }) } };
  assert.deepEqual(await linkAcademyUser({ from: q, auth } as never, IN), { ok: true, profileId: "p9", email: "zac@example.com" });
});
