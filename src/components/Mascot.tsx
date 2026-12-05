import React from 'react';

export type MascotMood = 'happy' | 'study' | 'celebrate' | 'oops' | 'update';

interface MascotProps {
  mood?: MascotMood;
  size?: number;
  className?: string;
}

/**
 * 原创可爱吉祥物「文职小团子」
 * 戴着小橄榄绿徽章帽的白胖糯米团子，拒绝廉价 emoji，保持柔和治愈手账风。
 */
export const Mascot: React.FC<MascotProps> = ({ mood = 'happy', size = 72, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="文职小团子吉祥物"
    >
      {/* 底部柔光投影 */}
      <ellipse cx="60" cy="107" rx="34" ry="7" fill="#EBD7C5" opacity="0.65" />

      {/* 庆祝 / 更新 飘浮小星星 */}
      {(mood === 'celebrate' || mood === 'update') && (
        <>
          <path
            d="M17 36L19.2 41.3L24.5 43.5L19.2 45.7L17 51L14.8 45.7L9.5 43.5L14.8 41.3L17 36Z"
            fill="#F59E3F"
          />
          <path
            d="M103 28L105 32.5L109.5 34.5L105 36.5L103 41L101 36.5L96.5 34.5L101 32.5L103 28Z"
            fill="#F2667D"
          />
          <circle cx="99" cy="54" r="3" fill="#4CC38A" />
        </>
      )}

      {/* 小耳朵/糯米轮廓 */}
      <path
        d="M24 72C24 47 38 33 60 33C82 33 96 47 96 72C96 92 84 103 60 103C36 103 24 92 24 72Z"
        fill="#FFFDF9"
        stroke="#433226"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />

      {/* 可爱小手臂 */}
      <path
        d={mood === 'celebrate' ? 'M27 68C17 61 16 51 23 48' : 'M26 73C19 75 18 82 24 84'}
        stroke="#433226"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d={mood === 'celebrate' ? 'M93 68C103 61 104 51 97 48' : 'M94 73C101 75 102 82 96 84'}
        stroke="#433226"
        strokeWidth="3.5"
        strokeLinecap="round"
      />

      {/* 迷你橄榄薄荷小军帽 */}
      <path
        d="M36 39C38 24 48 18 60 18C72 18 82 24 84 39H36Z"
        fill="#6BBF9B"
        stroke="#433226"
        strokeWidth="3.3"
        strokeLinejoin="round"
      />
      {/* 帽檐 */}
      <path
        d="M31 39C44 35 76 35 89 39C89 43 76 45 60 45C44 45 31 43 31 39Z"
        fill="#4E9E7C"
        stroke="#433226"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      {/* 帽徽小金星 */}
      <path
        d="M60 22.5L61.8 26.6L66.3 27L62.9 29.9L63.9 34.3L60 32L56.1 34.3L57.1 29.9L53.7 27L58.2 26.6L60 22.5Z"
        fill="#FFD166"
        stroke="#433226"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* 腮红 */}
      <ellipse cx="38" cy="74" rx="7" ry="4.5" fill="#FFB3C0" opacity="0.8" />
      <ellipse cx="82" cy="74" rx="7" ry="4.5" fill="#FFB3C0" opacity="0.8" />

      {/* 表情：眼睛 */}
      {mood === 'celebrate' ? (
        <>
          <path d="M41 66C43 61 48 61 50 66" stroke="#433226" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M70 66C72 61 77 61 79 66" stroke="#433226" strokeWidth="3.2" strokeLinecap="round" />
        </>
      ) : mood === 'oops' ? (
        <>
          <path d="M42 62L49 68M49 62L42 68" stroke="#433226" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M71 62L78 68M78 62L71 68" stroke="#433226" strokeWidth="2.8" strokeLinecap="round" />
          {/* 可爱小汗滴 */}
          <path
            d="M89 51C89 51 94 57 94 60C94 62.5 91.8 64.5 89 64.5C86.2 64.5 84 62.5 84 60C84 57 89 51 89 51Z"
            fill="#88C5FF"
            stroke="#433226"
            strokeWidth="2"
          />
        </>
      ) : (
        <>
          <circle cx="46" cy="65" r="4.2" fill="#433226" />
          <circle cx="44.6" cy="63.5" r="1.4" fill="#FFFFFF" />
          <circle cx="74" cy="65" r="4.2" fill="#433226" />
          <circle cx="72.6" cy="63.5" r="1.4" fill="#FFFFFF" />
        </>
      )}

      {/* 学习模式小圆眼镜 */}
      {mood === 'study' && (
        <>
          <circle cx="46" cy="65" r="9" stroke="#F59E3F" strokeWidth="2.6" />
          <circle cx="74" cy="65" r="9" stroke="#F59E3F" strokeWidth="2.6" />
          <line x1="55" y1="65" x2="65" y2="65" stroke="#F59E3F" strokeWidth="2.6" />
        </>
      )}

      {/* 表情：嘴巴 */}
      {mood === 'oops' ? (
        <path d="M55 77C57 74 63 74 65 77" stroke="#433226" strokeWidth="3" strokeLinecap="round" />
      ) : mood === 'celebrate' || mood === 'update' ? (
        <path
          d="M53 74C54 81 66 81 67 74Z"
          fill="#F2667D"
          stroke="#433226"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M54 74C56.5 78.5 63.5 78.5 66 74"
          stroke="#433226"
          strokeWidth="3"
          strokeLinecap="round"
        />
      )}

      {/* 更新提示迷你小铃铛徽章 */}
      {mood === 'update' && (
        <g transform="translate(82, 74)">
          <circle cx="14" cy="14" r="13" fill="#FFF0F3" stroke="#F2667D" strokeWidth="2.5" />
          <path
            d="M14 7V15M14 15L10.5 11.5M14 15L17.5 11.5M9.5 19.5H18.5"
            stroke="#F2667D"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}
    </svg>
  );
};
