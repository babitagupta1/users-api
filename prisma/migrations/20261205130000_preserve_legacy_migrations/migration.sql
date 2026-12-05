
CREATE TABLE IF NOT EXISTS "schema_migrations" (
    "id" SERIAL NOT NULL,
    "filename" TEXT NOT NULL,
    "applied_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schema_migrations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "schema_migrations_filename_key" UNIQUE ("filename")
);
