import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { validateJwtConfig } from "../src/config/jwt.js";
import { requireRole } from "../src/middlewares/auth.js";
import { createLoginLimiter } from "../src/middlewares/rateLimit.js";
import { AppError, parseEmail, parsePassword } from "../src/utils/validators.js";
import app from "../src/app.js";
import pool from "../src/config/db.js";

const TEST_SECRET = "unit-test-jwt-secret-at-least-32-chars";
const PLACEHOLDER_SECRET =
  "replace_with_a_long_random_secret_at_least_32_chars";

describe("JWT config validation", () => {
  it("fails fast when JWT_SECRET is missing, empty, placeholder, or too short", () => {
    const prevSecret = process.env.JWT_SECRET;
    const prevExpires = process.env.JWT_EXPIRES_IN;
    try {
      delete process.env.JWT_EXPIRES_IN;

      delete process.env.JWT_SECRET;
      assert.throws(() => validateJwtConfig(), /JWT_SECRET/);

      process.env.JWT_SECRET = "";
      assert.throws(() => validateJwtConfig(), /JWT_SECRET/);

      process.env.JWT_SECRET = "   ";
      assert.throws(() => validateJwtConfig(), /JWT_SECRET/);

      process.env.JWT_SECRET = "too-short-secret";
      assert.throws(() => validateJwtConfig(), /at least 32 characters/);

      process.env.JWT_SECRET = PLACEHOLDER_SECRET;
      assert.throws(
        () => validateJwtConfig(),
        (err) =>
          /placeholder/i.test(err.message) &&
          !err.message.includes(PLACEHOLDER_SECRET)
      );

      const customPlaceholder =
        "replace_with_your_own_generated_32_plus_char_secret";
      process.env.JWT_SECRET = customPlaceholder;
      assert.throws(
        () => validateJwtConfig(),
        (err) =>
          /placeholder/i.test(err.message) &&
          !err.message.includes(customPlaceholder)
      );

      process.env.JWT_SECRET = TEST_SECRET;
      const cfg = validateJwtConfig();
      assert.equal(cfg.secret, TEST_SECRET);
      assert.equal(cfg.expiresIn, "1d");
    } finally {
      if (prevSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = prevSecret;
      }
      if (prevExpires === undefined) {
        delete process.env.JWT_EXPIRES_IN;
      } else {
        process.env.JWT_EXPIRES_IN = prevExpires;
      }
    }
  });

  it("validates JWT_EXPIRES_IN and preserves default 1d", () => {
    const prevSecret = process.env.JWT_SECRET;
    const prevExpires = process.env.JWT_EXPIRES_IN;
    try {
      process.env.JWT_SECRET = TEST_SECRET;

      for (const badExpiry of ["", "   ", "invalid", "0", "0d", "-1d", "1.5"]) {
        process.env.JWT_EXPIRES_IN = badExpiry;
        assert.throws(() => validateJwtConfig(), /JWT_EXPIRES_IN/);
      }

      for (const goodExpiry of ["1d", "12h", "3600"]) {
        process.env.JWT_EXPIRES_IN = goodExpiry;
        assert.equal(validateJwtConfig().expiresIn, goodExpiry);
      }
    } finally {
      if (prevSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = prevSecret;
      }
      if (prevExpires === undefined) {
        delete process.env.JWT_EXPIRES_IN;
      } else {
        process.env.JWT_EXPIRES_IN = prevExpires;
      }
    }
  });
});

describe("Auth validators", () => {
  it("normalizes valid emails and rejects invalid formats", () => {
    assert.equal(parseEmail("  Admin@Example.COM "), "admin@example.com");
    for (const bad of ["", "   ", "not-an-email", "a@b", null, 123]) {
      assert.throws(
        () => parseEmail(bad),
        (err) => err instanceof AppError && err.statusCode === 400
      );
    }
  });

  it("validates passwords without trimming and caps length at 128", () => {
    assert.equal(parsePassword(" pass with spaces "), " pass with spaces ");
    assert.throws(
      () => parsePassword(""),
      (err) => err instanceof AppError && err.statusCode === 400
    );
    assert.throws(
      () => parsePassword("a".repeat(129)),
      (err) => err instanceof AppError && err.statusCode === 400
    );
    assert.throws(
      () => parsePassword(null),
      (err) => err instanceof AppError && err.statusCode === 400
    );
  });
});

