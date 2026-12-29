-- Meal plans: lightweight per-user plan summary data for meal.plan_summary.

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "goal" TEXT,
    "subtitle" TEXT,
    "calories" INTEGER NOT NULL,
    "days" INTEGER NOT NULL,
    "meals_per_day" INTEGER NOT NULL,
    "protein_g" INTEGER,
    "carbs_g" INTEGER,
    "fat_g" INTEGER,
    "tags" JSONB,
    "difficulty" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "day" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plans_user_id_active_idx" ON "plans"("user_id", "active");

-- CreateIndex
CREATE INDEX "plans_user_id_created_at_idx" ON "plans"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "plans" ADD CONSTRAINT "plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
