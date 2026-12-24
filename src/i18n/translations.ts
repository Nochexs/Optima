import type { LanguageCode } from '../types';
import { en } from './en';
import { tr } from './tr';

/** Tüm arayüz metinleri için tip güvenli TR / EN sözlük */
export const translations = {
  tr,
  en,
} as const;

export type AppTranslations = (typeof translations)[LanguageCode];

/** Aktif dil koduna göre çeviri sözlüğünü döndürür */
export function getTranslations(lang: LanguageCode): AppTranslations {
  return translations[lang] ?? translations.tr;
}
