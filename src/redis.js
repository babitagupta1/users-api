
import Redis from 'ioredis';
import { config } from './config/env.js';

export function createRedis(url = config.redisUrl) {
  const client = new Redis(url, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
  });

  client.on('error', (err) => {
    console.error('[redis]', err.message);
  });

  return client;
}

export async function pingRedis(client) {
  const pong = await client.ping();

  if (pong !== 'PONG') {
    throw new Error(`Unexpected Redis PING reply: ${pong}`);
  }

  return pong;
}
