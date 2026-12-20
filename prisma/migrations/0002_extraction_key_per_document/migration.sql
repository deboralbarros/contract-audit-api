-- The incremental-cache key now includes the document, so an extraction is never shared between documents
-- (and therefore never between contracts that happen to have identical attachment text).
DROP INDEX "audit"."extraction_content_sha256_prompt_version_model_key";

CREATE UNIQUE INDEX "extraction_document_id_content_sha256_prompt_version_model_key" ON "audit"."extraction"("document_id", "content_sha256", "prompt_version", "model");
