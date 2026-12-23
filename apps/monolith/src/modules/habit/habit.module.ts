import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { HabitController } from './adapters/http/habit.controller.js';
import { CreateHabit } from './application/use_cases/create-habit.js';
import { DeleteHabit } from './application/use_cases/delete-habit.js';
import { GetHabit } from './application/use_cases/get-habit.js';
import { ListHabits } from './application/use_cases/list-habits.js';
import { UpdateHabit } from './application/use_cases/update-habit.js';
import {
  DeleteHabitCheckin,
  ListHabitCheckins,
  SaveHabitCheckin,
} from './application/use_cases/habit-checkins.js';
import { Habits } from './domain/habit/events.js';
import { PrismaHabits } from './infrastructure/persistence/habits.js';

@Module({
  imports: [AuthModule],
  controllers: [HabitController],
  providers: [
    PrismaHabits,
    { provide: Habits, useExisting: PrismaHabits },
    ListHabits,
    GetHabit,
    CreateHabit,
    UpdateHabit,
    DeleteHabit,
    ListHabitCheckins,
    SaveHabitCheckin,
    DeleteHabitCheckin,
  ],
})
export class HabitModule {}
