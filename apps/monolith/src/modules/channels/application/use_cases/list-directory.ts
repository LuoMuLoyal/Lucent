import { Injectable } from '@nestjs/common';

import {
  OFFICIAL_CHANNEL_DIRECTORY,
  type ChannelDirectoryEntry,
} from '../../domain/directory.js';

@Injectable()
export class ListChannelDirectory {
  execute(): { items: ChannelDirectoryEntry[] } {
    return { items: [...OFFICIAL_CHANNEL_DIRECTORY] };
  }
}
