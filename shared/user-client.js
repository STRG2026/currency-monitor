import { PROXY_NS, SoapError, sendSoap } from './soap.js';

// Пользовательский клиент отправляет именно SOAP, а не запросы REST.
export class UserSoapClient {
  constructor({ url, parser, trace, timeout = 45000 }) {
    this.url = url;
    this.parser = parser;
    this.trace = trace;
    this.timeout = timeout;
  }

  async call(operation, params = {}) {
    const result = await sendSoap({
      url: this.url, namespace: PROXY_NS, operation, params,
      parser: this.parser, trace: this.trace, timeout: this.timeout
    });
    try {
      const data = JSON.parse(result.textContent);
      if (!Array.isArray(data)) throw new Error('Массив');
      return data;
    } catch {
      throw new SoapError('Прокси вернул некорректный JSON.');
    }
  }

  getValutes() { return this.call('getValutes'); }
  getValute(code, fromDate, toDate) { return this.call('getValute', { code, fromDate, toDate }); }
}
