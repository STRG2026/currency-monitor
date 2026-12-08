import { CBR_NS, envelope } from '../shared/soap.js';

// Искусственные данные используются исключительно в локальных тестах.
const daily = '<ValuteCursOnDate><Vname>Австралийский доллар  </Vname><Vnom>1</Vnom><Vcurs>50.4031</Vcurs><Vcode>36</Vcode><VchCode>AUD</VchCode><VunitRate>50.4031</VunitRate></ValuteCursOnDate>' +
  '<ValuteCursOnDate><Vname>Японская иена</Vname><Vnom>100</Vnom><Vcurs>61.25</Vcurs><Vcode>392</Vcode><VchCode>JPY</VchCode><VunitRate>0.6125</VunitRate></ValuteCursOnDate>' +
  '<ValuteCursOnDate><Vname>Саудовский риял</Vname><Vnom>1</Vnom><Vcurs>22.2</Vcurs><Vcode>682</Vcode><VchCode>SAR</VchCode></ValuteCursOnDate>';
const directory = [
  ['R01010', 'Австралийский доллар', '1', '036', 'AUD'],
  ['R01820', 'Японская иена', '100', '392', 'JPY'],
  ['R01580C', 'Саудовский риял', '10', '682', 'SAR'],
  ['R01580', 'Саудовский риял', '1', '682', 'SAR']
].map(([code, name, nom, num, char]) =>
  '<EnumValutes><Vcode>' + code + '  </Vcode><Vname>' + name + '</Vname><Vnom>' + nom +
  '</Vnom><VnumCode>' + num + '</VnumCode><VcharCode>' + char + '</VcharCode></EnumValutes>').join('');
const history = '<ValuteCursDynamic><CursDate>2023-03-15T00:00:00+03:00</CursDate><Vcode>R01010</Vcode><Vnom>1</Vnom><Vcurs>49.9956</Vcurs></ValuteCursDynamic>' +
  '<ValuteCursDynamic><CursDate>2023-03-01T00:00:00+03:00</CursDate><Vcode>R01010</Vcode><Vnom>1</Vnom><Vcurs>50.4031</Vcurs></ValuteCursDynamic>';

export function fixture(operation, code = 'R01010') {
  const rows = { GetCursOnDateXML: daily, EnumValutesXML: directory, GetCursDynamicXML: code === 'R01010' ? history : '' }[operation];
  if (rows === undefined) return null;
  return envelope('<' + operation + 'Response xmlns="' + CBR_NS + '"><' + operation +
    'Result><ValuteData xmlns="">' + rows + '</ValuteData></' + operation + 'Result></' + operation + 'Response>');
}
