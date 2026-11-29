import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard } from '../../core/guards/jwt-auth.guard.js';
import { AuthController } from './controllers/auth.controller.js';
import { SecurityController } from './controllers/security.controller.js';
import { TwoFactorController } from './controllers/two-factor.controller.js';
import { AuthRepository } from './repositories/auth.repository.js';
import { TwoFactorRepository } from './repositories/two-factor.repository.js';
import { AuthService } from './services/auth.service.js';
import { PasswordService } from './services/password.service.js';
import { TokenService } from './services/token.service.js';
import { TwoFactorService } from './services/two-factor.service.js';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController, TwoFactorController, SecurityController],
  providers: [
    AuthService,
    AuthRepository,
    PasswordService,
    TokenService,
    TwoFactorService,
    TwoFactorRepository,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
  exports: [
    JwtModule,
    AuthRepository,
    PasswordService,
    TokenService,
    TwoFactorService,
    TwoFactorRepository,
  ],
})
export class AuthModule {}
