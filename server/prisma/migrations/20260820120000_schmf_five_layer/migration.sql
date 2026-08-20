-- SCHMF five-layer framework.
--
-- Brings the schema up to the architecture in the paper:
--   Layer 1  full multi-sensor channel set on `vitals` (HRV, feeding, steps,
--            GPS trajectory, ambient temperature, air quality)
--   Layer 2  `gateways` table + per-device link state (BLE/LoRaWAN, RSSI, SNR,
--            spreading factor, store-and-forward queue depth, airtime)
--   Layer 3  preprocessing trace columns (THI, imputed, rejected)
--   Layer 4  intelligence outputs (sLstm, sIforest, sFused) beside the
--            deterministic clinical index
--   Layer 5  RiskBand widened to Normal / Moderate / High / Critical
--
-- Existing rows are remapped, not dropped: healthy -> normal, watch -> moderate.

-- CreateEnum
CREATE TYPE "LinkType" AS ENUM ('ble', 'lorawan');

-- CreateEnum
CREATE TYPE "GatewayKind" AS ENUM ('lorawan', 'cellular', 'satellite');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AlertKind" ADD VALUE 'anomaly';
ALTER TYPE "AlertKind" ADD VALUE 'gateway_offline';

-- AlterEnum
BEGIN;
CREATE TYPE "RiskBand_new" AS ENUM ('normal', 'moderate', 'high', 'critical');
ALTER TABLE "animals" ALTER COLUMN "band" DROP DEFAULT;
-- Remap the old three-band scale onto the paper's four-band ladder. A blind
-- cast would fail here: 'healthy' and 'watch' do not exist in the new type.
ALTER TABLE "animals" ALTER COLUMN "band" TYPE "RiskBand_new" USING (
  CASE "band"::text
    WHEN 'healthy' THEN 'normal'
    WHEN 'watch'   THEN 'moderate'
    WHEN 'high'    THEN 'high'
    ELSE 'normal'
  END
)::"RiskBand_new";
ALTER TYPE "RiskBand" RENAME TO "RiskBand_old";
ALTER TYPE "RiskBand_new" RENAME TO "RiskBand";
DROP TYPE "RiskBand_old";
ALTER TABLE "animals" ALTER COLUMN "band" SET DEFAULT 'normal';
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "Severity_new" AS ENUM ('critical', 'high', 'moderate', 'info');
-- 'watch' becomes 'moderate'; 'critical' is new and has no historical rows.
ALTER TABLE "alerts" ALTER COLUMN "severity" TYPE "Severity_new" USING (
  CASE "severity"::text
    WHEN 'watch' THEN 'moderate'
    WHEN 'high'  THEN 'high'
    WHEN 'info'  THEN 'info'
    ELSE 'info'
  END
)::"Severity_new";
ALTER TYPE "Severity" RENAME TO "Severity_old";
ALTER TYPE "Severity_new" RENAME TO "Severity";
DROP TYPE "Severity_old";
COMMIT;

-- AlterTable
ALTER TABLE "animals" ALTER COLUMN "band" SET DEFAULT 'normal';

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "airtimeMs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "edgeProcessing" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "gatewayId" TEXT,
ADD COLUMN     "link" "LinkType" NOT NULL DEFAULT 'lorawan',
ADD COLUMN     "queueDepth" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rssi" INTEGER NOT NULL DEFAULT -75,
ADD COLUMN     "snr" DOUBLE PRECISION NOT NULL DEFAULT 9,
ADD COLUMN     "spreadingFactor" INTEGER NOT NULL DEFAULT 9;

-- AlterTable
ALTER TABLE "vitals" ADD COLUMN     "airQuality" INTEGER NOT NULL DEFAULT 48,
ADD COLUMN     "ambientTemp" DOUBLE PRECISION NOT NULL DEFAULT 27,
ADD COLUMN     "clinical" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "distance" DOUBLE PRECISION NOT NULL DEFAULT 92,
ADD COLUMN     "feeding" INTEGER NOT NULL DEFAULT 13,
ADD COLUMN     "hrv" DOUBLE PRECISION NOT NULL DEFAULT 68,
ADD COLUMN     "imputed" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "lon" DOUBLE PRECISION,
ADD COLUMN     "rejected" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "sFused" DOUBLE PRECISION,
ADD COLUMN     "sIforest" DOUBLE PRECISION,
ADD COLUMN     "sLstm" DOUBLE PRECISION,
ADD COLUMN     "steps" INTEGER NOT NULL DEFAULT 118,
ADD COLUMN     "thi" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "gateways" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "GatewayKind" NOT NULL DEFAULT 'lorawan',
    "backhaul" "GatewayKind" NOT NULL DEFAULT 'cellular',
    "status" "DeviceStatus" NOT NULL DEFAULT 'provisioned',
    "lat" DOUBLE PRECISION,
    "lon" DOUBLE PRECISION,
    "rangeM" INTEGER NOT NULL DEFAULT 4000,
    "packetsIn" INTEGER NOT NULL DEFAULT 0,
    "packetsDropped" INTEGER NOT NULL DEFAULT 0,
    "queuedReadings" INTEGER NOT NULL DEFAULT 0,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gateways_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gateways_farmId_idx" ON "gateways"("farmId");

-- AddForeignKey
ALTER TABLE "gateways" ADD CONSTRAINT "gateways_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_gatewayId_fkey" FOREIGN KEY ("gatewayId") REFERENCES "gateways"("id") ON DELETE SET NULL ON UPDATE CASCADE;

