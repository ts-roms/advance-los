import { Module } from '@nestjs/common';
import { ProductCatalogueService } from '../application/product-catalogue.service';
import { PRODUCT_REPOSITORY } from '../domain/ports';
import { PrismaProductRepository } from '../infrastructure/prisma-product.repository';
import { ProductsController } from './products.controller';

/**
 * Composition root for the product catalogue context.
 *
 * The port is bound to its Prisma implementation here — the one place that
 * knows both. `ProductCatalogueService` receives the interface and could be
 * given an in-memory repository in a test without changing a line of it.
 */
@Module({
  controllers: [ProductsController],
  providers: [
    ProductCatalogueService,
    { provide: PRODUCT_REPOSITORY, useClass: PrismaProductRepository },
  ],
  exports: [ProductCatalogueService],
})
export class LoanProductsModule {}
