ALTER TABLE "Product"
    ADD COLUMN "versionGroupId" UUID,
    ADD COLUMN "versionLabel" VARCHAR(80),
    ADD COLUMN "versionSwatch" VARCHAR(7),
    ADD CONSTRAINT "Product_linked_version_check" CHECK (
        ("versionGroupId" IS NULL AND "versionLabel" IS NULL AND "versionSwatch" IS NULL)
        OR (
            "versionGroupId" IS NOT NULL
            AND "versionLabel" IS NOT NULL
            AND length(btrim("versionLabel")) > 0
            AND ("versionSwatch" IS NULL OR "versionSwatch" ~ '^#[0-9a-fA-F]{6}$')
        )
    );

CREATE INDEX "Product_versionGroupId_idx" ON "Product" ("versionGroupId");
