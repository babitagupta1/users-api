
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { TokenService } from '../../src/services/token.service.js';

const OPTIONS = {
  jwtSecret: 'unit-test-secret-unit-test-secret-1234',
  accessTokenTtlSeconds: 900,
  refreshTokenTtlDays: 7,
  issuer: 'users-api',
  audience: 'users-api',
};

const user = { id: 'user-1', role: 'customer' };

// Fake repository for isolated TokenService unit tests.
class FakeRefreshTokensRepository {
  constructor() {
    this.rows = new Map();
  }

  async create(data) {
    const row = {
      id: randomUUID(),
      ...data,
    };
    this.rows.set(row.tokenHash, row);
    return row;
  }

  async findByHash(hash) {
    return this.rows.get(hash) ?? null;
  }

  async update(id, changes) {
    for (const [hash, row] of this.rows) {
      if (row.id === id) {
        const updated = { ...row, ...changes };
        this.rows.set(hash, updated);
        return updated;
      }
    }
    return null;
  }

  async revokeFamily(familyId) {
    for (const [hash, row] of this.rows) {
      if (row.familyId === familyId && !row.revokedAt) {
        this.rows.set(hash, {
          ...row,
          revokedAt: new Date().toISOString(),
        });
      }
    }
  }

  async revokeAllForUser(userId) {
    for (const [hash, row] of this.rows) {
      if (row.userId === userId && !row.revokedAt) {
        this.rows.set(hash, {
          ...row,
          revokedAt: new Date().toISOString(),
        });
      }
    }
  }

  async findAll() {
    return [...this.rows.values()];
  }
}

function createFakeRedis() {
  const values = new Map();

  return {
    async set(key, value, ...args) {
      values.set(key, value);
      return 'OK';
    },
    async exists(key) {
      return values.has(key) ? 1 : 0;
    },
  };
}

describe('TokenService', () => {
  let repo;
  let redis;
  let tokens;

  beforeEach(() => {
    repo = new FakeRefreshTokensRepository();
    redis = createFakeRedis();
    tokens = new TokenService(repo, redis, OPTIONS);
  });

  describe('access tokens (JWT)', () => {
    it('round-trips id and role', () => {
      const token = tokens.signAccessToken(user);
      const payload = tokens.verifyAccessToken(token);

      expect(payload).toMatchObject({
        id: 'user-1',
        role: 'customer',
      });
      expect(payload.jti).toBeTruthy();
      expect(payload.exp).toBeTypeOf('number');
    });

    it('contains sub, role, jti, iss, aud, exp and iat', () => {
      const payload = jwt.decode(tokens.signAccessToken(user));

      expect(payload).toMatchObject({
        sub: 'user-1',
        role: 'customer',
        iss: 'users-api',
        aud: 'users-api',
      });
      expect(payload.jti).toBeTruthy();
      expect(payload.exp - payload.iat).toBe(900);
      expect(Object.keys(payload).sort()).toEqual([
        'aud', 'exp', 'iat', 'iss', 'jti', 'role', 'sub',
      ]);
    });

    it('rejects a token signed with a different secret', () => {
      const forged = jwt.sign(
        { role: 'admin' },
        'attacker-secret',
        {
          subject: 'user-1',
          issuer: 'users-api',
          audience: 'users-api',
        },
      );

      expect(() => tokens.verifyAccessToken(forged))
        .toThrow('Invalid access token');
    });

    it('rejects an unsigned alg none token', () => {
      const unsigned = jwt.sign(
        { role: 'admin' },
        null,
        {
          algorithm: 'none',
          subject: 'user-1',
          issuer: 'users-api',
          audience: 'users-api',
        },
      );

      expect(() => tokens.verifyAccessToken(unsigned))
        .toThrow('Invalid access token');
    });

    it('rejects an expired token with a clear message', () => {
      const expired = jwt.sign(
        {
          role: 'customer',
          exp: Math.floor(Date.now() / 1000) - 10,
        },
        OPTIONS.jwtSecret,
        {
          subject: 'user-1',
          issuer: 'users-api',
          audience: 'users-api',
        },
      );

      expect(() => tokens.verifyAccessToken(expired))
        .toThrow('Access token expired');
    });

    it('rejects a tampered payload', () => {
      const [header, , signature] = tokens.signAccessToken(user).split('.');
      const evilPayload = Buffer.from(JSON.stringify({
        sub: 'user-1',
        role: 'admin',
        iss: 'users-api',
        aud: 'users-api',
        exp: 9999999999,
        jti: randomUUID(),
      })).toString('base64url');

      expect(() => tokens.verifyAccessToken(
        `${header}.${evilPayload}.${signature}`,
      )).toThrow('Invalid access token');
    });

    it('stores a denied access token in Redis', async () => {
      const token = tokens.signAccessToken(user);
      const payload = tokens.verifyAccessToken(token);

      await tokens.denylistAccessToken(token);

      expect(await tokens.isAccessTokenDenied(payload.jti)).toBe(true);
    });
  });

  describe('refresh tokens', () => {
    it('stores only a SHA-256 hash, never the token itself', async () => {
      const { token } = await tokens.issueRefreshToken('user-1');
      const [row] = await repo.findAll();

      expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(row)).not.toContain(token);
    });

    it('rotation returns a new token and revokes the old one', async () => {
      const first = await tokens.issueRefreshToken('user-1');
      const { userId, refresh: second } =
        await tokens.rotateRefreshToken(first.token);

      expect(userId).toBe('user-1');
      expect(second.token).not.toBe(first.token);

      const old = await repo.findByHash(
        (await repo.findAll()).find((row) => row.id === first.id).tokenHash,
      );

      expect(old.revokedAt).not.toBeNull();
      expect(old.replacedBy).toBe(second.id);
    });

    it('reuse detection revokes the whole family', async () => {
      const first = await tokens.issueRefreshToken('user-1');
      const { refresh: second } =
        await tokens.rotateRefreshToken(first.token);

      await expect(tokens.rotateRefreshToken(first.token))
        .rejects.toMatchObject({
          status: 401,
          detail: expect.stringMatching(/reuse detected/i),
        });

      await expect(tokens.rotateRefreshToken(second.token))
        .rejects.toMatchObject({ status: 401 });
    });

    it('rejects unknown and expired tokens', async () => {
      await expect(tokens.rotateRefreshToken('made-up'))
        .rejects.toMatchObject({ status: 401 });

      await expect(tokens.rotateRefreshToken(undefined))
        .rejects.toMatchObject({ status: 401 });

      const shortLived = new TokenService(
        repo,
        redis,
        { ...OPTIONS, refreshTokenTtlDays: -1 },
      );

      const { token } = await shortLived.issueRefreshToken('user-1');

      await expect(shortLived.rotateRefreshToken(token))
        .rejects.toMatchObject({
          detail: 'Refresh token expired',
        });
    });

    it('revokeAllForUser logs out every device', async () => {
      const a = await tokens.issueRefreshToken('user-1');
      const b = await tokens.issueRefreshToken('user-1');
      const other = await tokens.issueRefreshToken('user-2');

      await tokens.revokeAllForUser('user-1');

      await expect(tokens.rotateRefreshToken(a.token))
        .rejects.toMatchObject({ status: 401 });

      await expect(tokens.rotateRefreshToken(b.token))
        .rejects.toMatchObject({ status: 401 });

      await expect(tokens.rotateRefreshToken(other.token))
        .resolves.toBeDefined();
    });
  });
});
