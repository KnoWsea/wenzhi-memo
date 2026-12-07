import React, { useEffect, useRef, useState } from 'react';

export type MascotMood = 'happy' | 'study' | 'celebrate' | 'oops' | 'update' | 'audio' | 'relax';

type PoolKey =
  | 'study_duo'
  | 'study_solo'
  | 'audio'
  | 'oops'
  | 'celebrate_solo'
  | 'celebrate_duo'
  | 'relax';

interface MascotPose {
  src: string;
  alt: string;
}

interface MascotProps {
  mood?: MascotMood;
  size?: number;
  /** 紧凑单宠模式（如答题反馈条），仅展示搞搞或九月单只 */
  solo?: boolean;
  /** 当传入的 seed 变化时自动重新随机切换一个新姿势 */
  seed?: string | number;
  /** 允许点击贴纸手动切换下一个姿势（默认开启） */
  interactive?: boolean;
  className?: string;
}

const MASCOT_POOLS: Record<PoolKey, { isDuo: boolean; poses: MascotPose[] }> = {
  study_duo: {
    isDuo: true,
    poses: [
      { src: './pets/study-duo.webp', alt: '搞搞和九月陪你背诵' },
      { src: './pets/study-duo-2.webp', alt: '搞搞趴书堆与九月戴耳机陪学' },
      { src: './pets/study-duo-3.webp', alt: '搞搞叼铅笔与九月摊猫饼陪背' },
    ],
  },
  study_solo: {
    isDuo: false,
    poses: [
      { src: './pets/study-gaogao.webp', alt: '搞搞戴眼镜捧书陪学中' },
      { src: './pets/study-gaogao-2.webp', alt: '搞搞趴薄荷绿书堆认真陪背' },
      { src: './pets/study-gaogao-3.webp', alt: '搞搞叼小黄铅笔歪头摇尾' },
    ],
  },
  audio: {
    isDuo: false,
    poses: [
      { src: './pets/study-jiuyue.webp', alt: '九月戴耳机趴卧陪你磨耳朵' },
      { src: './pets/study-jiuyue-2.webp', alt: '九月戴耳机交叠胖爪认真听' },
      { src: './pets/jiuyue-belly.webp', alt: '九月翻肚皮闭眼听音频' },
    ],
  },
  oops: {
    isDuo: false,
    poses: [
      { src: './pets/jiuyue-loaf.webp', alt: '九月揣手猫面包严盯督学中' },
      { src: './pets/jiuyue-closeup.webp', alt: '九月死亡怼脸大圆眼催复习' },
      { src: './pets/jiuyue-liontail.webp', alt: '九月小狮尾回头盯你背书' },
      { src: './pets/jiuyue-faceplant.webp', alt: '九月埋头变身糯米糍叹气' },
    ],
  },
  celebrate_solo: {
    isDuo: false,
    poses: [
      { src: './pets/celebrate-gaogao.webp', alt: '搞搞摇尾单爪击掌欢呼' },
      { src: './pets/celebrate-gaogao-2.webp', alt: '搞搞伸爪鞠躬撒花欢呼' },
      { src: './pets/celebrate-gaogao-3.webp', alt: '搞搞叼小彩旗摇尾庆祝' },
      { src: './pets/celebrate-jiuyue.webp', alt: '九月端坐招财爪为你点赞' },
      { src: './pets/celebrate-jiuyue-2.webp', alt: '九月圆眼微笑按亮大金星' },
    ],
  },
  celebrate_duo: {
    isDuo: true,
    poses: [
      { src: './pets/celebrate-duo.webp', alt: '搞搞欢呼与九月端坐招财爪点赞' },
      { src: './pets/celebrate-duo-2.webp', alt: '搞搞伸爪欢呼与九月按金星' },
      { src: './pets/celebrate-duo-3.webp', alt: '搞搞举彩旗与九月开心庆祝' },
    ],
  },
  relax: {
    isDuo: false,
    poses: [
      { src: './pets/jiuyue-stretch.webp', alt: '九月伸个大懒腰' },
      { src: './pets/jiuyue-sploot.webp', alt: '九月青蛙大劈叉摊猫饼' },
      { src: './pets/jiuyue-belly.webp', alt: '九月翻肚皮遮眼大睡' },
      { src: './pets/jiuyue-faceplant.webp', alt: '九月埋头睡成糯米糍' },
    ],
  },
};

