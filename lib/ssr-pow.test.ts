import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  domainCookieHeader,
  extractSsrStubInfo,
  invalidateDomainCookies,
  isSsrPowStubHtml,
  rememberDomainCookies,
} from './ssr-pow';

describe('ssr-pow: deteksi stub', () => {
  it('mengenali stub PoW dari meta ssr-challenge-config', () => {
    const stub = `<html><head><meta name="ssr-challenge-config" content="eyJ2ZXJzaW9uIjoxLCJzZWVkIjoiYWJjIn0=">
      <script src="https://sf16-website-login.neutral.ttwstatic.com/obj/tiktok_web_login_static/oec/unisec/ssr/1.0.0.10/sg/index.js"></script></head></html>`;
    assert.equal(isSsrPowStubHtml(stub), true);
    const info = extractSsrStubInfo(stub);
    assert.ok(info);
    assert.equal(info?.metaConfig, 'eyJ2ZXJzaW9uIjoxLCJzZWVkIjoiYWJjIn0=');
    assert.match(info!.solverScriptUrl, /unisec\/ssr\/.*\/index\.js$/);
  });

  it('halaman produk biasa bukan stub', () => {
    assert.equal(isSsrPowStubHtml('<html><body>loaderData</body></html>'), false);
    assert.equal(extractSsrStubInfo('<html>tanpa meta</html>'), null);
  });
});

describe('ssr-pow: cache cookie domain', () => {
  it('remember → header → invalidate per registrable domain', () => {
    rememberDomainCookies('https://shop-id.tokopedia.com/pdp/product/1', [
      'ssr_pass=v1.pass.prod-k1.abc.def; Path=/; Max-Age=30; Secure',
    ]);
    const header = domainCookieHeader('https://shop-id.tokopedia.com/pdp/product/2');
    assert.ok(header && header.startsWith('ssr_pass=v1.pass.prod-k1.abc.def'));
    // Domain berbeda tidak mewarisi cookie.
    assert.equal(domainCookieHeader('https://www.tiktok.com/x'), null);
    // Invalidate menghapus bucket.
    invalidateDomainCookies('https://shop-id.tokopedia.com/pdp/product/3');
    assert.equal(domainCookieHeader('https://shop-id.tokopedia.com/pdp/product/4'), null);
  });

  it('cookie tanpa Max-Age dibatasi TTL default 30 menit', () => {
    rememberDomainCookies('https://www.tiktok.com/view/product/9', [
      'ssr_pass=v1.pass.prod-k1.ghi.jkl; Path=/; Secure',
    ]);
    const header = domainCookieHeader('https://shop.tiktok.com/view/product/9');
    assert.ok(header && header.includes('ssr_pass=v1.pass.prod-k1.ghi.jkl'));
    invalidateDomainCookies('https://www.tiktok.com/view/product/9');
  });

  it('registrable domain dari IP dibuang (anti IP-spoof)', () => {
    rememberDomainCookies('https://123.45.67.89/pdp/product/1', [
      'ssr_pass=x; Path=/; Max-Age=60',
    ]);
    assert.equal(domainCookieHeader('https://123.45.67.89/pdp/product/2'), null);
  });
});
