-- CreateTable
CREATE TABLE "SalarySetting" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "baseSalary" INTEGER NOT NULL DEFAULT 0,
    "serviceTiers" JSONB,
    "productRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "residentTax" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalarySetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalarySetting_staffId_key" ON "SalarySetting"("staffId");

-- AddForeignKey
ALTER TABLE "SalarySetting" ADD CONSTRAINT "SalarySetting_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

