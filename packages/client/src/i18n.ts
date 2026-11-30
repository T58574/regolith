import en from "../../../data/locales/en.json";
import ru from "../../../data/locales/ru.json";

export type LocaleCode = "en" | "ru";

const DICTS: Record<LocaleCode, Record<string, string>> = {
  en,
  ru,
};

export function translate(locale: LocaleCode, key: string): string {
  return DICTS[locale][key] ?? DICTS.en[key] ?? key;
}
