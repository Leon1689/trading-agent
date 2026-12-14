import type { Translate } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
/** Only known local voice errors are translated; transcripts and unknown source errors stay raw. */
const localErrors = [
  '无法加入草稿。',
  '无法启动朗读。',
  '未取得麦克风或语音服务许可。请使用键盘，或自行在浏览器设置中检查权限。',
  '浏览器拒绝使用语音服务。',
  '没有可用的麦克风。',
  '未识别到语音，请重新开始或使用键盘。',
  '语音服务连接失败；浏览器识别可能需要网络。',
  '当前语音服务不支持所选语言。',
  '语音服务未能停止；本次录音已取消。',
  '请选择支持的识别语言。',
  '语音结果无效。',
  '语音结果无效或超过20000字符，请分段录入。',
  '语音识别未完成，请检查浏览器能力后重试。',
  '已达到60秒录入上限；请核对已识别文字。',
  '无法启动语音识别，请检查浏览器支持和权限。',
  '请先核对识别文字。',
  '合并后超过20000字符，请先缩短草稿。',
  '浏览器已有朗读任务，请先停止后重试。',
  '朗读文字为空或超过20000字符，请分段处理。',
] as const satisfies readonly MessageKey[];
export function voiceErrorCopy(message: string, t: Translate): string {
  const key = localErrors.find((value) => value === message);
  return key === undefined ? message : t(key);
}
