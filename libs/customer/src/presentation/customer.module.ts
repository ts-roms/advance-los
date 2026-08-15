import { Module } from '@nestjs/common';
import { PrismaCustomerRepository } from '../infrastructure/prisma-customer.repository';
import { CustomersController } from './customers.controller';

@Module({
  controllers: [CustomersController],
  providers: [PrismaCustomerRepository],
  exports: [PrismaCustomerRepository],
})
export class CustomerModule {}
