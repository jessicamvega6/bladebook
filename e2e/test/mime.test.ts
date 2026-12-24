import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { htmlToText, linksStarting, parseMessage, sixDigitCode } from '../lib/mime.ts';

const message = (lines: string[]) => parseMessage(Buffer.from(lines.join('\r\n'), 'utf8'));

describe('reading a stored email', () => {
  test('a one-part HTML message, as Cognito sends its code', () => {
    const cognito = message([
      'Return-Path: <bounces@amazonses.com>',
      'Received: from a.example (a.example [10.0.0.1])',
      ' by inbound-smtp.us-east-1.amazonaws.com with SMTP id abc123456',
      ' for r1-coach-login@e2e.dev.bladebook.org;',
      'From: no-reply@verificationemail.com',
      'To: R1-Coach-Login@e2e.dev.bladebook.org',
      'Subject: Your verification code',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: 7bit',
      '',
      'Your verification code is 482913',
    ]);
    assert.deepEqual(cognito.to, ['r1-coach-login@e2e.dev.bladebook.org']);
    assert.equal(cognito.subject, 'Your verification code');
    assert.equal(sixDigitCode(cognito), '482913');
  });

  test('a two-part message: the plain text is used, quoted-printable decoded', () => {
    const twoPart = message([
      'From: =?UTF-8?Q?Coach_Lena_Holt_via_BladeBook?= <lessons@dev.bladebook.org>',
      'To: "Pat Rowe" <r1-guardian@e2e.dev.bladebook.org>',
      'Subject: =?UTF-8?Q?Booked:_Nora=E2=80=99s_lesson?=',
      ' =?UTF-8?Q?_on_Wed,_Dec_23?=',
      'Content-Type: multipart/alternative; boundary="b1"',
      '',
      'preamble',
      '--b1',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Here=E2=80=99s what you booked. See my bookings: https://family.dev.bladebook.org/#/boo=',
      'kings',
      '--b1',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('<p>Here’s what you <a href="https://family.dev.bladebook.org/#/bookings">booked</a></p>', 'utf8').toString('base64'),
      '--b1--',
      'epilogue',
    ]);
    assert.equal(twoPart.subject, 'Booked: Nora’s lesson on Wed, Dec 23');
    assert.equal(twoPart.from, 'Coach Lena Holt via BladeBook <lessons@dev.bladebook.org>');
    assert.deepEqual(twoPart.to, ['r1-guardian@e2e.dev.bladebook.org']);
    assert.equal(twoPart.text.trim(), 'Here’s what you booked. See my bookings: https://family.dev.bladebook.org/#/bookings');
    assert.match(twoPart.html, /<a href=/);
    assert.deepEqual(linksStarting(twoPart, 'https://family.dev.bladebook.org/#/bookings'), ['https://family.dev.bladebook.org/#/bookings']);
  });

  test('parts nested inside another multipart are found', () => {
    const nested = message([
      'To: a@e2e.dev.bladebook.org',
      'Subject: nested',
      'Content-Type: multipart/mixed; boundary=outer',
      '',
      '--outer',
      'Content-Type: multipart/alternative; boundary=inner',
      '',
      '--inner',
      'Content-Type: text/plain',
      '',
      'inside',
      '--inner--',
      '--outer--',
    ]);
    assert.equal(nested.text.trim(), 'inside');
  });

  test('HTML only: the text is the HTML without its tags, styles or colour codes', () => {
    const htmlOnly = message([
      'To: a@e2e.dev.bladebook.org',
      'Subject: code',
      'Content-Type: text/html; charset=UTF-8',
      '',
      '<html><head><style>p { color: #123456; }</style></head><body><p style="color:#654321">Your code is <b>777888</b> &amp; expires</p></body></html>',
    ]);
    assert.equal(htmlOnly.text, 'Your code is 777888 & expires');
    assert.equal(sixDigitCode(htmlOnly), '777888');
  });

  test('a link in HTML keeps its address in the text', () => {
    assert.equal(htmlToText('<a class="btn" href="https://app.dev.bladebook.org/#/confirm-email/tok-1">Confirm</a>'),
      'https://app.dev.bladebook.org/#/confirm-email/tok-1 Confirm');
  });
});

describe('the 6-digit code', () => {
  const withText = (text: string) => message(['To: a@e2e.dev.bladebook.org', 'Subject: s', 'Content-Type: text/plain', '', text]);
  test('longer numbers and colour codes are not codes', () => {
    assert.equal(sixDigitCode(withText('Order 1234567, colour #999999, code 135790.')), '135790');
  });
  test('the same code twice is one code', () => {
    assert.equal(sixDigitCode(withText('Code 246810. Again: 246810')), '246810');
  });
  test('no code, or two different codes, is an error', () => {
    assert.throws(() => sixDigitCode(withText('no code here')), /found 0/);
    assert.throws(() => sixDigitCode(withText('111111 or 222222')), /found 2/);
  });
});

describe('links', () => {
  test('only those starting with the given address, each once, without trailing punctuation', () => {
    const mail = message(['To: a@e2e.dev.bladebook.org', 'Subject: s', 'Content-Type: text/plain', '',
      'Confirm: https://app.dev.bladebook.org/#/confirm-email/abc_DEF-123 (or https://app.dev.bladebook.org/#/confirm-email/abc_DEF-123)',
      'Elsewhere: https://example.test/#/confirm-email/zzz']);
    assert.deepEqual(linksStarting(mail, 'https://app.dev.bladebook.org/#/confirm-email/'), ['https://app.dev.bladebook.org/#/confirm-email/abc_DEF-123']);
  });
});
