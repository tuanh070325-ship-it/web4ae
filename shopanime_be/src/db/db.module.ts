import { Global, Module } from '@nestjs/common';
import { AdminGuard, AuthGuard, OptionalAuthGuard } from './auth.guard.js';
import { DbService } from './db.service.js';

@Global()
@Module({
  providers: [DbService, AuthGuard, AdminGuard, OptionalAuthGuard],
  exports: [DbService, AuthGuard, AdminGuard, OptionalAuthGuard],
})
export class DbModule {}
