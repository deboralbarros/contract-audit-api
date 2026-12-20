-- The src schema is created and loaded by docker/db-init (as superuser). This migration only mirrors it,
-- guarded, so Prisma's migration history matches schema.prisma and the shadow database has the same shape.
-- On the real database it is a no-op: the tables already exist and audit_owner has no DDL rights on src.
DO $mirror$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'src') THEN
    CREATE SCHEMA "src";
  END IF;
  IF to_regclass('src.tb_anexos_ged') IS NULL THEN
    EXECUTE $ddl$CREATE TABLE "src"."tb_anexos_ged" (
    "id_anexo" INTEGER NOT NULL,
    "cd_contrato" VARCHAR(20) NOT NULL,
    "tp_documento" VARCHAR(30) NOT NULL,
    "nm_arquivo" VARCHAR(120) NOT NULL,
    "dt_upload" VARCHAR(10),
    "conteudo_extraido_txt" TEXT,

    CONSTRAINT "tb_anexos_ged_pkey" PRIMARY KEY ("id_anexo")
)$ddl$;
  END IF;
  IF to_regclass('src.tb_contratos_mestre') IS NULL THEN
    EXECUTE $ddl$CREATE TABLE "src"."tb_contratos_mestre" (
    "cd_contrato" VARCHAR(20) NOT NULL,
    "cd_categoria" VARCHAR(30) NOT NULL,
    "cd_regional" VARCHAR(10) NOT NULL,
    "dt_inicio_orig" VARCHAR(10),
    "dt_fim_orig" VARCHAR(10),
    "dt_prorrogacao_fim" VARCHAR(10),
    "vl_teto_inicial" DECIMAL(15,2) NOT NULL,
    "vl_aditivo_1" DECIMAL(15,2),
    "vl_aditivo_2" DECIMAL(15,2),
    "vl_saldo_calculado" DECIMAL(15,2),
    "ds_obs_juridica" TEXT,

    CONSTRAINT "tb_contratos_mestre_pkey" PRIMARY KEY ("cd_contrato")
)$ddl$;
  END IF;
  IF to_regclass('src.tb_faturas_sap') IS NULL THEN
    EXECUTE $ddl$CREATE TABLE "src"."tb_faturas_sap" (
    "id_lancamento" INTEGER NOT NULL,
    "nr_doc_miro" VARCHAR(20) NOT NULL,
    "cd_contrato" VARCHAR(20) NOT NULL,
    "id_boletim_ref" INTEGER,
    "tp_movimento" VARCHAR(10) NOT NULL,
    "dt_emissao_nf" VARCHAR(10),
    "qtd_faturada" DECIMAL(15,3) NOT NULL,
    "vl_unitario_cobrado" DECIMAL(15,2) NOT NULL,
    "vl_total_movimento" DECIMAL(15,2) NOT NULL,

    CONSTRAINT "tb_faturas_sap_pkey" PRIMARY KEY ("id_lancamento")
)$ddl$;
  END IF;
  IF to_regclass('src.tb_itens_lpu_origem') IS NULL THEN
    EXECUTE $ddl$CREATE TABLE "src"."tb_itens_lpu_origem" (
    "id_seq" INTEGER NOT NULL,
    "cd_contrato" VARCHAR(20) NOT NULL,
    "cd_item_servico" VARCHAR(30) NOT NULL,
    "vl_unitario" DECIMAL(15,2) NOT NULL,
    "dt_inicio_vigencia" VARCHAR(10),
    "dt_fim_vigencia" VARCHAR(10),
    "nr_aditivo_origem" INTEGER,

    CONSTRAINT "tb_itens_lpu_origem_pkey" PRIMARY KEY ("id_seq")
)$ddl$;
  END IF;
  IF to_regclass('src.tb_medicoes_campo') IS NULL THEN
    EXECUTE $ddl$CREATE TABLE "src"."tb_medicoes_campo" (
    "id_boletim" INTEGER NOT NULL,
    "cd_contrato" VARCHAR(20) NOT NULL,
    "cd_item_servico" VARCHAR(30) NOT NULL,
    "dt_execucao_servico" VARCHAR(10),
    "dt_aprovacao_campo" VARCHAR(10),
    "qtd_medida" DECIMAL(15,3) NOT NULL,
    "pct_sla_atingido" DECIMAL(5,2),

    CONSTRAINT "tb_medicoes_campo_pkey" PRIMARY KEY ("id_boletim")
)$ddl$;
  END IF;
END
$mirror$;
