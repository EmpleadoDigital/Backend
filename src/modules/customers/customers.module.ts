import { Module } from '@nestjs/common';
import { CustomersController } from './controllers/customers.controller.js';
import { CustomersRepository } from './repositories/customers.repository.js';
import { CustomersService } from './services/customers.service.js';

@Module({
  controllers: [CustomersController],
  providers: [CustomersService, CustomersRepository],
  exports: [CustomersService, CustomersRepository],
})
export class CustomersModule {}
