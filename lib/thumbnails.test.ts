import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractVideoIdFromFilename,
  isAllowedThumbnailHost,
  isPrivateIpAddress,
} from './thumbnails';

test('allowlist host thumbnail hanya TikTok/CDN', () => {
  assert.equal(isAllowedThumbnailHost('p16-sign.tiktokcdn.com'), true);
  assert.equal(isAllowedThumbnailHost('www.tiktok.com'), true);
  assert.equal(isAllowedThumbnailHost('example.com'), false);
  assert.equal(isAllowedThumbnailHost('tiktokcdn.com.evil.com'), false);
});

test('blokir IP privat, loopback, link-local', () => {
  assert.equal(isPrivateIpAddress('10.0.0.1'), true);
  assert.equal(isPrivateIpAddress('127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('169.254.1.1'), true);
  assert.equal(isPrivateIpAddress('192.168.1.1'), true);
  assert.equal(isPrivateIpAddress('::1'), true);
  assert.equal(isPrivateIpAddress('8.8.8.8'), false);
});

test('ekstraksi video_id dari nama file', () => {
  assert.equal(extractVideoIdFromFilename('7719991112223334441.jpg'), '7719991112223334441');
  assert.equal(extractVideoIdFromFilename('video-7719991112223334441.webp'), '7719991112223334441');
  assert.equal(extractVideoIdFromFilename('thumbnail.png'), '');
});
