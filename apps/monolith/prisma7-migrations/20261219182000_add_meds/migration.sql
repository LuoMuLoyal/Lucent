-- Medication stock and taper plans keyed to the user's current medicines.

-- CreateTable
CREATE TABLE "med_stock" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "med_id" TEXT NOT NULL,
    "stock" INTEGER,
    "total" INTEGER,
    "refill_at" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "med_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "med_taper" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "med_id" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "phases" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "med_taper_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "med_stock_med_id_key" ON "med_stock"("med_id");

-- CreateIndex
CREATE INDEX "med_stock_user_id_idx" ON "med_stock"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "med_taper_med_id_key" ON "med_taper"("med_id");

-- CreateIndex
CREATE INDEX "med_taper_user_id_idx" ON "med_taper"("user_id");

-- AddForeignKey
ALTER TABLE "med_stock" ADD CONSTRAINT "med_stock_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "med_stock" ADD CONSTRAINT "med_stock_med_id_fkey" FOREIGN KEY ("med_id") REFERENCES "user_current_medicines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "med_taper" ADD CONSTRAINT "med_taper_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "med_taper" ADD CONSTRAINT "med_taper_med_id_fkey" FOREIGN KEY ("med_id") REFERENCES "user_current_medicines"("id") ON DELETE CASCADE ON UPDATE CASCADE;
