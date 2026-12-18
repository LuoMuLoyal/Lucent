import { Injectable, Logger } from '@nestjs/common';
import {
  ObjectStorageRuntime,
  buildPublicUrl,
} from '../../../../common/index.js';
import { AvatarObjectStore } from '../../application/ports/avatar-objects.js';

/**
 * Resolves an avatar public URL back to its object key and deletes it when it
 * belongs to the same user's `files/{userId}/` upload namespace.
 */
@Injectable()
export class StorageAvatarObjects extends AvatarObjectStore {
  private readonly logger = new Logger(StorageAvatarObjects.name);

  constructor(private readonly runtime: ObjectStorageRuntime) {
    super();
  }

  async deleteAvatar(userId: string, avatarUrl: string): Promise<void> {
    const objectKey = this.resolveOwnedObjectKey(userId, avatarUrl);
    if (objectKey == null) return;
    try {
      await this.runtime.deleteObject(objectKey);
    } catch (error) {
      // Best-effort cleanup: the profile update already committed, and a
      // storage outage must not turn a successful save into a failure.
      this.logger.warn(
        `Failed to delete replaced avatar object "${objectKey}": ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private resolveOwnedObjectKey(
    userId: string,
    avatarUrl: string,
  ): string | null {
    const config = this.runtime.getConfig();
    const base = buildPublicUrl(config.publicBaseUrl, '');
    if (base == null) return null;
    const prefix = `${base.replace(/\/+$/, '')}/`;
    if (!avatarUrl.startsWith(prefix)) return null;
    const encodedKey = avatarUrl.slice(prefix.length);
    if (
      encodedKey.length === 0 ||
      encodedKey.includes('?') ||
      encodedKey.includes('#')
    ) {
      return null;
    }

    let objectKey: string;
    try {
      objectKey = encodedKey
        .split('/')
        .map((segment) => decodeURIComponent(segment))
        .join('/');
      // eslint-disable-next-line error-handling/no-silent-catch -- malformed percent-escape simply is not one of our owned avatar URLs
    } catch {
      return null;
    }

    const ownedPrefix = `files/${userId}/`;
    if (!objectKey.startsWith(ownedPrefix)) return null;
    const name = objectKey.slice(ownedPrefix.length);
    if (
      name.length === 0 ||
      name === '.' ||
      name === '..' ||
      name.includes('/') ||
      name.includes('\\') ||
      name.includes('\0')
    ) {
      return null;
    }
    return objectKey;
  }
}
