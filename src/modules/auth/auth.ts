import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DomainError } from '../../common/errors';
import { PrismaClient } from '../../infra/prisma/prisma.service';
import { verifyPassword } from './password';
import { signToken, TokenClaims, verifyToken } from './token';

export type Role = TokenClaims['role'];
export const PUBLIC = 'isPublic';
export const ROLES = 'roles';
export const Public = () => SetMetadata(PUBLIC, true);
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export const TOKEN_TTL_SECONDS = 8 * 3600;

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaClient, private readonly secret: string, private readonly nowSeconds: () => number = () => Math.floor(Date.now() / 1000)) {}

  async login(username: string, password: string): Promise<{ token: string; role: Role; expiresInSeconds: number }> {
    const user = await this.prisma.apiUser.findUnique({ where: { username } });
    // Same work and same error whether the user exists or not: no user enumeration.
    const ok = verifyPassword(password, user?.passwordHash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    if (!user || !ok) throw new DomainError('INVALID_CREDENTIALS', 401);
    const exp = this.nowSeconds() + TOKEN_TTL_SECONDS;
    return { token: signToken({ sub: user.username, role: user.role, exp }, this.secret), role: user.role, expiresInSeconds: TOKEN_TTL_SECONDS };
  }

  verify(token: string): TokenClaims | null {
    return verifyToken(token, this.secret, this.nowSeconds());
  }
}

/** Global guard: every route needs a valid Bearer token unless marked @Public; @Roles narrows it further. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: AuthService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;
    const req = ctx.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; user?: TokenClaims }>();
    const header = req.headers.authorization ?? '';
    const claims = header.startsWith('Bearer ') ? this.auth.verify(header.slice(7)) : null;
    if (!claims) throw new DomainError('UNAUTHENTICATED', 401);
    req.user = claims;
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (roles && !roles.includes(claims.role)) throw new DomainError('FORBIDDEN_ROLE', 403, { required: roles });
    return true;
  }
}
