import type { PetConfig } from '../config';
import { contextLabels } from '../ui/chat/context';
import { Row, Section, Slider, Toggle } from './controls';
import { MemoryPanel } from './MemoryPanel';
import type { AppSettings } from './types';
export function ConversationSettings({
  tab,
  draft,
  setField,
  packConfig,
}: {
  tab: string;
  draft: AppSettings;
  setField: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  packConfig: PetConfig | null;
}) {
  return (
    <>
      {tab === 'chat' && (
        <div className="flex max-w-[620px] flex-col gap-4">
          <Section title="发送给模型的内容" note="工具也受分类开关限制。聊天栏可临时仅发本条。">
            {(Object.keys(contextLabels) as (keyof typeof contextLabels)[]).map((key) => (
              <Toggle
                key={key}
                checked={draft.chat[key]}
                onChange={(value) => setField('chat', { ...draft.chat, [key]: value })}
                label={contextLabels[key]}
              />
            ))}
          </Section>
          <Section title="记录与用量">
            <Toggle
              checked={draft.chat.showUsage}
              onChange={(value) => setField('chat', { ...draft.chat, showUsage: value })}
              label="显示 token 用量"
              desc="服务端有 usage 就显示真实值，没有则用字数估算并标注。"
            />
            <Toggle
              checked={draft.chat.historyImages}
              onChange={(value) => setField('chat', { ...draft.chat, historyImages: value })}
              label="后续轮次带上历史图片"
              desc="只带最近几轮的图片；需要模型支持视觉。"
            />
            <Row label="最多历史图片">
              <Slider
                value={draft.chat.maxHistoryImages}
                min={0}
                max={8}
                step={1}
                suffix=" 张"
                onChange={(value) => setField('chat', { ...draft.chat, maxHistoryImages: value })}
              />
            </Row>
          </Section>
          <Section title="表情包与工具">
            <Toggle
              checked={draft.chat.memes}
              onChange={(value) => setField('chat', { ...draft.chat, memes: value })}
              label="允许 AI 发表情包"
              desc="模型可以在回复末尾用 [图:名称] 选一张内置表情。"
            />
            <Toggle
              checked={draft.chat.tools}
              onChange={(value) => setField('chat', { ...draft.chat, tools: value })}
              label="允许工具调用"
              desc="时间、天气、系统资源、待办等本地只读/受控工具；模型不支持时自动退回提示词模式。"
            />
          </Section>
          <Section title="AI 碎碎念">
            <Toggle
              checked={draft.chat.aiMutter}
              onChange={(value) => setField('chat', { ...draft.chat, aiMutter: value })}
              label="用 AI 生成碎碎念"
              desc="空闲时偶尔让模型说一句；会消耗 token，失败自动用配置台词。"
            />
            <Row label="AI 概率">
              <Slider
                value={draft.chat.aiMutterChance}
                min={0}
                max={100}
                step={5}
                suffix="%"
                onChange={(value) => setField('chat', { ...draft.chat, aiMutterChance: value })}
              />
            </Row>
          </Section>
        </div>
      )}

      {tab === 'behavior' && (
        <div className="flex max-w-[620px] flex-col gap-4">
          <Section title="人设" note="留空跟随宠物包的人设。">
            <textarea
              className="cute-input min-h-[130px] resize-y"
              value={draft.behavior.persona}
              placeholder={packConfig?.ai.persona ?? '你是 Deskling……'}
              onChange={(event) =>
                setField('behavior', { ...draft.behavior, persona: event.target.value })
              }
            />
          </Section>
          <Section title="碎碎念">
            <Toggle
              checked={draft.behavior.mutterEnabled}
              onChange={(value) =>
                setField('behavior', { ...draft.behavior, mutterEnabled: value })
              }
              label="自动碎碎念"
              desc="空闲且没有打开面板时触发。"
            />
            <Row label="间隔下限">
              <Slider
                value={draft.behavior.mutterMinSeconds}
                min={10}
                max={1200}
                step={10}
                suffix="s"
                onChange={(value) =>
                  setField('behavior', { ...draft.behavior, mutterMinSeconds: value })
                }
              />
            </Row>
            <Row label="间隔上限">
              <Slider
                value={draft.behavior.mutterMaxSeconds}
                min={10}
                max={3600}
                step={10}
                suffix="s"
                onChange={(value) =>
                  setField('behavior', { ...draft.behavior, mutterMaxSeconds: value })
                }
              />
            </Row>
          </Section>
          <Section title="提示与音效">
            <Toggle
              checked={draft.behavior.clickSound}
              onChange={(value) => setField('behavior', { ...draft.behavior, clickSound: value })}
              label="点击音效"
              desc="点击宠物时播一声很短的“啵”。"
            />
            <Toggle
              checked={draft.behavior.notifications}
              onChange={(value) =>
                setField('behavior', { ...draft.behavior, notifications: value })
              }
              label="系统通知"
              desc="窗口失焦时，聊天完成和待办提醒走系统通知。"
            />
          </Section>
          <Section title="记忆">
            <Row label="对话记忆轮数">
              <Slider
                value={draft.behavior.memoryRounds}
                min={0}
                max={50}
                step={1}
                suffix=" 轮"
                onChange={(value) =>
                  setField('behavior', { ...draft.behavior, memoryRounds: value })
                }
              />
            </Row>
            <Toggle
              checked={draft.behavior.longTermMemory}
              onChange={(value) =>
                setField('behavior', { ...draft.behavior, longTermMemory: value })
              }
              label="长期记忆"
              desc="确认保存后才会写入，关闭后不再向对话提供记忆。"
            />
            <MemoryPanel />
          </Section>
          <Section
            title="手机传感器"
            note="只在支持 DeviceOrientation / DeviceMotion 的浏览器里生效；桌面 Tauri 上不会触发。iOS 首次使用需要点一下宠物授权。"
          >
            <Toggle
              checked={draft.behavior.sensors.tiltGravity}
              onChange={(value) =>
                setField('behavior', {
                  ...draft.behavior,
                  sensors: { ...draft.behavior.sensors, tiltGravity: value },
                })
              }
              label="倾斜控制重力"
              desc="手机倾斜方向代替固定向下的重力；宠物飞行时生效。"
            />
            <Toggle
              checked={draft.behavior.sensors.shakeThrow}
              onChange={(value) =>
                setField('behavior', {
                  ...draft.behavior,
                  sensors: { ...draft.behavior.sensors, shakeThrow: value },
                })
              }
              label="摇一摇抛出"
              desc="摇动设备时沿加速度方向把宠物甩出去。"
            />
            <Toggle
              checked={draft.behavior.sensors.haptics}
              onChange={(value) =>
                setField('behavior', {
                  ...draft.behavior,
                  sensors: { ...draft.behavior.sensors, haptics: value },
                })
              }
              label="落地/碰撞振动"
              desc="支持的设备上，落地和宠物互撞时振动一下。"
            />
          </Section>
        </div>
      )}
    </>
  );
}
