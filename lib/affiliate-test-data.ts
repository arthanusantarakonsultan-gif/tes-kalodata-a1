import type { AffiliateCampaignProduct } from './types';

/**
 * Data uji kampanye telah dinonaktifkan di produksi.
 */
export const AFFILIATE_TEST_PRODUCTS: Record<string, AffiliateCampaignProduct> = {};

export function getAffiliateTestCampaignById(
  _productId: string
): AffiliateCampaignProduct | null {
  void _productId;
  return null;
}