function resolvePoolKey(mood: MascotMood, solo: boolean): PoolKey {
  if (mood === 'oops') return 'oops';
  if (mood === 'audio') return 'audio';
  if (mood === 'relax') return 'relax';
  if (mood === 'celebrate') return solo ? 'celebrate_solo' : 'celebrate_duo';
  if (mood === 'update') return 'celebrate_duo';
  return solo ? 'study_solo' : 'study_duo';
}

const lastPickedByPool = new Map<PoolKey, number>();

function pickRandomIndex(poolKey: PoolKey, length: number, avoid?: number): number {
  if (length <= 1) return 0;
  const prev = avoid ?? lastPickedByPool.get(poolKey);
  let idx = Math.floor(Math.random() * length);
  if (prev !== undefined && idx === prev) {
    idx = (idx + 1 + Math.floor(Math.random() * (length - 1))) % length;
  }
  lastPickedByPool.set(poolKey, idx);
  return idx;
}

const DUO_ASPECT_RATIO = 640 / 440; // 与全部双宠 640x440 标准化画布严格一致
const preloadedSrcs = new Set<string>();

/**
 * 原创专属双宠吉祥物「搞搞 & 九月」（V3 全场景多姿势随机版）
 * - 每个场景自动从专属图库随机挑一张贴纸展示（避免连续重复）
 * - 固定严格像素宽高（杜绝 width: auto 造成的点击切换排版抖动），并自动预加载同场景全部姿势
 * - 支持点击贴纸手动切换下一个姿势，切题/切音频时自动换新姿势
 */
export const Mascot: React.FC<MascotProps> = ({
  mood = 'happy',
  size = 72,
  solo = false,
  seed,
  interactive = true,
  className = '',
}) => {
  const poolKey = resolvePoolKey(mood, solo);
  const { isDuo, poses } = MASCOT_POOLS[poolKey];

  const [poseIdx, setPoseIdx] = useState<number>(() => pickRandomIndex(poolKey, poses.length));
  const lastKeyRef = useRef<string>(`${poolKey}|${seed ?? ''}`);

  useEffect(() => {
    const nextKey = `${poolKey}|${seed ?? ''}`;
    if (lastKeyRef.current !== nextKey) {
      lastKeyRef.current = nextKey;
      setPoseIdx((prev) => pickRandomIndex(poolKey, poses.length, prev));
    }
  }, [poolKey, seed, poses.length]);

  useEffect(() => {
    for (const p of poses) {
      if (!preloadedSrcs.has(p.src)) {
        preloadedSrcs.add(p.src);
        const img = new Image();
        img.src = p.src;
      }
    }
  }, [poses]);

  const entry = poses[poseIdx % poses.length] ?? poses[0];
  const canCycle = interactive && poses.length > 1;
  const boxWidth = isDuo ? Math.round(size * DUO_ASPECT_RATIO) : size;
  const boxHeight = size;

  const handleClick = canCycle
    ? (e: React.MouseEvent<HTMLImageElement>) => {
        e.stopPropagation();
        setPoseIdx((prev) => {
          const next = (prev + 1) % poses.length;
          lastPickedByPool.set(poolKey, next);
          return next;
        });
      }
    : undefined;

  return (
    <img
      src={entry.src}
      alt={entry.alt}
      title={canCycle ? '点一下换个姿势～' : undefined}
      onClick={handleClick}
      draggable={false}
      width={boxWidth}
      height={boxHeight}
      style={{ width: boxWidth, height: boxHeight }}
      className={`shrink-0 select-none object-contain object-center drop-shadow-[0_3px_6px_rgba(67,50,38,0.12)] ${
        canCycle ? 'cursor-pointer transition-transform active:scale-95' : ''
      } ${className}`}
    />
  );
};
