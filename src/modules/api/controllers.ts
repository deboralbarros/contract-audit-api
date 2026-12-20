import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { z, ZodTypeAny } from 'zod';
import { aiUnavailable, invalid } from '../../common/errors';
import { isValidIsoDate } from '../../core/dates/br-date';
import { ApiErrors, ManagerOnly, Secured } from '../../http/docs';
import { PARAM_PROBLEMS, validationDetails, ValidationIssue } from '../../i18n/messages.pt-BR';
import { PrismaClient } from '../../infra/prisma/prisma.service';
import { AuthService, Public, Roles } from '../auth/auth';
import { TokenClaims } from '../auth/token';
import { ApprovalService } from '../extraction/approval.service';
import { ExtractionService } from '../extraction/extraction.service';
import { IngestionService } from '../ingestion/ingestion.service';
import { DecisionService } from './decision.service';
import {
  BalanceDto, ContractDetail, ContractListItem, ContractStateDto, DecisionBody, ExceptionDecisionResult, ExceptionDto, ExtractionDecisionResult,
  ExtractionDto, ExtractionRunDto, HealthResponse, IngestionResponse, LoginBody, LoginResponse, ManualReviewDto, RejectBody, RunExtractionBody,
  TimelineEventDto, VersionBody,
} from './dto';
import { QueryService } from './query.service';

type Req_ = { user: TokenClaims };

function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input, { reportInput: true }); // reportInput: tells a missing field from a wrong value
  if (!r.success) throw invalid({ campos: validationDetails(r.error.issues as ValidationIssue[]) });
  return r.data;
}
const idParam = (raw: string): bigint => {
  if (!/^\d{1,18}$/.test(raw)) throw invalid({ campos: [{ campo: 'id', problema: PARAM_PROBLEMS.idNotInteger }] });
  return BigInt(raw);
};
const versioned = z.object({ version: z.number().int().min(0) }).strict();
const withVersion = { version: z.number().int().min(0) };

@ApiTags('Saúde')
@Controller()
export class HealthController {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  @ApiOperation({ summary: 'Verifica se a API e o banco respondem', description: 'Pública. Usada pelo healthcheck do Compose.' })
  @ApiOkResponse({ type: HealthResponse })
  @ApiErrors('INTERNAL_ERROR')
  @Public() @Get('health')
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }
}

@ApiTags('Autenticação')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @ApiOperation({
    summary: 'Login: obtém o token JWT',
    description: 'Fluxo: envie usuário e senha, copie o `token` da resposta e use-o como `Authorization: Bearer <token>` (botão Authorize). Vale 8 horas. Usuário inexistente e senha errada dão a mesma resposta.',
  })
  @ApiBody({ type: LoginBody })
  @ApiCreatedResponse({ type: LoginResponse })
  @ApiErrors('INVALID_CREDENTIALS', 'INVALID_REQUEST', 'INTERNAL_ERROR')
  @Public() @Post('login')
  login(@Body() body: unknown) {
    const b = parse(z.object({ username: z.string().min(1), password: z.string().min(1) }).strict(), body);
    return this.auth.login(b.username, b.password);
  }
}

@ApiTags('Contratos e auditoria')
@Controller()
export class AuditController {
  constructor(
    private readonly q: QueryService,
    private readonly decisions: DecisionService,
    private readonly ingestion: IngestionService,
  ) {}

  @ApiOperation({ summary: 'Roda a ingestão da origem (idempotente)', description: 'Reingere todos os contratos; o que não mudou é pulado e decisões humanas nunca são sobrescritas. Exclusivo de MANAGER.' })
  @ApiCreatedResponse({ type: IngestionResponse })
  @Secured() @ManagerOnly() @ApiErrors('INTERNAL_ERROR')
  @Post('ingestion/run')
  runIngestion(@Req() req: Req_) {
    return this.ingestion.runAll(`api:${req.user.sub}`);
  }

