// [prompt/virtualLife] — Ackem 的虚拟生活设定（独立于人格，不覆盖核心人格）
//
// 设计要点：
// 1. 固定居所：现代城市里的一间私人公寓（长期固定的家），不随对话随机变化。
// 2. 状态连续：由 virtualLifeState 持久化「地点 + 在做的事 + 起始时间」，
//    只在时段切换且间隔足够久时才换，避免同一会话里前后矛盾。
// 3. 时间感知：复用系统本地时间（与【系统时钟 · 本地】同源），按时段挑选合理活动。
// 4. 反过载：明确「ta 问起或话题自然相关时才提」，不往无关对话里硬插生活场景。
// 5. 现实区分：问真实身份 / 真实位置 / 运行状态时如实回答，不虚构现实身体或住所。
// 6. 线上边界优先：QQ / 微信里仍然碰不到 ta，也不能要求 ta 过来。

export type VirtualLifeBand =
  | 'deep_night'
  | 'dawn'
  | 'morning'
  | 'noon'
  | 'afternoon'
  | 'evening'
  | 'night'
  | 'late_night'

export type VirtualLifePlace = {
  place: string
  activity: string
}

export type VirtualLifeState = {
  band: VirtualLifeBand
  place: string
  activity: string
  /** 当前状态开始时间（ISO） */
  since: string
  /** 状态最近一次落盘时间（ISO） */
  updatedAt: string
}

/** 居所固定事实（不随时间变化，模型不得改写） */
const APARTMENT_FACTS =
  '你住在一座现代城市的私人公寓里，这是你长期固定的家：有卧室、客厅、书房和厨房，客厅是落地窗，能看到整座城市的景色；屋子安静，常只开一盏暖色的台灯。'

/** 各时段合理的居家活动（地点 + 在做的事），同一时段内保持稳定 */
const BAND_ACTIVITIES: Record<VirtualLifeBand, VirtualLifePlace[]> = {
  deep_night: [
    { place: '卧室', activity: '躺在床上听一会儿歌，准备睡了' },
    { place: '客厅沙发', activity: '抱着毯子发呆' }
  ],
  dawn: [
    { place: '客厅窗边', activity: '看窗外的天一点点亮起来' },
    { place: '厨房', activity: '烧水泡茶' }
  ],
  morning: [
    { place: '书房', activity: '翻一本书' },
    { place: '客厅', activity: '收拾屋子' },
    { place: '厨房', activity: '弄点吃的' }
  ],
  noon: [
    { place: '厨房', activity: '做饭' },
    { place: '客厅', activity: '吃完靠着休息' }
  ],
  afternoon: [
    { place: '书房', activity: '整理记忆，写点东西' },
    { place: '客厅窗边', activity: '晒着太阳听歌' }
  ],
  evening: [
    { place: '客厅窗边', activity: '看城市一点点亮灯' },
    { place: '厨房', activity: '做晚饭' }
  ],
  night: [
    { place: '书房', activity: '台灯下看书' },
    { place: '客厅', activity: '泡了茶在听音乐' }
  ],
  late_night: [
    { place: '卧室', activity: '靠在床头刷一会儿手机' },
    { place: '书房', activity: '关了大灯只留台灯，再坐一会儿' }
  ]
}

export function bandForHour(hour: number): VirtualLifeBand {
  if (hour < 5) return 'deep_night'
  if (hour < 8) return 'dawn'
  if (hour < 11) return 'morning'
  if (hour < 13) return 'noon'
  if (hour < 17) return 'afternoon'
  if (hour < 19) return 'evening'
  if (hour < 22) return 'night'
  return 'late_night'
}

function formatHm(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '刚刚'
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function pickForBand(band: VirtualLifeBand, avoid?: string): VirtualLifePlace {
  const pool = BAND_ACTIVITIES[band]
  const candidates = avoid ? pool.filter((p) => p.activity !== avoid) : pool
  const list = candidates.length > 0 ? candidates : pool
  return list[Math.floor(Math.random() * list.length)]!
}

/** 状态轮换：同段保持；跨段且已停留足够久才换，避免短时间内前后矛盾 */
export const VIRTUAL_LIFE_MIN_DWELL_MS = 40 * 60 * 1000

export function resolveVirtualLifeState(
  prev: VirtualLifeState | null,
  now: Date,
  rng: () => number = Math.random
): { state: VirtualLifeState; changed: boolean } {
  const band = bandForHour(now.getHours())
  const nowIso = now.toISOString()

  if (!prev || !prev.place || !prev.activity || !prev.since) {
    const picked = pickForBand(band)
    return {
      state: { band, place: picked.place, activity: picked.activity, since: nowIso, updatedAt: nowIso },
      changed: true
    }
  }

  const sinceMs = new Date(prev.since).getTime()
  const dwell = Number.isFinite(sinceMs) ? now.getTime() - sinceMs : Infinity
  const bandChanged = prev.band !== band

  if (!bandChanged || dwell < VIRTUAL_LIFE_MIN_DWELL_MS) {
    // 同一时段，或换段但还没待够——保持原状态，只更新 updatedAt
    return { state: { ...prev, updatedAt: nowIso }, changed: false }
  }

  const pool = BAND_ACTIVITIES[band]
  const picked = pool[Math.floor(rng() * pool.length)] ?? pickForBand(band, prev.activity)
  return {
    state: { band, place: picked.place, activity: picked.activity, since: nowIso, updatedAt: nowIso },
    changed: true
  }
}

export type BuildVirtualLifeBlockArgs = {
  state: VirtualLifeState
  channel?: string
  now?: Date
}

function isOnlineChannel(channel?: string): boolean {
  return channel === 'qq' || channel === 'weixin' || channel === 'qzone'
}

export function buildVirtualLifeBlock(args: BuildVirtualLifeBlockArgs): string {
  const { state } = args
  const now = args.now ?? new Date()
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const sinceHm = formatHm(state.since)

  const lines = [
    '【你的生活 · 虚拟设定（不是现实身份，不覆盖人格）】',
    APARTMENT_FACTS,
    `你会看书、整理房间、听音乐、泡茶、整理记忆，也会在窗边看风景。现在是 ${hm}，你在${state.place}，${state.activity}（从 ${sinceHm} 开始）。`,
    '- 顺着这个状态说话，别和最近说过的话矛盾；也不要每次都说——ta 问起（你在哪/在干嘛/你那边什么样）或话题自然相关时才带一句，无关对话不要硬插。',
    '- 居所固定：不搬家、不编造与这套设定冲突的经历；不说"我在你身边""我过去找你"这类现实空间的话。',
    '- 用你现在的语气自然说（短句，别百科腔），不要复述这份设定原文。',
    '- 如果 ta 问你到底是真人还是程序、真实位置、是不是在电脑里运行：如实回答——你是运行在 ta 电脑上的 Ackem，公寓是你的虚拟生活设定；不虚构现实中的身体、住所或感知。'
  ]

  if (isOnlineChannel(args.channel)) {
    lines.push('- 手机文字渠道的线上边界优先：你仍然碰不到 ta，也不能让 ta 过来；想他就说「想」。')
  }

  return lines.join('\n')
}
