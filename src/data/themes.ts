import type { ThemeId } from '../types';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  swatch: string;
  bgCream: string;
  primary: string;
  primaryDark: string;
  primarySoft: string;
  borderSoft: string;
  btnSoftShadow: string;
  dotColor: string;
}

export const THEMES: ThemeOption[] = [
  {
    id: 'strawberry',
    name: '草莓',
    swatch: '#F2667D',
    bgCream: '#FFF9F2',
    primary: '#F2667D',
    primaryDark: '#D94B63',
    primarySoft: '#FFF0F3',
    borderSoft: '#F1E3D5',
    btnSoftShadow: '#EAD9C8',
    dotColor: 'rgba(242, 102, 125, 0.11)',
  },
  {
    id: 'matcha',
    name: '抹茶',
    swatch: '#34B37E',
    bgCream: '#F4FBF6',
    primary: '#34B37E',
    primaryDark: '#238F62',
    primarySoft: '#E6F9F0',
    borderSoft: '#D5EBDD',
    btnSoftShadow: '#C3E1CE',
    dotColor: 'rgba(52, 179, 126, 0.13)',
  },
  {
    id: 'seasalt',
    name: '海盐',
    swatch: '#4F92F5',
    bgCream: '#F3F9FF',
    primary: '#4F92F5',
    primaryDark: '#3272D4',
    primarySoft: '#E9F3FF',
    borderSoft: '#D5E5FA',
    btnSoftShadow: '#C2D9F6',
    dotColor: 'rgba(79, 146, 245, 0.13)',
  },
  {
    id: 'taro',
    name: '芋泥',
    swatch: '#8E6CEF',
    bgCream: '#FAF6FF',
    primary: '#8E6CEF',
    primaryDark: '#6E4BD1',
    primarySoft: '#F2ECFF',
    borderSoft: '#E4D8F8',
    btnSoftShadow: '#D4C3F1',
    dotColor: 'rgba(142, 108, 239, 0.13)',
  },
];

export function getThemeOption(id: ThemeId | undefined): ThemeOption {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