  @ApiOperation({ summary: 'Lista contratos com exceções e revisões abertas' })
  @ApiQuery({ name: 'category', required: false, enum: ['TELECOM', 'WORKS', 'CLEANING'] })
  @ApiOkResponse({ type: ContractListItem, isArray: true })
  @Secured() @ApiErrors('INTERNAL_ERROR')
  @Get('contracts') contracts(@Query('category') category?: string) { return this.q.listContracts(category); }
  @ApiOperation({ summary: 'Resumo de um contrato' })
  @ApiParam({ name: 'code', example: 'CT-009' })
  @ApiOkResponse({ type: ContractDetail })
  @Secured() @ApiErrors('CONTRACT_NOT_FOUND', 'INTERNAL_ERROR')
  @Get('contracts/:code') contract(@Param('code') code: string) { return this.q.getContract(code); }
  @ApiOperation({ summary: 'Linha do tempo consolidada', description: 'Eventos vigentes com origem (origem estruturada, texto entendido pelo parser ou IA aprovada) e citação literal quando houver.' })
  @ApiParam({ name: 'code', example: 'CT-018' })
  @ApiOkResponse({ type: TimelineEventDto, isArray: true })
  @Secured() @ApiErrors('CONTRACT_NOT_FOUND', 'INTERNAL_ERROR')
  @Get('contracts/:code/timeline') timeline(@Param('code') code: string) { return this.q.timeline(code); }
  @ApiOperation({ summary: 'Razão e saldo do contrato', description: 'Saldo de cada lançamento usa o teto em vigor na data de emissão da NF.' })
  @ApiParam({ name: 'code', example: 'CT-009' })
  @ApiOkResponse({ type: BalanceDto })
  @Secured() @ApiErrors('CONTRACT_NOT_FOUND', 'INTERNAL_ERROR')
  @Get('contracts/:code/balance') balance(@Param('code') code: string) { return this.q.balance(code); }

  @ApiOperation({ summary: 'Estado do contrato na data de execução do serviço', description: 'Vigente, suspenso, encerrado, fora de vigência ou prazo indefinido, com o teto em vigor na data.' })
  @ApiParam({ name: 'code', example: 'CT-018' })
  @ApiQuery({ name: 'executionDate', required: true, example: '2025-02-15', description: 'AAAA-MM-DD' })
  @ApiOkResponse({ type: ContractStateDto })
  @Secured() @ApiErrors('INVALID_REQUEST', 'CONTRACT_NOT_FOUND', 'INTERNAL_ERROR')
  @Get('contracts/:code/state')
  state(@Param('code') code: string, @Query('executionDate') executionDate?: string) {
    if (!executionDate || !/^\d{4}-\d{2}-\d{2}$/.test(executionDate) || !isValidIsoDate(executionDate)) {
      throw invalid({ campos: [{ campo: 'executionDate', problema: PARAM_PROBLEMS.dateInvalid }] });
    }
    return this.q.state(code, executionDate);
  }

  @ApiOperation({ summary: 'Lista exceções detectadas' })
  @ApiQuery({ name: 'contract', required: false, example: 'CT-009' })
  @ApiQuery({ name: 'status', required: false, enum: ['PENDING', 'CONFIRMED', 'DISMISSED'] })
  @ApiQuery({ name: 'code', required: false, example: 'BALANCE_EXCEEDED' })
  @ApiOkResponse({ type: ExceptionDto, isArray: true })
  @Secured() @ApiErrors('INVALID_REQUEST', 'INTERNAL_ERROR')
  @Get('exceptions')
  exceptions(@Query('contract') contract?: string, @Query('status') status?: string, @Query('code') code?: string) {
    if (status && !['PENDING', 'CONFIRMED', 'DISMISSED'].includes(status)) throw invalid({ campos: [{ campo: 'status', problema: PARAM_PROBLEMS.option(['PENDING', 'CONFIRMED', 'DISMISSED']) }] });
    return this.q.exceptions({ contract, status, code });
  }

  @ApiOperation({ summary: 'Decide uma exceção (confirmar ou descartar)', description: 'Trava otimista: envie a `version` que você viu. Em chamadas paralelas só uma vence; as outras recebem 409.' })
  @ApiParam({ name: 'id', example: '14' })
  @ApiBody({ type: DecisionBody })
  @ApiCreatedResponse({ type: ExceptionDecisionResult })
  @Secured() @ApiErrors('INVALID_REQUEST', 'EXCEPTION_NOT_FOUND', 'VERSION_CONFLICT', 'INTERNAL_ERROR')
  @Post('exceptions/:id/decision')
  decide(@Param('id') id: string, @Body() body: unknown, @Req() req: Req_) {
    const b = parse(z.object({ ...withVersion, decision: z.enum(['CONFIRM', 'DISMISS']), reason: z.string().trim().min(3) }).strict(), body);
    return this.decisions.decide(idParam(id), b.version, b.decision, b.reason, req.user.sub);
  }

  @ApiOperation({ summary: 'Fila de revisão manual', description: 'Dados ambíguos ou inválidos que nunca são presumidos.' })
  @ApiQuery({ name: 'contract', required: false, example: 'CT-018' })
  @ApiOkResponse({ type: ManualReviewDto, isArray: true })
  @Secured() @ApiErrors('INTERNAL_ERROR')
  @Get('manual-review') manual(@Query('contract') contract?: string) { return this.q.manualReview(contract); }
}