describe("requireRole middleware", () => {
  it("enforces role permissions and returns 401/403 AppErrors", () => {
    const adminOnly = requireRole("admin");

    let capturedErr;
    adminOnly({}, {}, (err) => {
      capturedErr = err;
    });
    assert.equal(capturedErr.statusCode, 401);

    capturedErr = null;
    adminOnly({ user: { id: 2, role: "rider" } }, {}, (err) => {
      capturedErr = err;
    });
    assert.equal(capturedErr.statusCode, 403);

    capturedErr = "not-called";
    adminOnly({ user: { id: 1, role: "admin" } }, {}, (err) => {
      capturedErr = err;
    });
    assert.equal(capturedErr, undefined);
  });
});

describe("HTTP token checks & login rate limiter", () => {
  let server;
  let baseUrl;
  let prevSecret;

  before(async () => {
    prevSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = TEST_SECRET;

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (prevSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = prevSecret;
    }
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  it("rejects missing, malformed, tampered, and expired tokens with 401", async () => {
    const missing = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(missing.status, 401);
    assert.deepEqual(await missing.json(), {
      success: false,
      message: "Authentication required",
    });

    const wrongScheme = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: "Basic abc123" },
    });
    assert.equal(wrongScheme.status, 401);

    const invalidSig = jwt.sign({ sub: "1", role: "admin" }, "wrong-secret", {
      algorithm: "HS256",
      expiresIn: "1h",
    });
    const tampered = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${invalidSig}` },
    });
    assert.equal(tampered.status, 401);

    const expiredJwt = jwt.sign({ sub: "1", role: "admin" }, TEST_SECRET, {
      algorithm: "HS256",
      expiresIn: -10,
    });
    const expired = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${expiredJwt}` },
    });
    assert.equal(expired.status, 401);

    for (const badSubValue of ["abc", "0", "-5", "1.5", " 1 ", "01", 1]) {
      const badSubJwt = jwt.sign(
        { sub: badSubValue, role: "admin" },
        TEST_SECRET,
        {
          algorithm: "HS256",
          expiresIn: "1h",
        }
      );
      const badSub = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${badSubJwt}` },
      });
      assert.equal(badSub.status, 401);
    }
  });

  it("rejects malformed login payloads safely without leaking internals", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "not-an-email", password: "" }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal("stack" in body, false);
  });

  it("rate limits repeated failed login attempts with 429", async () => {
    const miniApp = express();
    miniApp.use(express.json());
    miniApp.post(
      "/login",
      createLoginLimiter({ limit: 3, windowMs: 60_000 }),
      (req, res) => {
        if (req.body.ok) {
          return res.status(200).json({ success: true });
        }
        return res.status(401).json({ success: false, message: "Invalid" });
      }
    );

    const miniServer = await new Promise((resolve) => {
      const s = miniApp.listen(0, "127.0.0.1", () => resolve(s));
    });
    const miniUrl = `http://127.0.0.1:${miniServer.address().port}/login`;

    try {
      // Successful requests should not consume failed-attempt quota
      for (let i = 0; i < 4; i++) {
        const okRes = await fetch(miniUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ok: true }),
        });
        assert.equal(okRes.status, 200);
      }

      // First 3 failed attempts return 401
      for (let i = 0; i < 3; i++) {
        const failRes = await fetch(miniUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ok: false }),
        });
        assert.equal(failRes.status, 401);
      }

      // 4th failed attempt triggers 429
      const limitedRes = await fetch(miniUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ok: false }),
      });
      assert.equal(limitedRes.status, 429);
      assert.deepEqual(await limitedRes.json(), {
        success: false,
        message: "Too many login attempts. Please try again later.",
      });
    } finally {
      await new Promise((resolve) => miniServer.close(resolve));
    }
  });
});
