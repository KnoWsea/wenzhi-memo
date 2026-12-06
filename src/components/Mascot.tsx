import React from 'react';

export type MascotMood = 'happy' | 'study' | 'celebrate' | 'oops' | 'update' | 'audio';

interface MascotProps {
  mood?: MascotMood;
  size?: number;
  /** 紧凑单宠模式（如答题反馈条），仅展示搞搞或九月单只 */
  solo?: boolean;
  className?: string;
}

/**
 * 原创专属双宠吉祥物「搞搞 & 九月」
 * - 搞搞：长耳毛小绿背心雪纳瑞（温柔陪学 / 举爪欢呼）
 * - 九月：大爷坐姿臭脸银虎斑美短（戴耳机磨耳 / 严格督学 / 傲娇点赞）
 */
export const Mascot: React.FC<MascotProps> = ({
  mood = 'happy',
  size = 72,
  solo = false,
  className = '',
}) => {
  let src = './pets/study-duo.webp';
  let alt = '搞搞和九月陪你背诵';
  let isDuo = true;

  if (mood === 'oops') {
    src = './pets/study-jiuyue.webp';
    alt = '九月大爷督学中';
    isDuo = false;
  } else if (mood === 'audio') {
    src = './pets/study-jiuyue.webp';
    alt = '九月戴耳机陪你磨耳朵';
    isDuo = false;
  } else if (mood === 'celebrate') {
    if (solo) {
      src = './pets/celebrate-gaogao.webp';
      alt = '搞搞举爪欢呼';
      isDuo = false;
    } else {
      src = './pets/celebrate-duo.webp';
      alt = '搞搞欢呼与九月傲娇点赞';
      isDuo = true;
    }
  } else if (mood === 'update') {
    src = './pets/celebrate-duo.webp';
    alt = '搞搞和九月来报喜啦';
    isDuo = true;
  } else if (solo) {
    src = './pets/study-gaogao.webp';
    alt = '搞搞戴眼镜陪学中';
    isDuo = false;
  } else {
    src = './pets/study-duo.webp';
    alt = '搞搞和九月陪你背诵';
    isDuo = true;
  }

  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      style={isDuo ? { height: size, width: 'auto' } : { width: size, height: size }}
      className={`select-none object-contain drop-shadow-[0_3px_6px_rgba(67,50,38,0.12)] ${className}`}
    />
  );
};