@ApiTags('Extração por IA')
@Controller()
export class ExtractionController {
  constructor(private readonly q: QueryService, private readonly extraction: ExtractionService, private readonly approval: ApprovalService) {}

  @ApiOperation({
    summary: 'Roda a extração por IA',
    description: 'Envia ao Gemini só os documentos que o parser não entendeu e que ainda não têm resultado (cache por documento, hash, prompt e modelo). Respeita os tetos de tokens e custo por execução. Resultado fica em PENDING_REVIEW. Se a IA estiver indisponível para todos os documentos, responde 503; nada é perdido e o cálculo determinístico não é afetado.',
  })
  @ApiBody({ type: RunExtractionBody, required: false })
  @ApiCreatedResponse({ type: ExtractionRunDto })
  @Secured() @ManagerOnly() @ApiErrors('INVALID_REQUEST', 'AI_UNAVAILABLE', 'INTERNAL_ERROR')
  @Post('extractions/run')
  run(@Body() body: unknown, @Req() req: Req_) {
    const b = parse(z.object({ contract: z.string().regex(/^[A-Za-z0-9._-]+$/).optional() }).strict(), body ?? {});
    return this.extraction.run({ contractCode: b.contract, actor: req.user.sub }).then((summary) => {
      // Every candidate failed: the AI is down. Nothing was lost (documents stay "extraction pending").
      if (summary.considered > 0 && summary.failed === summary.considered) throw aiUnavailable({ resumo: summary });
      return summary;
    });
  }

  @ApiOperation({ summary: 'Lista extrações (propostas da IA)' })
  @ApiQuery({ name: 'contract', required: false, example: 'CT-018' })
  @ApiQuery({ name: 'status', required: false, enum: ['EXTRACTION_PENDING', 'PENDING_REVIEW', 'APPROVED', 'REJECTED'] })
  @ApiOkResponse({ type: ExtractionDto, isArray: true })
  @Secured() @ApiErrors('INVALID_REQUEST', 'INTERNAL_ERROR')
  @Get('extractions')
  list(@Query('contract') contract?: string, @Query('status') status?: string) {
    if (status && !['EXTRACTION_PENDING', 'PENDING_REVIEW', 'APPROVED', 'REJECTED'].includes(status)) throw invalid({ campos: [{ campo: 'status', problema: PARAM_PROBLEMS.option(['EXTRACTION_PENDING', 'PENDING_REVIEW', 'APPROVED', 'REJECTED']) }] });
    return this.q.extractions({ contract, status });
  }
  @ApiOperation({ summary: 'Detalha uma extração', description: 'Inclui as citações propostas, os campos descartados e o motivo, tokens e custo estimado.' })
  @ApiParam({ name: 'id', example: '1' })
  @ApiOkResponse({ type: ExtractionDto })
  @Secured() @ApiErrors('INVALID_REQUEST', 'EXTRACTION_NOT_FOUND', 'INTERNAL_ERROR')
  @Get('extractions/:id') one(@Param('id') id: string) { return this.q.extraction(idParam(id)); }

  @ApiOperation({ summary: 'Aprova uma extração', description: 'Cria eventos com origem `AI_APPROVED` e recalcula o contrato. Trava otimista pela `version`; só MANAGER.' })
  @ApiParam({ name: 'id', example: '1' })
  @ApiBody({ type: VersionBody })
  @ApiCreatedResponse({ type: ExtractionDecisionResult })
  @Secured() @ManagerOnly() @ApiErrors('INVALID_REQUEST', 'EXTRACTION_NOT_FOUND', 'VERSION_CONFLICT', 'INTERNAL_ERROR')
  @Post('extractions/:id/approve')
  approve(@Param('id') id: string, @Body() body: unknown, @Req() req: Req_) {
    return this.approval.approve(idParam(id), parse(versioned, body).version, req.user.sub);
  }

  @ApiOperation({ summary: 'Rejeita uma extração', description: 'Guarda o motivo e não altera nenhum cálculo. Trava otimista pela `version`; só MANAGER.' })
  @ApiParam({ name: 'id', example: '1' })
  @ApiBody({ type: RejectBody })
  @ApiCreatedResponse({ type: ExtractionDecisionResult })
  @Secured() @ManagerOnly() @ApiErrors('INVALID_REQUEST', 'EXTRACTION_NOT_FOUND', 'VERSION_CONFLICT', 'INTERNAL_ERROR')
  @Post('extractions/:id/reject')
  reject(@Param('id') id: string, @Body() body: unknown, @Req() req: Req_) {
    const b = parse(z.object({ ...withVersion, reason: z.string().trim().min(3) }).strict(), body);
    return this.approval.reject(idParam(id), b.version, req.user.sub, b.reason);
  }
}
