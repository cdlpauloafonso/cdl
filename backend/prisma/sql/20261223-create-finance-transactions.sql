DO $$ BEGIN
  CREATE TYPE "FinanceMovementType" AS ENUM ('income', 'expense', 'transfer');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "FinanceTransactionStatus" AS ENUM ('draft', 'pending', 'partial', 'paid', 'received', 'cancelled', 'reversed', 'completed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "FinanceAccountKind" AS ENUM ('bank', 'cash', 'wallet');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "FinanceContactKind" AS ENUM ('customer', 'supplier', 'employee', 'payee');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "FinanceScheduleKind" AS ENUM ('single', 'installment', 'recurring');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "FinanceRecurrenceFrequency" AS ENUM ('daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "FinanceAttachmentKind" AS ENUM ('invoice', 'receipt', 'payment_proof', 'boleto', 'contract', 'other');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "FinanceSequence" (
  "tenantId" TEXT NOT NULL,
  "nextCode" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "FinanceSequence_pkey" PRIMARY KEY ("tenantId")
);

CREATE TABLE IF NOT EXISTS "FinanceCategory" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL DEFAULT 'cdl-paulo-afonso',
  "name" TEXT NOT NULL,
  "parentId" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FinanceAccount" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL DEFAULT 'cdl-paulo-afonso',
  "name" TEXT NOT NULL,
  "kind" "FinanceAccountKind" NOT NULL,
  "institution" TEXT,
  "agency" TEXT,
  "accountNumber" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FinanceCostCenter" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL DEFAULT 'cdl-paulo-afonso',
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceCostCenter_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FinanceContact" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL DEFAULT 'cdl-paulo-afonso',
  "kind" "FinanceContactKind" NOT NULL,
  "name" TEXT NOT NULL,
  "document" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceContact_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FinanceRecurrenceRule" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL DEFAULT 'cdl-paulo-afonso',
  "frequency" "FinanceRecurrenceFrequency" NOT NULL,
  "intervalCount" INTEGER NOT NULL DEFAULT 1,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceRecurrenceRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FinanceTransaction" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL DEFAULT 'cdl-paulo-afonso',
  "code" TEXT NOT NULL,
  "type" "FinanceMovementType" NOT NULL,
  "description" TEXT NOT NULL,
  "categoryId" TEXT,
  "subcategoryId" TEXT,
  "costCenterId" TEXT,
  "originalAmountCents" INTEGER NOT NULL,
  "discountCents" INTEGER NOT NULL DEFAULT 0,
  "surchargeCents" INTEGER NOT NULL DEFAULT 0,
  "interestCents" INTEGER NOT NULL DEFAULT 0,
  "fineCents" INTEGER NOT NULL DEFAULT 0,
  "totalAmountCents" INTEGER NOT NULL,
  "paidAmountCents" INTEGER NOT NULL DEFAULT 0,
  "remainingAmountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'BRL',
  "competenceDate" TIMESTAMP(3) NOT NULL,
  "issueDate" TIMESTAMP(3),
  "dueDate" TIMESTAMP(3),
  "paymentDate" TIMESTAMP(3),
  "reconciledAt" TIMESTAMP(3),
  "contactId" TEXT,
  "accountId" TEXT,
  "destinationAccountId" TEXT,
  "paymentMethod" TEXT,
  "status" "FinanceTransactionStatus" NOT NULL DEFAULT 'pending',
  "scheduleKind" "FinanceScheduleKind" NOT NULL DEFAULT 'single',
  "installmentCount" INTEGER,
  "installmentNumber" INTEGER,
  "parentTransactionId" TEXT,
  "recurrenceRuleId" TEXT,
  "notes" TEXT,
  "cancelReason" TEXT,
  "createdBy" TEXT,
  "createdByEmail" TEXT,
  "updatedBy" TEXT,
  "updatedByEmail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceTransaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FinanceTransactionPayment" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL DEFAULT 'cdl-paulo-afonso',
  "transactionId" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "paidAt" TIMESTAMP(3) NOT NULL,
  "method" TEXT,
  "accountId" TEXT,
  "notes" TEXT,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceTransactionPayment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FinanceTransactionAttachment" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL DEFAULT 'cdl-paulo-afonso',
  "transactionId" TEXT NOT NULL,
  "kind" "FinanceAttachmentKind" NOT NULL DEFAULT 'other',
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceTransactionAttachment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "FinanceTransactionHistory" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL DEFAULT 'cdl-paulo-afonso',
  "transactionId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "userId" TEXT,
  "userEmail" TEXT,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceTransactionHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "FinanceCategory_tenantId_parentId_idx" ON "FinanceCategory" ("tenantId", "parentId");
CREATE INDEX IF NOT EXISTS "FinanceCategory_tenantId_name_idx" ON "FinanceCategory" ("tenantId", "name");
CREATE INDEX IF NOT EXISTS "FinanceAccount_tenantId_kind_idx" ON "FinanceAccount" ("tenantId", "kind");
CREATE INDEX IF NOT EXISTS "FinanceCostCenter_tenantId_name_idx" ON "FinanceCostCenter" ("tenantId", "name");
CREATE INDEX IF NOT EXISTS "FinanceContact_tenantId_name_idx" ON "FinanceContact" ("tenantId", "name");
CREATE INDEX IF NOT EXISTS "FinanceContact_tenantId_document_idx" ON "FinanceContact" ("tenantId", "document");
CREATE INDEX IF NOT EXISTS "FinanceRecurrenceRule_tenantId_idx" ON "FinanceRecurrenceRule" ("tenantId");
CREATE UNIQUE INDEX IF NOT EXISTS "FinanceTransaction_tenantId_code_key" ON "FinanceTransaction" ("tenantId", "code");
CREATE INDEX IF NOT EXISTS "FinanceTransaction_tenantId_competenceDate_idx" ON "FinanceTransaction" ("tenantId", "competenceDate");
CREATE INDEX IF NOT EXISTS "FinanceTransaction_tenantId_dueDate_idx" ON "FinanceTransaction" ("tenantId", "dueDate");
CREATE INDEX IF NOT EXISTS "FinanceTransaction_tenantId_status_idx" ON "FinanceTransaction" ("tenantId", "status");
CREATE INDEX IF NOT EXISTS "FinanceTransaction_tenantId_parentTransactionId_idx" ON "FinanceTransaction" ("tenantId", "parentTransactionId");
CREATE INDEX IF NOT EXISTS "FinanceTransactionPayment_tenantId_transactionId_idx" ON "FinanceTransactionPayment" ("tenantId", "transactionId");
CREATE INDEX IF NOT EXISTS "FinanceTransactionAttachment_tenantId_transactionId_idx" ON "FinanceTransactionAttachment" ("tenantId", "transactionId");
CREATE INDEX IF NOT EXISTS "FinanceTransactionHistory_tenantId_transactionId_createdAt_idx" ON "FinanceTransactionHistory" ("tenantId", "transactionId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "FinanceCategory"
    ADD CONSTRAINT "FinanceCategory_parentId_fkey"
    FOREIGN KEY ("parentId") REFERENCES "FinanceCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "FinanceTransaction"
    ADD CONSTRAINT "FinanceTransaction_recurrenceRuleId_fkey"
    FOREIGN KEY ("recurrenceRuleId") REFERENCES "FinanceRecurrenceRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "FinanceTransactionPayment"
    ADD CONSTRAINT "FinanceTransactionPayment_transactionId_fkey"
    FOREIGN KEY ("transactionId") REFERENCES "FinanceTransaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "FinanceTransactionAttachment"
    ADD CONSTRAINT "FinanceTransactionAttachment_transactionId_fkey"
    FOREIGN KEY ("transactionId") REFERENCES "FinanceTransaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "FinanceTransactionHistory"
    ADD CONSTRAINT "FinanceTransactionHistory_transactionId_fkey"
    FOREIGN KEY ("transactionId") REFERENCES "FinanceTransaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
