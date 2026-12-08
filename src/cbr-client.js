import { CBR_NS, sendSoap, parseXml, elements, local, SoapError } from '../shared/soap.js';
import { asSoapDate } from './dates.js';
import { parser } from './xml.js';

export const CBR_URL = 'https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx';

// ЦБ возвращает вложенный XML-документ. Поддерживаются и экранированные XML-строки.
export function parseCbrRows(result, rowName) {
  const nested = elements(result);
  const root = nested.length ? nested[0] : parseXml(result.textContent.trim(), parser).documentElement;
  if (local(root) !== 'ValuteData') throw new SoapError('ЦБ вернул XML неизвестной структуры.');
  const rows = elements(root);
  if (rows.some(node => local(node) !== rowName)) throw new SoapError('ЦБ вернул XML неизвестной структуры.');
  return rows.map(row =>
    Object.fromEntries(elements(row).map(field => [local(field), field.textContent.trim()])));
}

export class CbrSoapClient {
  constructor({ url = CBR_URL, timeout = 20000, trace } = {}) {
    this.url = url;
    this.timeout = timeout;
    this.trace = trace;
  }

  async call(operation, params, rowName) {
    const result = await sendSoap({
      url: this.url, namespace: CBR_NS, operation, params,
      parser, timeout: this.timeout, trace: this.trace
    });
    return parseCbrRows(result, rowName);
  }

  getDaily(date) {
    return this.call('GetCursOnDateXML', { On_date: asSoapDate(date) }, 'ValuteCursOnDate');
  }

  getDirectory() {
    return this.call('EnumValutesXML', { Seld: false }, 'EnumValutes');
  }

  getHistory(code, fromDate, toDate) {
    return this.call('GetCursDynamicXML', {
      FromDate: asSoapDate(fromDate), ToDate: asSoapDate(toDate), ValutaCode: code
    }, 'ValuteCursDynamic');
  }
}
