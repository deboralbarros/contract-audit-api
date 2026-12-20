import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { DomainError } from '../common/errors';
import { ERROR_MESSAGES } from '../i18n/messages.pt-BR';

interface Res { status(code: number): Res; json(body: unknown): void }

/** Every error leaves the API as { codigo, mensagem, detalhes }: stable English code, pt-BR text. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Http');

  catch(err: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Res>();
    if (err instanceof DomainError) {
      res.status(err.status).json({ codigo: err.code, mensagem: ERROR_MESSAGES[err.code], detalhes: err.details });
      return;
    }
    if (err instanceof HttpException) {
      const status = err.getStatus();
      const code = status === 404 ? 'ROUTE_NOT_FOUND' : status === 401 ? 'UNAUTHENTICATED' : 'INVALID_REQUEST';
      res.status(code === 'INVALID_REQUEST' ? 422 : status).json({ codigo: code, mensagem: ERROR_MESSAGES[code], detalhes: {} });
      return;
    }
    this.log.error(err instanceof Error ? err.stack : String(err)); // never sent to the client
    res.status(500).json({ codigo: 'INTERNAL_ERROR', mensagem: ERROR_MESSAGES.INTERNAL_ERROR, detalhes: {} });
  }
}
