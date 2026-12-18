/**
 * 头像对象清理端口。
 *
 * 用户替换或移除头像后，旧头像对象不应继续留在 bucket 里。``account``
 * 应用层不直接依赖对象存储运行时，只声明「删掉这个 URL 对应的本人对象」；
 * 适配器负责从公开 URL 反解对象键并校验 `files/{userId}/` 归属。
 *
 * 清理是尽力而为：失败只记日志，不能让已经成功的资料更新回滚或返回错误。
 */
export abstract class AvatarObjectStore {
  /**
   * 删除 [avatarUrl] 指向的、属于 [userId] 的头像对象。
   *
   * 外部 OAuth 头像、非本存储 publicBaseUrl 的 URL、非本人前缀一律忽略。
   * 实现必须吞掉存储错误，保证 Promise 不会 reject。
   */
  abstract deleteAvatar(userId: string, avatarUrl: string): Promise<void>;
}
