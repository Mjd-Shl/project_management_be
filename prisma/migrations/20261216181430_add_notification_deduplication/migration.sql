/*
  Warnings:

  - A unique constraint covering the columns `[deduplication_key]` on the table `notification` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "notification" ADD COLUMN     "deduplication_key" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "notification_deduplication_key_key" ON "notification"("deduplication_key");
