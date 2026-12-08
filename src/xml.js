import { DOMParser } from '@xmldom/xmldom';

// Ошибки синтаксиса XML не должны превращаться в пустой успешный ответ.
export const parser = new DOMParser({
  onError(level, message) {
    if (level !== 'warning') throw new Error(message);
  }
});
