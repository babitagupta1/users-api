
import { Prisma } from '@prisma/client';
import { InMemoryRepository } from './in-memory.repository.js';

function mapUser(user) {
  if (!user) return null;

  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    dateOfBirth: user.dateOfBirth
      ? user.dateOfBirth.toISOString().slice(0, 10)
      : null,
    address: user.address,
    role: user.role,
    passwordHash: user.passwordHash,
    githubId: user.githubId,
    avatar: user.avatar,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function prepareData(data) {
  const result = { ...data };

  if (result.dateOfBirth) {
    result.dateOfBirth = new Date(`${result.dateOfBirth}T00:00:00.000Z`);
  }

  if (result.avatar === null) {
    result.avatar = Prisma.DbNull;
  }

  return result;
}

export class UsersRepository extends InMemoryRepository {
  constructor(prismaClient = null) {
  super();
  this.prisma = prismaClient;
}
  async findAll() {
    if (!this.prisma) return super.findAll();

    const users = await this.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
    });

    return users.map(mapUser);
  }

  async findById(id) {
    if (!this.prisma) return super.findById(id);

    const user = await this.prisma.user.findUnique({
      where: { id },
    });

    return mapUser(user);
  }

  async findByEmail(email) {
    if (!this.prisma) {
      return super.findOne(
        (user) => user.email?.toLowerCase() === email.toLowerCase(),
      );
    }

    const user = await this.prisma.user.findFirst({
      where: {
        email: {
          equals: email,
          mode: 'insensitive',
        },
      },
    });

    return mapUser(user);
  }

  async findByGithubId(githubId) {
    if (!this.prisma) {
      return super.findOne((user) => user.githubId === githubId);
    }

    const user = await this.prisma.user.findUnique({
      where: { githubId },
    });

    return mapUser(user);
  }

  async create(data) {
    if (!this.prisma) return super.create(data);

    const user = await this.prisma.user.create({
      data: prepareData(data),
    });

    return mapUser(user);
  }

  async update(id, changes) {
    if (!this.prisma) return super.update(id, changes);

    const user = await this.prisma.user.update({
      where: { id },
      data: prepareData(changes),
    });

    return mapUser(user);
  }

  async delete(id) {
    if (!this.prisma) return super.delete(id);

    await this.prisma.user.delete({
      where: { id },
    });

    return true;
  }
}
