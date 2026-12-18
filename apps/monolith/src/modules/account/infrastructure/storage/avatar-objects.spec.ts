import { Test } from '@nestjs/testing';
import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type {
  ObjectStorageConfig,
  ObjectStorageRuntime,
} from '../../../../common/index.js';
import { ObjectStorageRuntime as ObjectStorageToken } from '../../../../common/index.js';
import { StorageAvatarObjects } from './avatar-objects.js';

describe('StorageAvatarObjects', () => {
  let runtime: DeepMocked<ObjectStorageRuntime>;
  let store: StorageAvatarObjects;

  const config: ObjectStorageConfig = {
    provider: 'local',
    bucket: 'local',
    region: 'local',
    publicBaseUrl: 'https://cdn.example.com/',
    uploadExpiresSeconds: 600,
    maxUploadBytes: 1024,
    downloadExpiresSeconds: 600,
  };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        StorageAvatarObjects,
        {
          provide: ObjectStorageToken,
          useValue: {
            getConfig: vi.fn().mockReturnValue(config),
            deleteObject: vi.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile();
    store = module.get(StorageAvatarObjects);
    runtime = module.get(ObjectStorageToken);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deletes an owned avatar resolved from its public URL', async () => {
    await store.deleteAvatar(
      'user-1',
      'https://cdn.example.com/files/user-1/avatar-a.jpg',
    );

    expect(runtime.deleteObject).toHaveBeenCalledWith(
      'files/user-1/avatar-a.jpg',
    );
  });

  it('ignores another user object and external OAuth avatars', async () => {
    await store.deleteAvatar(
      'user-1',
      'https://cdn.example.com/files/user-2/avatar-a.jpg',
    );
    await store.deleteAvatar('user-1', 'https://wx.qlogo.cn/mmopen/avatar.jpg');

    expect(runtime.deleteObject).not.toHaveBeenCalled();
  });

  it('rejects traversal, query and foreign prefixes', async () => {
    await store.deleteAvatar(
      'user-1',
      'https://cdn.example.com/files/user-1/../user-2/a.jpg',
    );
    await store.deleteAvatar(
      'user-1',
      'https://cdn.example.com/files/user-1/a.jpg?x=1',
    );
    await store.deleteAvatar(
      'user-1',
      'https://cdn.example.com/attachments/user-1/a.jpg',
    );

    expect(runtime.deleteObject).not.toHaveBeenCalled();
  });

  it('logs and swallows storage failures', async () => {
    runtime.deleteObject.mockRejectedValue(new Error('storage down'));

    await expect(
      store.deleteAvatar(
        'user-1',
        'https://cdn.example.com/files/user-1/avatar-a.jpg',
      ),
    ).resolves.toBeUndefined();
  });
});
