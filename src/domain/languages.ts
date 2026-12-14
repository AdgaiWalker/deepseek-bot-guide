export const localeConfigs = {
  'zh-Hans': {label: '简体中文', htmlLang: 'zh-CN'},
  'zh-Hant': {label: '繁體中文'},
  en: {label: 'English'},
  ja: {label: '日本語'},
  ko: {label: '한국어'},
  es: {label: 'Español'},
  'pt-BR': {label: 'Português (Brasil)'},
};
export type Locale = keyof typeof localeConfigs;
export const languages = Object.keys(localeConfigs) as Locale[];
