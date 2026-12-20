import { applyDecorators, INestApplication } from '@nestjs/common';
import { ApiBearerAuth, ApiExtension, ApiExtraModels, ApiResponse, DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { DomainErrorCode } from '../common/errors';
import { ERROR_MESSAGES } from '../i18n/messages.pt-BR';
import { Roles } from '../modules/auth/auth';
import { ErrorDto } from '../modules/api/dto';

const STATUS: Record<DomainErrorCode, number> = {
  VERSION_CONFLICT: 409, EXTRACTION_NOT_FOUND: 404, EXCEPTION_NOT_FOUND: 404, CONTRACT_NOT_FOUND: 404, INVALID_CREDENTIALS: 401,
  FORBIDDEN_ROLE: 403, UNAUTHENTICATED: 401, INVALID_REQUEST: 422, ROUTE_NOT_FOUND: 404, INTERNAL_ERROR: 500, AI_UNAVAILABLE: 503,
};
const WHY: Partial<Record<number, string>> = {
  401: 'Token ausente, inválido ou expirado (ou credenciais erradas no login).',
  403: 'Perfil sem permissão (rota exclusiva de MANAGER).',
  404: 'Recurso não encontrado.',
  409: 'Conflito de versão: o registro mudou ou já foi decidido. Recarregue e envie a `version` atual.',
  422: 'Corpo, parâmetro ou filtro inválido; `detalhes.campos` lista cada problema.',
  500: 'Erro inesperado (detalhe só no log do servidor).',
  503: 'Serviço de IA indisponível.',
};

/** One documented error response per code, with the real pt-BR message as the example. */
export function ApiErrors(...codes: DomainErrorCode[]) {
  return applyDecorators(
    ApiExtraModels(ErrorDto),
    ...codes.map((code) =>
      ApiResponse({
        status: STATUS[code], description: `${code}. ${WHY[STATUS[code]] ?? ''}`.trim(),
        schema: { allOf: [{ $ref: '#/components/schemas/ErrorDto' }], example: { codigo: code, mensagem: ERROR_MESSAGES[code], detalhes: {} } },
      }),
    ),
  );
}

/** Secured route: Bearer token required, plus the 401 every secured route can return. */
export const Secured = () => applyDecorators(ApiBearerAuth(), ApiErrors('UNAUTHENTICATED'));

/** Secured route restricted to MANAGER: documents the role and the 403. */
export const ManagerOnly = () => applyDecorators(Roles('MANAGER'), ApiExtension('x-roles', ['MANAGER']), ApiErrors('FORBIDDEN_ROLE'));

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('contract-audit-api')
    .setVersion('1.0.0')
    .setDescription(
      [
        'Auditoria de contratos: linha do tempo consolidada, saldo, exceções por categoria e extração por IA com aprovação humana.',
        '',
        '**Como autenticar:** 1) `POST /auth/login` com `{username, password}`; 2) copie o `token` da resposta; 3) clique em **Authorize** e cole o token (ou envie `Authorization: Bearer <token>`). O token vale 8 horas.',
        '',
        'Perfis: `ANALYST` lê e decide exceções; `MANAGER` também aprova/rejeita extrações e roda ingestão e extração.',
        'Erros têm sempre a forma `{codigo, mensagem, detalhes}`: código em inglês, mensagem em pt-BR.',
      ].join('\n'),
    )
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' })
    .build();
  return SwaggerModule.createDocument(app, config);
}

export function setupDocs(app: INestApplication): void {
  SwaggerModule.setup('docs', app, () => buildOpenApi(app), { jsonDocumentUrl: 'docs/json' });
}
