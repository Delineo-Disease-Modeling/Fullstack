CREATE TABLE "OsmTile" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "tileX" INTEGER NOT NULL,
    "tileY" INTEGER NOT NULL,
    "tileSize" TEXT NOT NULL,
    "queryVersion" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "elementCount" INTEGER NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    CONSTRAINT "OsmTile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OsmTile_kind_tileX_tileY_tileSize_queryVersion_key"
    ON "OsmTile"("kind", "tileX", "tileY", "tileSize", "queryVersion");

CREATE TABLE "Census" (
 "id" TEXT PRIMARY KEY, "year" INTEGER NOT NULL, "dataset" TEXT NOT NULL,
 "queryKey" TEXT NOT NULL, "query" JSONB NOT NULL, "payload" JSONB NOT NULL,
 "sourceUrl" TEXT NOT NULL, "fetchedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE ("year", "dataset", "queryKey")
);

CREATE TABLE "GeographyShapefiles" (
 "id" TEXT PRIMARY KEY, "kind" TEXT NOT NULL, "scope" TEXT NOT NULL,
 "releaseYear" INTEGER NOT NULL, "geographyYear" INTEGER NOT NULL,
 "payload" BYTEA NOT NULL, "sourceUrl" TEXT NOT NULL, "fetchedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE ("kind", "scope", "releaseYear", "geographyYear")
);

CREATE TABLE "Lodes" (
 "id" TEXT PRIMARY KEY, "release" TEXT NOT NULL, "year" INTEGER NOT NULL,
 "jobType" TEXT NOT NULL, "geographyYear" INTEGER NOT NULL, "workplaceState" TEXT NOT NULL,
 "preparationVersion" INTEGER NOT NULL, "status" TEXT NOT NULL,
 "owner" TEXT, "heartbeatAt" TIMESTAMP(3) NOT NULL, "completedAt" TIMESTAMP(3),
 "sources" JSONB NOT NULL, "error" TEXT, "flowCount" INTEGER NOT NULL DEFAULT 0,
 UNIQUE ("release", "year", "jobType", "geographyYear", "workplaceState", "preparationVersion"),
 CHECK ("status" IN ('PREPARING', 'READY', 'UNAVAILABLE', 'FAILED'))
);

CREATE TABLE "LodesJobCount" (
 "datasetId" TEXT NOT NULL REFERENCES "Lodes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "homeCbg" TEXT NOT NULL, "workCbg" TEXT NOT NULL, "jobs" BIGINT NOT NULL CHECK ("jobs" >= 0),
 PRIMARY KEY ("datasetId", "homeCbg", "workCbg")
);

CREATE INDEX "LodesJobCount_datasetId_workCbg_idx" ON "LodesJobCount"("datasetId", "workCbg");
