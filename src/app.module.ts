import { DynamicModule, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, Reflector } from '@nestjs/core';
import { RuleEngine } from './core/rules/engine';
import { defaultRegistry } from './core/rules/registry';
import { ErrorFilter } from './http/error.filter';
import { createGeminiClient } from './infra/ai/factory';
import { GeminiClient } from './infra/ai/gemini-client';
import { CircuitBreaker } from './infra/ai/resilience';
import { AppConfig } from './infra/config/config';
import { createPrisma, PrismaClient } from './infra/prisma/prisma.service';
import { AuditController, AuthController, ExtractionController, HealthController } from './modules/api/controllers';
import { DecisionService } from './modules/api/decision.service';
import { QueryService } from './modules/api/query.service';
import { AuthGuard, AuthService } from './modules/auth/auth';
import { ApprovalService } from './modules/extraction/approval.service';
import { ExtractionService } from './modules/extraction/extraction.service';
import { IngestionService } from './modules/ingestion/ingestion.service';

/** Closes the connection pool when the app shuts down (Prisma's client has no Nest lifecycle hook of its own). */
@Injectable()
class PrismaShutdown implements OnModuleDestroy {
  constructor(private readonly prisma: PrismaClient) {}
  async onModuleDestroy(): Promise<void> { await this.prisma.$disconnect(); }
}

/** Wiring in one place: config in, services out. `overrides` lets tests inject a scripted AI client or a clock. */
@Module({})
export class AppModule {
  static register(config: AppConfig, overrides: { gemini?: GeminiClient; nowSeconds?: () => number } = {}): DynamicModule {
    const engine = new RuleEngine(defaultRegistry());
    return {
      module: AppModule,
      controllers: [HealthController, AuthController, AuditController, ExtractionController],
      providers: [
        { provide: PrismaClient, useFactory: () => createPrisma(config.DATABASE_URL) },
        { provide: PrismaShutdown, inject: [PrismaClient], useFactory: (p: PrismaClient) => new PrismaShutdown(p) },
        { provide: AuthService, inject: [PrismaClient], useFactory: (p: PrismaClient) => new AuthService(p, config.JWT_SECRET, overrides.nowSeconds) },
        { provide: IngestionService, inject: [PrismaClient], useFactory: (p: PrismaClient) => new IngestionService(p, engine, config.AUDIT_TODAY) },
        { provide: QueryService, inject: [PrismaClient], useFactory: (p: PrismaClient) => new QueryService(p, engine, config.AUDIT_TODAY) },
        { provide: DecisionService, inject: [PrismaClient], useFactory: (p: PrismaClient) => new DecisionService(p) },
        {
          provide: ExtractionService, inject: [PrismaClient],
          useFactory: (p: PrismaClient) =>
            new ExtractionService(
              p, overrides.gemini ?? createGeminiClient(config),
              new CircuitBreaker({ failureThreshold: config.AI_BREAKER_FAILURE_THRESHOLD, cooldownMs: config.AI_BREAKER_COOLDOWN_MS }),
              { maxAttempts: config.AI_RETRY_MAX_ATTEMPTS, baseDelayMs: config.AI_RETRY_BASE_DELAY_MS, maxDelayMs: config.AI_RETRY_BASE_DELAY_MS * 8 },
              { inputPerMillion: config.AI_PRICE_INPUT_PER_M_USD, outputPerMillion: config.AI_PRICE_OUTPUT_PER_M_USD },
              { maxTokensPerRun: config.AI_MAX_TOKENS_PER_RUN, maxCostUsdPerRun: config.AI_MAX_COST_USD_PER_RUN, maxOutputTokens: config.AI_MAX_OUTPUT_TOKENS },
            ),
        },
        { provide: ApprovalService, inject: [PrismaClient, IngestionService], useFactory: (p: PrismaClient, i: IngestionService) => new ApprovalService(p, i) },
        { provide: APP_GUARD, inject: [Reflector, AuthService], useFactory: (r: Reflector, a: AuthService) => new AuthGuard(r, a) },
        { provide: APP_FILTER, useClass: ErrorFilter },
      ],
    };
  }
}
