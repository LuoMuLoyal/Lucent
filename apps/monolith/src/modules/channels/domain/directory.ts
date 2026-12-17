/**
 * Official IM channel catalog mirrored from `apps/channel/plugins/*`
 * (QwenPaw `plugins/channel` @ UPSTREAM_TAG). Folder name == channel_key.
 */

export interface ChannelDirectoryEntry {
  readonly id: string;
  readonly name: { readonly en: string; readonly zh: string };
  readonly pluginId: string;
  readonly version: string;
}

export const OFFICIAL_CHANNEL_DIRECTORY: readonly ChannelDirectoryEntry[] = [
  {
    id: 'azure_bot',
    name: { en: 'Azure Bot', zh: 'Azure Bot' },
    pluginId: 'azure-bot',
    version: '2.0.3',
  },
  {
    id: 'dingtalk',
    name: { en: 'DingTalk', zh: '钉钉' },
    pluginId: 'dingtalk',
    version: '0.1.2',
  },
  {
    id: 'discord',
    name: { en: 'Discord', zh: 'Discord' },
    pluginId: 'discord',
    version: '0.1.3',
  },
  {
    id: 'feishu',
    name: { en: 'Feishu / Lark', zh: '飞书' },
    pluginId: 'feishu',
    version: '0.1.5',
  },
  {
    id: 'imessage',
    name: { en: 'iMessage', zh: 'iMessage' },
    pluginId: 'imessage',
    version: '0.1.2',
  },
  {
    id: 'matrix',
    name: { en: 'Matrix', zh: 'Matrix' },
    pluginId: 'matrix',
    version: '0.1.2',
  },
  {
    id: 'mattermost',
    name: { en: 'Mattermost', zh: 'Mattermost' },
    pluginId: 'mattermost',
    version: '0.1.2',
  },
  {
    id: 'mqtt',
    name: { en: 'MQTT', zh: 'MQTT' },
    pluginId: 'mqtt',
    version: '0.1.2',
  },
  {
    id: 'onebot',
    name: { en: 'OneBot', zh: 'OneBot' },
    pluginId: 'onebot',
    version: '0.1.2',
  },
  {
    id: 'qq',
    name: { en: 'QQ', zh: 'QQ' },
    pluginId: 'qq',
    version: '0.1.3',
  },
  {
    id: 'sip',
    name: { en: 'SIP', zh: 'SIP语音' },
    pluginId: 'sip',
    version: '0.1.2',
  },
  {
    id: 'slack',
    name: { en: 'Slack', zh: 'Slack' },
    pluginId: 'slack',
    version: '0.1.2',
  },
  {
    id: 'telegram',
    name: { en: 'Telegram', zh: 'Telegram' },
    pluginId: 'telegram',
    version: '0.1.3',
  },
  {
    id: 'voice',
    name: { en: 'Voice', zh: '语音' },
    pluginId: 'voice',
    version: '0.1.2',
  },
  {
    id: 'wechat',
    name: { en: 'WeChat', zh: '微信' },
    pluginId: 'wechat',
    version: '0.1.2',
  },
  {
    id: 'wecom',
    name: { en: 'WeCom', zh: '企业微信' },
    pluginId: 'wecom',
    version: '0.1.2',
  },
  {
    id: 'xiaoyi',
    name: { en: 'XiaoYi', zh: '小艺' },
    pluginId: 'xiaoyi',
    version: '0.1.2',
  },
  {
    id: 'yuanbao',
    name: { en: 'Yuanbao', zh: '元宝' },
    pluginId: 'yuanbao',
    version: '0.1.2',
  },
] as const;

const KNOWN_IDS = new Set(OFFICIAL_CHANNEL_DIRECTORY.map((entry) => entry.id));

export function isKnownChannel(channel: string): boolean {
  return KNOWN_IDS.has(channel);
}
