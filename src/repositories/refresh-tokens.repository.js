
import { randomUUID } from 'node:crypto';

const tokenKey = (hash) => `refresh:token:${hash}`;
const idKey = (id) => `refresh:id:${id}`;
const familyKey = (familyId) => `refresh:family:${familyId}`;
const userKey = (userId) => `refresh:user:${userId}`;

function ttlSeconds(expiresAt) {
  const ms = new Date(expiresAt).getTime() - Date.now();
  return Math.max(1, Math.ceil(ms / 1000));
}

export class RefreshTokensRepository {
  constructor(redis) {
    this.redis = redis;
  }

  async create(data) {
    const id = randomUUID();

    const row = {
      id,
      userId: data.userId,
      tokenHash: data.tokenHash,
      familyId: data.familyId,
      expiresAt: data.expiresAt,
      revokedAt: data.revokedAt ?? null,
      replacedBy: data.replacedBy ?? null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const ttl = ttlSeconds(row.expiresAt);
    const pipe = this.redis.pipeline();

    pipe.set(tokenKey(row.tokenHash), JSON.stringify(row), 'EX', ttl);
    pipe.set(idKey(id), row.tokenHash, 'EX', ttl);
    pipe.sadd(familyKey(row.familyId), row.tokenHash);
    pipe.expire(familyKey(row.familyId), ttl);
    pipe.sadd(userKey(row.userId), row.tokenHash);
    pipe.expire(userKey(row.userId), ttl);

    await pipe.exec();
    return row;
  }

  async findByHash(tokenHash) {
    const raw = await this.redis.get(tokenKey(tokenHash));
    return raw ? JSON.parse(raw) : null;
  }

  async update(id, changes) {
    const tokenHash = await this.redis.get(idKey(id));
    if (!tokenHash) return null;

    const current = await this.findByHash(tokenHash);
    if (!current) return null;

    const row = {
      ...current,
      ...changes,
      updatedAt: new Date().toISOString(),
    };

    const ttl = ttlSeconds(row.expiresAt);

    await this.redis.set(
      tokenKey(row.tokenHash),
      JSON.stringify(row),
      'EX',
      ttl
    );

    return row;
  }

  async revokeWhere(hashes) {
    const now = new Date().toISOString();

    for (const tokenHash of hashes) {
      const row = await this.findByHash(tokenHash);
      if (!row || row.revokedAt) continue;

      row.revokedAt = now;
      row.updatedAt = now;

      const ttl = await this.redis.ttl(tokenKey(tokenHash));

      if (ttl > 0) {
        await this.redis.set(
          tokenKey(tokenHash),
          JSON.stringify(row),
          'EX',
          ttl
        );
      }
    }
  }

  async revokeFamily(familyId) {
    const hashes = await this.redis.smembers(familyKey(familyId));
    await this.revokeWhere(hashes);
  }

  async revokeAllForUser(userId) {
    const hashes = await this.redis.smembers(userKey(userId));
    await this.revokeWhere(hashes);
  }
}
