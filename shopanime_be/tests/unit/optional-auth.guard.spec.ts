import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { DbService } from '../../src/db/db.service.js';
import { OptionalAuthGuard } from '../../src/db/auth.guard.js';

function createContext(headers: Record<string, string>): ExecutionContext {
  const request = { headers };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as ExecutionContext;
}

describe('OptionalAuthGuard', () => {
  const guard = new OptionalAuthGuard(new DbService());

  test('allows guest requests when no authorization header is supplied', async () => {
    await expect(guard.canActivate(createContext({}))).resolves.toBe(true);
  });

  test('rejects malformed authorization headers instead of treating them as guests', async () => {
    await expect(
      guard.canActivate(createContext({ authorization: 'Basic invalid' })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
