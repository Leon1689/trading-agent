import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { shortCode } from '../src/shared/phone-code.ts';
import { invitationURL, readInvitation, publicPhoneURL } from '../src/shared/phone-link.ts';
import { ApplePairingSchema } from '../../../packages/contracts/src/phone-push.ts';

const privateSite = 'https://desk.example.ts.net';
async function invitation() {
  const point = () => createECDH('prime256v1').generateKeys().toString('base64url');
  const packet = ['ta1', randomBytes(16).toString('base64url'), point(), point()].join('.');
  return { code: await shortCode(packet), expires: Date.now() + 270000, packet };
}

test('a public camera link keeps the invitation out of HTTP and rejects altered origins, timestamps and directions', async () => {
  const ticket = await invitation();
  const address = invitationURL(ticket);
  assert.deepEqual(await readInvitation(address), ticket);
  assert.deepEqual(await readInvitation(address, privateSite), ticket);
  const url = new URL(address);
  url.hash = '';
  assert.equal(url.href, publicPhoneURL + '?pair=1');
  for (const wrong of [
    address.replace('https://', 'http://'),
    address.replace('github.io', 'github.io.example.org'),
    address.replace('github.io', 'github.io:443'),
    address.replace('github.io', 'github.io@elsewhere.example'),
    address.replace('?pair', '?next=elsewhere&pair'),
    address.replace('/trading-agent/', '/another-agent/'),
    address.replace('#', '#5'),
    address.replace('ta1.', 'ta2.'),
    address.replace('ta1.', 'ta1%2e'),
    address.replace(ticket.packet, (await invitation()).packet),
    address.replace(String(ticket.expires), String(Date.now() + 360000)),
    address + '.extra',
    address + '\n',
    address + '?next=example.org',
    'a'.repeat(513),
  ])
    assert.equal(await readInvitation(wrong), 'invalid');
  assert.equal(
    await readInvitation(invitationURL({ ...ticket, expires: Date.now() - 1 })),
    'expired',
  );
});

test('a private alert opens only at the configured phone origin and carries no relay packet or receipt', async () => {
  const ticket = await invitation();
  const url = invitationURL(ticket, privateSite);
  assert.equal(url, privateSite + '/#pair=' + ticket.code + '.' + ticket.expires);
  assert.equal(await readInvitation(url), 'invalid');
  assert.equal(await readInvitation(url, 'https://elsewhere.example.ts.net'), 'invalid');
  assert.equal(await readInvitation(url + '.' + ticket.packet, privateSite), 'invalid');
  assert.deepEqual(await readInvitation(url, privateSite), {
    code: ticket.code,
    expires: ticket.expires,
  });
  const waiting = {
    state: 'WAITING',
    invite: ticket.packet,
    expiresAt: new Date(ticket.expires).toISOString(),
    direct: true,
  };
  assert.ok(ApplePairingSchema.safeParse({ ...waiting, phoneOrigin: privateSite }).success);
  for (const phoneOrigin of [
    'https://desk.example.com',
    'http://desk.example.ts.net',
    privateSite + '/next',
    privateSite + '?other=1',
  ])
    assert.equal(ApplePairingSchema.safeParse({ ...waiting, phoneOrigin }).success, false);
  assert.equal(
    ApplePairingSchema.safeParse({ ...waiting, direct: undefined, phoneOrigin: privateSite })
      .success,
    false,
  );
});
test('invalid or identical public keys never become an invitation ready for notification permission', async () => {
  const pieces = (await invitation()).packet.split('.');
  const zero = Buffer.alloc(65);
  zero[0] = 4;
  for (const key of [zero.toString('base64url'), pieces[2]]) {
    const packet = pieces.with(3, key).join('.');
    await assert.rejects(shortCode(packet));
  }
});
