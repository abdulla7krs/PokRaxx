import { expect, test } from '@jest/globals';
import { parseEnvText } from './envText';

test('reads what people keep in such files', () => {
  const r = parseEnvText('\uFEFF# note\nTOKEN="abc 123"\nexport NUM=5 # five\nmy.key: value\nPASS=ab#12\nHELLO=one\nHELLO=two\nسطر غلط\nCERT="-----BEGIN\nabc=\n-----END"\nOPEN="never\nLAST=1\n');
  expect(r.vars).toEqual([{ key: 'TOKEN', value: 'abc 123' }, { key: 'NUM', value: '5' }, { key: 'MY_KEY', value: 'value' }, { key: 'PASS', value: 'ab#12' }, { key: 'HELLO', value: 'two' }, { key: 'CERT', value: '-----BEGIN\nabc=\n-----END' }, { key: 'OPEN', value: '"never' }, { key: 'LAST', value: '1' }]);
  expect(r.bad).toEqual(['سطر غلط']);
});
