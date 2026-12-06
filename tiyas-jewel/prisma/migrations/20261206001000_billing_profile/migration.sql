CREATE TABLE "BillingProfile" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "businessName" VARCHAR(120) NOT NULL,
    "registeredAddress" VARCHAR(400) NOT NULL,
    "gstin" VARCHAR(15) NOT NULL,
    "phone" VARCHAR(30) NOT NULL DEFAULT '',
    "email" VARCHAR(254) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "BillingProfile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BillingProfile_single_store" CHECK ("id" = 1),
    CONSTRAINT "BillingProfile_required_details" CHECK (
        "businessName" ~ '[^[:space:]]' AND
        "registeredAddress" ~ '[^[:space:]]' AND
        "gstin" ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' AND
        "version" > 0
    )
);
