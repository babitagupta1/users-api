
import { config } from './config/env.js';
import { AuthController } from './controllers/auth.controller.js';
import { AvatarController } from './controllers/avatar.controller.js';
import { UsersController } from './controllers/users.controller.js';
import { createAuthenticate } from './middleware/authenticate.js';
import { createImageUpload } from './middleware/uploade.js';
import { prisma } from './db/prisma.js';
import { createRedis } from './redis.js';
import { RefreshTokensRepository } from './repositories/refresh-tokens.repository.js';
import { UsersRepository } from './repositories/users.repository.js';
import { AuthService } from './services/auth.service.js';
import { AvatarService } from './services/avatar.service.js';
import { GithubOAuthClient } from './services/github-oauth.client.js';
import { ImageService } from './services/image.service.js';
import { TokenService } from './services/token.service.js';
import { UsersService } from './services/users.service.js';
import { LocalDiskStorage } from './storage/local-disk.storage.js';
import { S3Storage } from './storage/s3.storage.js';

// Select local disk or S3 storage based on configuration.
function createStorage(uploads) {
  if (uploads.driver === 's3') {
    return new S3Storage(config.s3);
  }

  return new LocalDiskStorage({
    dir: uploads.localDir,
    publicBaseUrl: uploads.publicBaseUrl,
  });
}

// Composition root: creates and connects application dependencies.
export function createContainer(overrides = {}) {
  const prismaClient =
    overrides.prisma ??
    (process.env.NODE_ENV === 'test' ? null : prisma);

  const redis = overrides.redis ?? createRedis();

  const usersRepository =
    overrides.usersRepository ?? new UsersRepository(prismaClient);

  const refreshTokensRepository =
    overrides.refreshTokensRepository ??
    new RefreshTokensRepository(redis);

  const usersService =
    overrides.usersService ??
    new UsersService(usersRepository, {
      hash: overrides.hashPassword,
      verify: overrides.verifyPassword,
    });

  const tokenService = new TokenService(
    refreshTokensRepository,
    redis,
    {
      ...config.auth,
      ...overrides.auth,
    },
  );

  const authService = new AuthService(usersService, tokenService);

  const githubClient = new GithubOAuthClient(
    { ...config.github, ...overrides.github },
    { fetch: overrides.fetch },
  );

  // Avatar and image upload dependencies.
  const uploads = { ...config.uploads, ...overrides.uploads };

  const storage = overrides.storage ?? createStorage(uploads);

  const imageService = new ImageService();

  const avatarService = new AvatarService(
    usersService,
    imageService,
    storage,
    { maxBytes: uploads.maxBytes },
  );

  const avatarController = new AvatarController(avatarService);

  const avatarUpload = createImageUpload({
    fieldName: 'avatar',
    maxBytes: uploads.maxBytes,
  });

  return {
    prisma: prismaClient,
    redis,
    usersRepository,
    refreshTokensRepository,
    usersService,
    tokenService,
    authService,
    githubClient,
    authenticate: createAuthenticate(tokenService),
    usersController: new UsersController(usersService),
    authController: new AuthController(
      authService,
      usersService,
      githubClient,
    ),

    storage,
    uploads,
    avatarService,
    avatarController,
    avatarUpload,
  };
}
