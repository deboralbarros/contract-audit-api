import { hashPassword, verifyPassword } from '../../src/modules/auth/password';
import { signToken, verifyToken } from '../../src/modules/auth/token';

const SECRET = 'a-long-test-secret';
const claims = { sub: 'manager', role: 'MANAGER' as const, exp: 2000 };

describe('JWT (HS256 on node:crypto)', () => {
  it('round-trips valid claims', () => expect(verifyToken(signToken(claims, SECRET), SECRET, 1000)).toEqual(claims));
  it('rejects an expired token (the boundary second is already expired)', () => {
    expect(verifyToken(signToken(claims, SECRET), SECRET, 1999)).not.toBeNull();
    expect(verifyToken(signToken(claims, SECRET), SECRET, 2000)).toBeNull();
  });
  it('rejects a wrong secret and a tampered payload', () => {
    const t = signToken(claims, SECRET);
    expect(verifyToken(t, 'another-secret!!', 1000)).toBeNull();
    const [h, , s] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ ...claims, role: 'MANAGER', sub: 'attacker' })).toString('base64url');
    expect(verifyToken(`${h}.${forged}.${s}`, SECRET, 1000)).toBeNull();
  });
  it('rejects "alg: none" and any other header', () => {
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    expect(verifyToken(`${none}.${body}.`, SECRET, 1000)).toBeNull();
  });
  it('rejects malformed input and unknown roles', () => {
    for (const t of ['', 'abc', 'a.b', 'a.b.c.d']) expect(verifyToken(t, SECRET, 1000)).toBeNull();
    expect(verifyToken(signToken({ ...claims, role: 'ROOT' as never }, SECRET), SECRET, 1000)).toBeNull();
  });
});

describe('password hashing (scrypt)', () => {
  it('verifies the right password and rejects others', () => {
    const h = hashPassword('correct horse');
    expect(verifyPassword('correct horse', h)).toBe(true);
    expect(verifyPassword('correct horsE', h)).toBe(false);
  });
  it('uses a fresh salt each time and never stores the password', () => {
    expect(hashPassword('x1234567')).not.toBe(hashPassword('x1234567'));
    expect(hashPassword('hunter2hunter2')).not.toContain('hunter2');
  });
  it('rejects a malformed stored value', () => {
    expect(verifyPassword('x', 'plain')).toBe(false);
    expect(verifyPassword('x', 'bcrypt$a$b')).toBe(false);
  });
});
