import React from 'react';

export type MascotMood = 'happy' | 'study' | 'celebrate' | 'oops' | 'update' | 'audio' | 'relax';

interface MascotProps {
  mood?: MascotMood;
  size?: number;
  /** 紧凑单宠模式（如答题反馈条），仅展示搞搞或九月单只 */
  solo?: boolean;
  className?: string;
}

/**
 * 原创专属双宠吉祥物「搞搞 & 九月」（V2 优化多姿版）
 * - 搞搞：长耳毛小绿背心雪纳瑞（双爪搭书陪学 / 摇尾单爪击掌欢呼）
 * - 九月：银虎斑美短（戴耳机趴卧陪听 / 揣手猫面包督学 / 端坐招财爪点赞 / 伸大懒腰歇息）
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
    src = './pets/jiuyue-loaf.webp';
    alt = '九月揣手猫面包严盯督学中';
    isDuo = false;
  } else if (mood === 'audio') {
    src = './pets/study-jiuyue.webp';
    alt = '九月戴耳机趴卧陪你磨耳朵';
    isDuo = false;
  } else if (mood === 'relax') {
    src = './pets/jiuyue-stretch.webp';
    alt = '九月伸个大懒腰';
    isDuo = false;
  } else if (mood === 'celebrate') {
    if (solo) {
      src = './pets/celebrate-gaogao.webp';
      alt = '搞搞摇尾单爪击掌欢呼';
      isDuo = false;
    } else {
      src = './pets/celebrate-duo.webp';
      alt = '搞搞欢呼与九月端坐招财爪点赞';
      isDuo = true;
    }
  } else if (mood === 'update') {
    src = './pets/celebrate-duo.webp';
    alt = '搞搞和九月来报喜啦';
    isDuo = true;
  } else if (solo) {
    src = './pets/study-gaogao.webp';
    alt = '搞搞戴眼镜捧书陪学中';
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
