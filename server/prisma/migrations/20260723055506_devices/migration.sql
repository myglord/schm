-- CreateEnum
CREATE TYPE "DeviceType" AS ENUM ('collar', 'ear_tag', 'bolus');

-- CreateEnum
CREATE TYPE "DeviceStatus" AS ENUM ('online', 'offline', 'provisioned');

-- CreateTable
CREATE TABLE "devices" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "animalId" TEXT,
    "type" "DeviceType" NOT NULL DEFAULT 'collar',
    "status" "DeviceStatus" NOT NULL DEFAULT 'provisioned',
    "keyHash" TEXT NOT NULL,
    "firmware" TEXT NOT NULL DEFAULT '1.4.2',
    "battery" INTEGER NOT NULL DEFAULT 100,
    "signal" INTEGER NOT NULL DEFAULT 100,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "devices_animalId_key" ON "devices"("animalId");

-- CreateIndex
CREATE UNIQUE INDEX "devices_keyHash_key" ON "devices"("keyHash");

-- CreateIndex
CREATE INDEX "devices_farmId_idx" ON "devices"("farmId");

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "animals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
