import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import { LANG } from './L';
import arTranslation from './locales/ar/translation.json';
import arCommandPalette from './locales/ar/command-palette.json';
import enTranslation from './locales/en/translation.json';
import enCommandPalette from './locales/en/command-palette.json';

i18n
  .use(initReactI18next)
  .init({
    resources: {
      ar: { translation: { ...arTranslation, commandPalette: arCommandPalette } },
      en: { translation: { ...enTranslation, commandPalette: enCommandPalette } },
    },
    lng: LANG,
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
  });

export default i18n;
