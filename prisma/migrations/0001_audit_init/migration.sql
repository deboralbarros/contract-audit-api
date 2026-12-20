-- The audit schema is created by docker/db-init and owned by audit_owner; guard so this also works on an empty shadow database.
DO $schema$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'audit') THEN
    CREATE SCHEMA "audit";
  END IF;
END
$schema$;

CREATE TYPE "audit"."ExceptionStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISMISSED');

CREATE TYPE "audit"."DecisionType" AS ENUM ('CONFIRM', 'DISMISS');

CREATE TYPE "audit"."ExtractionStatus" AS ENUM ('EXTRACTION_PENDING', 'PENDING_REVIEW', 'APPROVED', 'REJECTED');

CREATE TYPE "audit"."ReviewStatus" AS ENUM ('OPEN', 'RESOLVED');

CREATE TYPE "audit"."UserRole" AS ENUM ('MANAGER', 'ANALYST');

CREATE TABLE "audit"."contract" (
    "code" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "regional" TEXT NOT NULL,
    "start_date" DATE,
    "original_end_date" DATE,
    "extension_end_date" DATE,
    "ceiling_cents" BIGINT NOT NULL,
    "addendum_1_cents" BIGINT,
    "addendum_2_cents" BIGINT,
    "declared_initial_balance_cents" BIGINT,
    "legal_notes" TEXT,
    "source_hash" TEXT NOT NULL,
    "last_ingested_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contract_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "audit"."contract_event" (
    "id" BIGSERIAL NOT NULL,
    "contract_code" TEXT NOT NULL,
    "event_key" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "effective_date" DATE NOT NULL,
    "end_date" DATE,
    "amount_cents" BIGINT,
    "addendum_index" INTEGER,
    "origin" TEXT NOT NULL,
    "source_ref" TEXT NOT NULL,
    "quote" TEXT,
    "needs_review" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "superseded_at" TIMESTAMPTZ(3),

    CONSTRAINT "contract_event_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."price_version" (
    "id" BIGSERIAL NOT NULL,
    "contract_code" TEXT NOT NULL,
    "source_seq" INTEGER NOT NULL,
    "item_code" TEXT NOT NULL,
    "unit_price_cents" BIGINT NOT NULL,
    "valid_from" DATE,
    "source_valid_to" DATE,
    "resolved_to" DATE,
    "addendum_origin" INTEGER,

    CONSTRAINT "price_version_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."measurement" (
    "id" BIGSERIAL NOT NULL,
    "contract_code" TEXT NOT NULL,
    "source_id" INTEGER NOT NULL,
    "item_code" TEXT NOT NULL,
    "execution_date" DATE,
    "approval_date" DATE,
    "qty" DECIMAL(15,3) NOT NULL,
    "sla_pct" DECIMAL(5,2),

    CONSTRAINT "measurement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."invoice_entry" (
    "id" BIGSERIAL NOT NULL,
    "contract_code" TEXT NOT NULL,
    "source_id" INTEGER NOT NULL,
    "doc_number" TEXT NOT NULL,
    "bulletin_ref" INTEGER,
    "type" TEXT NOT NULL,
    "issue_date" DATE,
    "qty" DECIMAL(15,3) NOT NULL,
    "unit_price_cents" BIGINT NOT NULL,
    "total_cents" BIGINT NOT NULL,
    "signed_cents" BIGINT NOT NULL,
    "linked_measurement_id" BIGINT,
    "link_status" TEXT NOT NULL,

    CONSTRAINT "invoice_entry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."ledger_entry" (
    "id" BIGSERIAL NOT NULL,
    "contract_code" TEXT NOT NULL,
    "invoice_source_id" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "signed_cents" BIGINT NOT NULL,
    "cumulative_consumed_cents" BIGINT NOT NULL,
    "ceiling_cents" BIGINT NOT NULL,
    "balance_cents" BIGINT NOT NULL,
    "overrun" BOOLEAN NOT NULL,

    CONSTRAINT "ledger_entry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."audit_exception" (
    "id" BIGSERIAL NOT NULL,
    "contract_code" TEXT NOT NULL,
    "natural_key" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "rule_id" TEXT NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "impact_cents" BIGINT,
    "evidence" JSONB NOT NULL,
    "status" "audit"."ExceptionStatus" NOT NULL DEFAULT 'PENDING',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,
    "first_detected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_detected_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "audit_exception_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."exception_decision" (
    "id" BIGSERIAL NOT NULL,
    "exception_id" BIGINT NOT NULL,
    "decision" "audit"."DecisionType" NOT NULL,
    "reason" TEXT NOT NULL,
    "decided_by" TEXT NOT NULL,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exception_decision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."manual_review_item" (
    "id" BIGSERIAL NOT NULL,
    "contract_code" TEXT NOT NULL,
    "natural_key" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "raw_dates" JSONB NOT NULL,
    "status" "audit"."ReviewStatus" NOT NULL DEFAULT 'OPEN',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "detected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "manual_review_item_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."document" (
    "id" BIGSERIAL NOT NULL,
    "contract_code" TEXT NOT NULL,
    "source_id" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "uploaded_at" DATE,
    "content_sha256" TEXT NOT NULL,
    "char_count" INTEGER NOT NULL,
    "parse_report" JSONB NOT NULL,
    "ingested_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "document_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."extraction" (
    "id" BIGSERIAL NOT NULL,
    "document_id" BIGINT NOT NULL,
    "content_sha256" TEXT NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" "audit"."ExtractionStatus" NOT NULL,
    "proposed_events" JSONB NOT NULL,
    "discarded_fields" JSONB NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "estimated_cost_usd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "failure_reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "decided_by" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "reject_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "extraction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."approved_event" (
    "id" BIGSERIAL NOT NULL,
    "contract_code" TEXT NOT NULL,
    "extraction_id" BIGINT NOT NULL,
    "idx" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "addendum_index" INTEGER,
    "quote" TEXT NOT NULL,
    "source_ref" TEXT NOT NULL,
    "approved_by" TEXT NOT NULL,
    "approved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approved_event_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."ingestion_run" (
    "id" BIGSERIAL NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "status" TEXT NOT NULL,
    "triggered_by" TEXT NOT NULL,
    "contracts_total" INTEGER NOT NULL DEFAULT 0,
    "contracts_processed" INTEGER NOT NULL DEFAULT 0,
    "contracts_skipped" INTEGER NOT NULL DEFAULT 0,
    "contracts_failed" INTEGER NOT NULL DEFAULT 0,
    "details" JSONB,

    CONSTRAINT "ingestion_run_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."audit_log" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit"."api_user" (
    "id" BIGSERIAL NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "audit"."UserRole" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_user_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "contract_category_idx" ON "audit"."contract"("category");

CREATE INDEX "contract_event_contract_code_effective_date_idx" ON "audit"."contract_event"("contract_code", "effective_date");

CREATE UNIQUE INDEX "contract_event_contract_code_event_key_key" ON "audit"."contract_event"("contract_code", "event_key");

CREATE UNIQUE INDEX "price_version_source_seq_key" ON "audit"."price_version"("source_seq");

CREATE INDEX "price_version_contract_code_item_code_valid_from_idx" ON "audit"."price_version"("contract_code", "item_code", "valid_from");

CREATE UNIQUE INDEX "measurement_source_id_key" ON "audit"."measurement"("source_id");

CREATE INDEX "measurement_contract_code_idx" ON "audit"."measurement"("contract_code");

CREATE UNIQUE INDEX "invoice_entry_source_id_key" ON "audit"."invoice_entry"("source_id");

CREATE INDEX "invoice_entry_contract_code_doc_number_idx" ON "audit"."invoice_entry"("contract_code", "doc_number");

CREATE INDEX "ledger_entry_contract_code_seq_idx" ON "audit"."ledger_entry"("contract_code", "seq");

CREATE UNIQUE INDEX "ledger_entry_contract_code_invoice_source_id_key" ON "audit"."ledger_entry"("contract_code", "invoice_source_id");

CREATE INDEX "audit_exception_status_active_idx" ON "audit"."audit_exception"("status", "active");

CREATE UNIQUE INDEX "audit_exception_contract_code_natural_key_key" ON "audit"."audit_exception"("contract_code", "natural_key");

CREATE UNIQUE INDEX "exception_decision_exception_id_key" ON "audit"."exception_decision"("exception_id");

CREATE UNIQUE INDEX "manual_review_item_contract_code_natural_key_key" ON "audit"."manual_review_item"("contract_code", "natural_key");

CREATE UNIQUE INDEX "document_source_id_key" ON "audit"."document"("source_id");

CREATE INDEX "document_contract_code_idx" ON "audit"."document"("contract_code");

CREATE INDEX "document_content_sha256_idx" ON "audit"."document"("content_sha256");

CREATE INDEX "extraction_status_idx" ON "audit"."extraction"("status");

CREATE UNIQUE INDEX "extraction_content_sha256_prompt_version_model_key" ON "audit"."extraction"("content_sha256", "prompt_version", "model");

CREATE INDEX "approved_event_contract_code_idx" ON "audit"."approved_event"("contract_code");

CREATE UNIQUE INDEX "approved_event_extraction_id_idx_key" ON "audit"."approved_event"("extraction_id", "idx");

CREATE INDEX "audit_log_entity_type_entity_id_idx" ON "audit"."audit_log"("entity_type", "entity_id");

CREATE UNIQUE INDEX "api_user_username_key" ON "audit"."api_user"("username");

ALTER TABLE "audit"."contract_event" ADD CONSTRAINT "contract_event_contract_code_fkey" FOREIGN KEY ("contract_code") REFERENCES "audit"."contract"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."price_version" ADD CONSTRAINT "price_version_contract_code_fkey" FOREIGN KEY ("contract_code") REFERENCES "audit"."contract"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."measurement" ADD CONSTRAINT "measurement_contract_code_fkey" FOREIGN KEY ("contract_code") REFERENCES "audit"."contract"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."invoice_entry" ADD CONSTRAINT "invoice_entry_contract_code_fkey" FOREIGN KEY ("contract_code") REFERENCES "audit"."contract"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."invoice_entry" ADD CONSTRAINT "invoice_entry_linked_measurement_id_fkey" FOREIGN KEY ("linked_measurement_id") REFERENCES "audit"."measurement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "audit"."ledger_entry" ADD CONSTRAINT "ledger_entry_contract_code_fkey" FOREIGN KEY ("contract_code") REFERENCES "audit"."contract"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."audit_exception" ADD CONSTRAINT "audit_exception_contract_code_fkey" FOREIGN KEY ("contract_code") REFERENCES "audit"."contract"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."exception_decision" ADD CONSTRAINT "exception_decision_exception_id_fkey" FOREIGN KEY ("exception_id") REFERENCES "audit"."audit_exception"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."manual_review_item" ADD CONSTRAINT "manual_review_item_contract_code_fkey" FOREIGN KEY ("contract_code") REFERENCES "audit"."contract"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."document" ADD CONSTRAINT "document_contract_code_fkey" FOREIGN KEY ("contract_code") REFERENCES "audit"."contract"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."extraction" ADD CONSTRAINT "extraction_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "audit"."document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."approved_event" ADD CONSTRAINT "approved_event_contract_code_fkey" FOREIGN KEY ("contract_code") REFERENCES "audit"."contract"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit"."approved_event" ADD CONSTRAINT "approved_event_extraction_id_fkey" FOREIGN KEY ("extraction_id") REFERENCES "audit"."extraction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
