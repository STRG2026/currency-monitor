// Общие функции SOAP 1.1: используют DOMParser браузера или переданный XML-парсер Node.js.
export const SOAP_NS = 'http://schemas.xmlsoap.org/soap/envelope/';
export const PROXY_NS = 'urn:currency-monitor';
export const CBR_NS = 'http://web.cbr.ru/';
export const escapeXml = value => String(value).replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
})[ch]);

export class SoapError extends Error {
  constructor(message, code = 'Server') {
    super(message);
    this.name = 'SoapError';
    this.code = code;
  }
}

export function envelope(body) {
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soap:Envelope xmlns:soap="' + SOAP_NS + '"><soap:Body>' +
    body + '</soap:Body></soap:Envelope>';
}

export function operationXml(namespace, name, params = {}) {
  const fields = Object.entries(params).map(([key, val]) =>
    '<' + key + '>' + escapeXml(val) + '</' + key + '>').join('');
  return envelope('<' + name + ' xmlns="' + escapeXml(namespace) + '">' + fields +
    '</' + name + '>');
}

export const elements = node => Array.from(node?.childNodes || []).filter(child => child.nodeType === 1);
export const local = node => node?.localName || node?.nodeName?.split(':').at(-1);
export const child = (node, name, ns = undefined) => elements(node).find(item =>
  local(item) === name && (ns === undefined || item.namespaceURI === ns));
export const content = (node, name) => child(node, name)?.textContent?.trim() ?? '';

export function parseXml(text, parser) {
  if (typeof text !== 'string' || /<!DOCTYPE|<!ENTITY/i.test(text)) {
    throw new SoapError('Недопустимый XML-документ.');
  }
  try {
    const doc = parser.parseFromString(text, 'application/xml');
    if (!doc.documentElement || local(doc.documentElement) === 'parsererror' ||
        doc.getElementsByTagName('parsererror').length) throw new Error('XML');
    return doc;
  } catch {
    throw new SoapError('Не удалось разобрать XML.');
  }
}

export function parseBody(text, parser) {
  const root = parseXml(text, parser).documentElement;
  if (local(root) !== 'Envelope' || root.namespaceURI !== SOAP_NS) {
    throw new SoapError('Ожидался конверт SOAP 1.1.');
  }
  const body = child(root, 'Body', SOAP_NS);
  if (!body || elements(body).length !== 1) throw new SoapError('Некорректное тело SOAP.');
  const operation = elements(body)[0];
  if (local(operation) === 'Fault' && operation.namespaceURI === SOAP_NS) {
    throw new SoapError(content(operation, 'faultstring') || 'Ошибка SOAP.',
      content(operation, 'faultcode').split(':').at(-1) || 'Server');
  }
  return operation;
}

export function responseResult(text, parser, namespace, operation) {
  const node = parseBody(text, parser);
  if (node.namespaceURI !== namespace || local(node) !== operation + 'Response') {
    throw new SoapError('Получен ответ другой операции SOAP.');
  }
  const result = child(node, operation + 'Result', namespace);
  if (!result) throw new SoapError('В SOAP-ответе отсутствует результат.');
  return result;
}

export function faultXml(error) {
  const code = error.code === 'Client' ? 'Client' : 'Server';
  return envelope('<soap:Fault><faultcode>soap:' + code + '</faultcode><faultstring>' +
    escapeXml(error.message) + '</faultstring></soap:Fault>');
}

export async function sendSoap({ url, namespace, operation, params, parser, timeout = 20000, trace }) {
  const request = operationXml(namespace, operation, params);
  const action = namespace.endsWith('/') ? namespace + operation : namespace + '/' + operation;
  const started = Date.now();
  const record = { operation, url, action, request, response: '', status: null, durationMs: 0 };
  try {
    const http = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '"' + action + '"' },
      body: request, signal: AbortSignal.timeout(timeout), redirect: 'error'
    });
    record.status = http.status;
    record.response = await http.text();
    let result;
    try { result = responseResult(record.response, parser, namespace, operation); }
    catch (error) {
      if (!http.ok && !record.response.includes('Fault')) {
        throw new SoapError('SOAP-сервис вернул HTTP ' + http.status + ' без корректного SOAP-ответа.');
      }
      throw error;
    }
    if (!http.ok) throw new SoapError('HTTP-ошибка: ' + http.status);
    return result;
  } catch (error) {
    if (error instanceof SoapError) throw error;
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      throw new SoapError('Время ожидания SOAP-сервиса истекло.');
    }
    throw new SoapError('SOAP-сервис недоступен: ' + (error.cause?.message || error.message));
  } finally {
    record.durationMs = Date.now() - started;
    trace?.(record);
  }
}
