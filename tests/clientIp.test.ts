import { describe, expect, test } from 'bun:test';
import {
  resolveClientIp,
  UNKNOWN_CLIENT_IP,
  type ClientIpRequest,
} from '../server/clientIp.ts';

function req(
  headers: ClientIpRequest['headers'],
  remoteAddress?: string
): ClientIpRequest {
  return { headers, socket: { remoteAddress } };
}

const onVercel = { trustVercelHeaders: true };

describe('resolveClientIp (headers da Vercel)', () => {
  test('precedência: x-vercel-forwarded-for vence x-real-ip e x-forwarded-for', () => {
    expect(
      resolveClientIp(
        req(
          {
            'x-vercel-forwarded-for': '203.0.113.7',
            'x-real-ip': '198.51.100.9',
            'x-forwarded-for': '192.0.2.1, 198.51.100.10',
          },
          '10.0.0.1'
        ),
        onVercel
      )
    ).toBe('203.0.113.7');
  });

  test('sem o header da Vercel, usa x-real-ip', () => {
    expect(
      resolveClientIp(
        req(
          {
            'x-real-ip': '198.51.100.9',
            'x-forwarded-for': '192.0.2.1, 203.0.113.7',
          },
          '10.0.0.1'
        ),
        onVercel
      )
    ).toBe('198.51.100.9');
  });

  test('x-forwarded-for forjado com vários valores: só o último conta', () => {
    // O cliente pode prefixar a cadeia com IPs inventados; o valor que
    // o proxy mais próximo adicionou é o último. Trocar o prefixo a
    // cada requisição não muda o balde do rate limit.
    for (const forged of ['1.1.1.1', '8.8.8.8', '9.9.9.9']) {
      expect(
        resolveClientIp(
          req({ 'x-forwarded-for': `${forged}, 203.0.113.7` }, '10.0.0.1'),
          onVercel
        )
      ).toBe('203.0.113.7');
    }
    expect(
      resolveClientIp(
        req(
          { 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 3.3.3.3, 203.0.113.7' },
          '10.0.0.1'
        ),
        onVercel
      )
    ).toBe('203.0.113.7');
    // Header repetido (array) segue a mesma regra da cadeia.
    expect(
      resolveClientIp(
        req({ 'x-forwarded-for': ['1.1.1.1', '2.2.2.2, 203.0.113.7'] }),
        onVercel
      )
    ).toBe('203.0.113.7');
  });

  test('fora da Vercel, headers são ignorados e vale o socket', () => {
    const headers = {
      'x-vercel-forwarded-for': '1.1.1.1',
      'x-real-ip': '2.2.2.2',
      'x-forwarded-for': '3.3.3.3, 4.4.4.4',
    };
    expect(resolveClientIp(req(headers, '203.0.113.7'))).toBe('203.0.113.7');
    expect(
      resolveClientIp(req(headers, '203.0.113.7'), { trustVercelHeaders: false })
    ).toBe('203.0.113.7');
  });

  test('header confiável inválido é fail-closed: unknown, sem cair para o próximo', () => {
    // Cair para um header de menor precedência (ou para valores
    // anteriores da cadeia) reabriria a forja; tudo inválido compartilha
    // o balde 'unknown' em vez de ganhar contador novo por valor.
    expect(
      resolveClientIp(
        req(
          {
            'x-vercel-forwarded-for': 'nao-e-ip',
            'x-real-ip': '198.51.100.9',
            'x-forwarded-for': '203.0.113.7',
          },
          '10.0.0.1'
        ),
        onVercel
      )
    ).toBe(UNKNOWN_CLIENT_IP);
    expect(
      resolveClientIp(
        req(
          { 'x-real-ip': '999.1.1.1', 'x-forwarded-for': '203.0.113.7' },
          '10.0.0.1'
        ),
        onVercel
      )
    ).toBe(UNKNOWN_CLIENT_IP);
    expect(
      resolveClientIp(
        req({ 'x-forwarded-for': '203.0.113.7, lixo' }, '10.0.0.1'),
        onVercel
      )
    ).toBe(UNKNOWN_CLIENT_IP);
    expect(
      resolveClientIp(req({ 'x-forwarded-for': '203.0.113.7,' }), onVercel)
    ).toBe(UNKNOWN_CLIENT_IP);
    expect(resolveClientIp(req({ 'x-real-ip': '' }), onVercel)).toBe(
      UNKNOWN_CLIENT_IP
    );
  });

  test('formatos que não são IP puro são rejeitados', () => {
    for (const invalid of [
      '203.0.113.7:443', // com porta
      '203.0.113.0/24', // CIDR
      '010.0.0.1', // zero à esquerda (ambíguo)
      '203.0.113', // incompleto
      'exemplo.com',
      '203.0.113.7 198.51.100.9', // dois valores sem vírgula
    ]) {
      expect(
        resolveClientIp(req({ 'x-vercel-forwarded-for': invalid }), onVercel)
      ).toBe(UNKNOWN_CLIENT_IP);
    }
  });

  test('header de valor único repetido: mesmo IP ok, conflitante é unknown', () => {
    expect(
      resolveClientIp(
        req({ 'x-real-ip': ['203.0.113.7', '203.0.113.7'] }),
        onVercel
      )
    ).toBe('203.0.113.7');
    expect(
      resolveClientIp(
        req({ 'x-real-ip': ['203.0.113.7', '198.51.100.9'] }),
        onVercel
      )
    ).toBe(UNKNOWN_CLIENT_IP);
    expect(
      resolveClientIp(
        req({ 'x-vercel-forwarded-for': '203.0.113.7, 198.51.100.9' }),
        onVercel
      )
    ).toBe(UNKNOWN_CLIENT_IP);
  });

  test('IPv6 é validado e canonicalizado (mesmo cliente, mesmo balde)', () => {
    const expected = '2001:db8::ff00:42:8329';
    for (const variant of [
      '2001:0DB8:0000:0000:0000:ff00:0042:8329',
      '2001:db8::ff00:42:8329',
      '[2001:db8::ff00:42:8329]',
      ' 2001:DB8::FF00:42:8329 ',
    ]) {
      expect(
        resolveClientIp(req({ 'x-vercel-forwarded-for': variant }), onVercel)
      ).toBe(expected);
    }
    // Último valor da cadeia também pode ser IPv6.
    expect(
      resolveClientIp(
        req({ 'x-forwarded-for': '1.1.1.1, 2001:db8::1' }),
        onVercel
      )
    ).toBe('2001:db8::1');
    // IPv6 inválido não passa.
    expect(
      resolveClientIp(req({ 'x-real-ip': '2001:db8:::1' }), onVercel)
    ).toBe(UNKNOWN_CLIENT_IP);
    expect(
      resolveClientIp(req({ 'x-real-ip': 'fe80::1%eth0' }), onVercel)
    ).toBe(UNKNOWN_CLIENT_IP);
  });

  test('IPv4 mapeado em IPv6 normaliza para o IPv4 puro', () => {
    for (const variant of ['::ffff:203.0.113.7', '::ffff:cb00:7107']) {
      expect(
        resolveClientIp(req({ 'x-vercel-forwarded-for': variant }), onVercel)
      ).toBe('203.0.113.7');
    }
    // Socket dual-stack costuma reportar assim em dev local.
    expect(resolveClientIp(req({}, '::ffff:127.0.0.1'))).toBe('127.0.0.1');
  });

  test('sem headers: socket válido; sem socket válido: unknown', () => {
    expect(resolveClientIp(req({}, '203.0.113.7'), onVercel)).toBe(
      '203.0.113.7'
    );
    expect(resolveClientIp(req({}, '2001:0db8:0:0:0:0:0:1'), onVercel)).toBe(
      '2001:db8::1'
    );
    expect(resolveClientIp(req({}), onVercel)).toBe(UNKNOWN_CLIENT_IP);
    expect(resolveClientIp(req({}, 'lixo'), onVercel)).toBe(UNKNOWN_CLIENT_IP);
    expect(resolveClientIp({ headers: {} })).toBe(UNKNOWN_CLIENT_IP);
  });
});
