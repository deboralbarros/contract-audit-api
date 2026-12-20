import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { z, ZodTypeAny } from 'zod';
import { invalid } from '../../common/errors';
import { isValidIsoDate } from '../../core/dates/br-date';
import { PrismaClient } from '../../infra/prisma/prisma.service';
import { AuthService, Public, Roles } from '../auth/auth';
import { TokenClaims } from '../auth/token';
import { ApprovalService } from '../extraction/approval.service';
import { ExtractionService } from '../extraction/extraction.service';
import { IngestionService } from '../ingestion/ingestion.service';
import { DecisionService } from './decision.service';
import { QueryService } from './query.service';

type Req_ = { user: TokenClaims };

function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw invalid({ campos: r.error.issues.map((i) => ({ campo: i.path.join('.'), problema: i.message })) });
  return r.data;
}
const idParam = (raw: string): bigint => {
  if (!/^\d{1,18}$/.test(raw)) throw invalid({ campos: [{ campo: 'id', problema: 'deve ser um número inteiro positivo' }] });
  return BigInt(raw);
};
const versioned = z.object({ version: z.number().int().min(0) });

@Controller()
export class HealthController {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  @Public() @Get('health')
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @Post('login')
  login(@Body() body: unknown) {
    const b = parse(z.object({ username: z.string().min(1), password: z.string().min(1) }), body);
    return this.auth.login(b.username, b.password);
  }
}

@Controller()
export class AuditController {
  constructor(
    private readonly q: QueryService,
    private readonly decisions: DecisionService,
    private readonly ingestion: IngestionService,
  ) {}

  @Roles('MANAGER') @Post('ingestion/run')
  runIngestion(@Req() req: Req_) {
    return this.ingestion.runAll(`api:${req.user.sub}`);
  }

  @Get('contracts') contracts(@Query('category') category?: string) { return this.q.listContracts(category); }
  @Get('contracts/:code') contract(@Param('code') code: string) { return this.q.getContract(code); }
  @Get('contracts/:code/timeline') timeline(@Param('code') code: string) { return this.q.timeline(code); }
  @Get('contracts/:code/balance') balance(@Param('code') code: string) { return this.q.balance(code); }

  @Get('contracts/:code/state')
  state(@Param('code') code: string, @Query('executionDate') executionDate?: string) {
    if (!executionDate || !/^\d{4}-\d{2}-\d{2}$/.test(executionDate) || !isValidIsoDate(executionDate)) {
      throw invalid({ campos: [{ campo: 'executionDate', problema: 'use uma data válida no formato AAAA-MM-DD' }] });
    }
    return this.q.state(code, executionDate);
  }

  @Get('exceptions')
  exceptions(@Query('contract') contract?: string, @Query('status') status?: string, @Query('code') code?: string) {
    if (status && !['PENDING', 'CONFIRMED', 'DISMISSED'].includes(status)) throw invalid({ campos: [{ campo: 'status', problema: 'PENDING, CONFIRMED ou DISMISSED' }] });
    return this.q.exceptions({ contract, status, code });
  }

  @Post('exceptions/:id/decision')
  decide(@Param('id') id: string, @Body() body: unknown, @Req() req: Req_) {
    const b = parse(versioned.extend({ decision: z.enum(['CONFIRM', 'DISMISS']), reason: z.string().trim().min(3) }), body);
    return this.decisions.decide(idParam(id), b.version, b.decision, b.reason, req.user.sub);
  }

  @Get('manual-review') manual(@Query('contract') contract?: string) { return this.q.manualReview(contract); }
}

@Controller()
export class ExtractionController {
  constructor(private readonly q: QueryService, private readonly extraction: ExtractionService, private readonly approval: ApprovalService) {}

  @Roles('MANAGER') @Post('extractions/run')
  run(@Body() body: unknown, @Req() req: Req_) {
    const b = parse(z.object({ contract: z.string().min(1).optional() }), body ?? {});
    return this.extraction.run({ contractCode: b.contract, actor: req.user.sub });
  }

  @Get('extractions')
  list(@Query('contract') contract?: string, @Query('status') status?: string) {
    if (status && !['EXTRACTION_PENDING', 'PENDING_REVIEW', 'APPROVED', 'REJECTED'].includes(status)) throw invalid({ campos: [{ campo: 'status', problema: 'valor inválido' }] });
    return this.q.extractions({ contract, status });
  }
  @Get('extractions/:id') one(@Param('id') id: string) { return this.q.extraction(idParam(id)); }

  @Roles('MANAGER') @Post('extractions/:id/approve')
  approve(@Param('id') id: string, @Body() body: unknown, @Req() req: Req_) {
    return this.approval.approve(idParam(id), parse(versioned, body).version, req.user.sub);
  }

  @Roles('MANAGER') @Post('extractions/:id/reject')
  reject(@Param('id') id: string, @Body() body: unknown, @Req() req: Req_) {
    const b = parse(versioned.extend({ reason: z.string().trim().min(3) }), body);
    return this.approval.reject(idParam(id), b.version, req.user.sub, b.reason);
  }
}
