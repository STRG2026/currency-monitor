import { SoapError } from '../shared/soap.js';

export function normalizeDate(value) {
  const text = String(value ?? '').trim();
  const ru = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);
  const iso = ru ? ru[3] + '-' + ru[2] + '-' + ru[1] : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith('0000')) {
    throw new SoapError('Дата должна иметь формат ГГГГ-ММ-ДД или ДД.ММ.ГГГГ.', 'Client');
  }
  const date = new Date(iso + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new SoapError('Указана несуществующая календарная дата.', 'Client');
  }
  return iso;
}

export function moscowToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const value = type => parts.find(part => part.type === type).value;
  return value('year') + '-' + value('month') + '-' + value('day');
}

export const asSoapDate = date => normalizeDate(date) + 'T00:00:00';
export const formatDate = iso => iso.slice(0, 10).split('-').reverse().join('.');

export function validateHistory(code, fromDate, toDate) {
  const normalized = String(code ?? '').trim().toUpperCase();
  if (!/^R\d{5}[A-Z0-9]{0,10}$/.test(normalized)) {
    throw new SoapError('Укажите внутренний код валюты ЦБ, например R01010.', 'Client');
  }
  const from = normalizeDate(fromDate);
  const to = normalizeDate(toDate);
  if (from > to) throw new SoapError('Дата начала не может быть позже даты окончания.', 'Client');
  return { code: normalized, fromDate: from, toDate: to };
}
