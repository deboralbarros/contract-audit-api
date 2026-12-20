-- Source systems (read-only for the application). Shapes follow the challenge spec.
CREATE SCHEMA src AUTHORIZATION postgres;

CREATE TABLE src.tb_contratos_mestre (
  cd_contrato        varchar(20) PRIMARY KEY,
  cd_categoria       varchar(30) NOT NULL,
  cd_regional        varchar(10) NOT NULL,
  dt_inicio_orig     varchar(10),            -- 'DD/MM/YYYY' as text
  dt_fim_orig        varchar(10),
  dt_prorrogacao_fim varchar(10),
  vl_teto_inicial    numeric(15,2) NOT NULL,
  vl_aditivo_1       numeric(15,2),          -- fixed columns for amendments
  vl_aditivo_2       numeric(15,2),
  vl_saldo_calculado numeric(15,2),          -- initial consolidated balance only
  ds_obs_juridica    text
);

CREATE TABLE src.tb_itens_lpu_origem (
  id_seq             integer PRIMARY KEY,
  cd_contrato        varchar(20) NOT NULL,   -- no formal FK in the source
  cd_item_servico    varchar(30) NOT NULL,
  vl_unitario        numeric(15,2) NOT NULL,
  dt_inicio_vigencia varchar(10),
  dt_fim_vigencia    varchar(10),            -- may stay NULL after a new readjustment
  nr_aditivo_origem  integer
);

CREATE TABLE src.tb_medicoes_campo (
  id_boletim          integer PRIMARY KEY,
  cd_contrato         varchar(20) NOT NULL,
  cd_item_servico     varchar(30) NOT NULL,
  dt_execucao_servico varchar(10),
  dt_aprovacao_campo  varchar(10),
  qtd_medida          numeric(15,3) NOT NULL,
  pct_sla_atingido    numeric(5,2)           -- raw SLA, no deflators
);

CREATE TABLE src.tb_faturas_sap (
  id_lancamento       integer PRIMARY KEY,   -- technical key: nr_doc_miro repeats
  nr_doc_miro         varchar(20) NOT NULL,
  cd_contrato         varchar(20) NOT NULL,
  id_boletim_ref      integer,               -- NULL when invoice precedes the bulletin
  tp_movimento        varchar(10) NOT NULL CHECK (tp_movimento IN ('FATURA','ESTORNO')),
  dt_emissao_nf       varchar(10),
  qtd_faturada        numeric(15,3) NOT NULL,
  vl_unitario_cobrado numeric(15,2) NOT NULL,
  vl_total_movimento  numeric(15,2) NOT NULL -- ESTORNO stored as a positive value
);

CREATE TABLE src.tb_anexos_ged (
  id_anexo              integer PRIMARY KEY,
  cd_contrato           varchar(20) NOT NULL,
  tp_documento          varchar(30) NOT NULL,
  nm_arquivo            varchar(120) NOT NULL,
  dt_upload             varchar(10),
  conteudo_extraido_txt text
);
