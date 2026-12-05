
-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "date_of_birth" DATE,
    "address" TEXT,
    "role" TEXT NOT NULL DEFAULT 'customer',
    "password_hash" TEXT,
    "github_id" TEXT,
    "avatar" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_role_check" CHECK ("role" IN ('customer', 'admin')),
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE INDEX "users_created_at_idx" ON "users"("created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_lower_uidx" ON "users"(LOWER("email"));

-- CreateIndex
CREATE UNIQUE INDEX "users_github_id_uidx" ON "users"("github_id")
WHERE "github_id" IS NOT NULL;
