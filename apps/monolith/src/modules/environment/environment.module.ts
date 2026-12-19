import { Module } from '@nestjs/common';
import { EnvironmentController } from './environment.controller.js';
import { AmapWeatherService } from './services/amap-weather.service.js';
import { EnvironmentService } from './services/snapshot.service.js';

@Module({
  controllers: [EnvironmentController],
  providers: [EnvironmentService, AmapWeatherService],
})
export class EnvironmentModule {}
