import { SoapError } from '../shared/soap.js';
import { moscowToday, normalizeDate, formatDate, validateHistory } from './dates.js';

const numCode = value => /^\d+$/.test(String(value ?? '')) ? Number(value) : null;
const normalizedName = value => String(value ?? '').trim().toLocaleLowerCase('ru-RU').replace(/\s+/g, ' ');
const charCode = value => String(value ?? '').trim().toUpperCase();

function parseRate(value) {
  const text = String(value ?? '').trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(text) || !Number.isFinite(Number(text))) {
    throw new SoapError('ЦБ вернул некорректное значение курса.');
  }
  return Number(text);
}

export function mergeCurrencies(daily, directory) {
  return daily.map(rate => {
    // Vcode ежедневных курсов — код ISO; Vcode справочника — внутренний код ЦБ.
    const isoNum = numCode(rate.Vcode);
    const isoChar = charCode(rate.VchCode);
    let matches = directory.filter(item =>
      (isoNum !== null || isoChar) &&
      (isoNum === null || numCode(item.VnumCode) === isoNum) &&
      (!isoChar || charCode(item.VcharCode) === isoChar));
    // При нескольких исторических записях выбираем соответствующий номинал и название.
    if (matches.length > 1) {
      const nominal = matches.filter(item => Number(item.Vnom) === Number(rate.Vnom));
      if (nominal.length) matches = nominal;
    }
    if (matches.length > 1) {
      const named = matches.filter(item => normalizedName(item.Vname) === normalizedName(rate.Vname));
      if (named.length) matches = named;
    }
    if (matches.length > 1) {
      const unique = new Map(matches.map(item => [item.Vcode, item]));
      matches = [...unique.values()];
    }
    if (matches.length !== 1 || !matches[0].Vcode || !rate.Vname) {
      throw new SoapError('Не удалось однозначно сопоставить валюту: ' + (isoChar || rate.Vname || isoNum));
    }
    return { code: matches[0].Vcode.trim(), name: rate.Vname.trim(), value: parseRate(rate.Vcurs) };
  });
}

export function mapHistory(rows) {
  const upstreamDate = value => {
    try { return normalizeDate(String(value ?? '').slice(0, 10)); }
    catch { throw new SoapError('ЦБ вернул некорректную дату котировки.'); }
  };
  return rows.map(row => ({
    iso: upstreamDate(row.CursDate),
    value: parseRate(row.Vcurs)
  })).sort((a, b) => a.iso.localeCompare(b.iso)).map(row => ({
    date: formatDate(row.iso), value: row.value
  }));
}

export class CurrencyService {
  constructor(client, today = moscowToday) {
    this.client = client;
    this.today = today;
  }

  async getValutes() {
    const [daily, directory] = await Promise.all([
      this.client.getDaily(this.today()), this.client.getDirectory()
    ]);
    return mergeCurrencies(daily, directory);
  }

  async getValute(code, fromDate, toDate) {
    const input = validateHistory(code, fromDate, toDate);
    return mapHistory(await this.client.getHistory(input.code, input.fromDate, input.toDate));
  }
}
