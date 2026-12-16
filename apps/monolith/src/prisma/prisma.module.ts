import { Global, Module } from '@nestjs/common';
import { PostgresExtensionProbeService } from './postgres-extension.probe.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [PrismaService, PostgresExtensionProbeService],
  exports: [PrismaService, PostgresExtensionProbeService],
})
export class PrismaModule {}
