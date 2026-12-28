// Which phone hangs on the cable, before it trusts this computer: its maker is written in the plug's own data.
import type { BrandId } from '../shared';
export interface UsbSeen { vendor: number; product: string; maker: string; debug: boolean }
const MAKERS: Record<number, BrandId> = { 0x2717: 'xiaomi', 0x18d1: 'google', 0x04e8: 'samsung', 0x22d9: 'oppo', 0x2a70: 'oppo', 0x2d95: 'vivo', 0x12d1: 'huawei', 0x339b: 'honor', 0x2a45: 'other', 0x22b8: 'google', 0x0421: 'google', 0x2e04: 'google', 0x0fce: 'other', 0x1004: 'other', 0x0bb4: 'other', 0x0b05: 'other', 0x17ef: 'other', 0x19d2: 'other', 0x0e8d: 'tecno', 0x1782: 'tecno', 0x1ebf: 'other', 0x05c6: 'other', 0x2ae5: 'other', 0x0489: 'other', 0x109b: 'other', 0x1bbb: 'other', 0x0502: 'other', 0x271d: 'other', 0x2b4c: 'other', 0x3310: 'other' };
export const brandOf = (maker: string): BrandId => { const m = maker.toLowerCase(); return /xiaomi|redmi|poco/.test(m) ? 'xiaomi' : /samsung/.test(m) ? 'samsung' : /oppo|realme|oneplus/.test(m) ? 'oppo' : /vivo|iqoo/.test(m) ? 'vivo' : /honor/.test(m) ? 'honor' : /huawei/.test(m) ? 'huawei' : /tecno|infinix|itel|transsion/.test(m) ? 'tecno' : /google|motorola|nokia|hmd|nothing/.test(m) ? 'google' : 'other'; };
const PRETTY: Record<BrandId, string> = { xiaomi: 'Xiaomi', samsung: 'Galaxy', google: 'Android', oppo: 'OPPO', vivo: 'vivo', huawei: 'Huawei', honor: 'HONOR', tecno: 'TECNO', other: 'Android' };
export const isPhone = (u: UsbSeen) => u.debug || (u.vendor in MAKERS && !/hub|receiver|modem|keyboard|mouse|audio|headset|buds|storage|ssd|disk|card|camera|webcam|bluetooth/i.test(u.product));
export function describe(u: UsbSeen): { brand: BrandId; name: string } {
  let brand = MAKERS[u.vendor] || 'other'; const said = brandOf(`${u.maker} ${u.product}`); if (said !== 'other' && (brand === 'other' || brand === 'google' || brand === 'tecno')) brand = said;
  const p = u.product.replace(/_/g, ' ').replace(/^(SAMSUNG|Xiaomi)\s+(Android|USB.*)?$/i, '').replace(/\b(MTP|ADB|Composite|Interface|USB Device)\b/gi, '').trim(); return { brand, name: /[a-z0-9]{2}/i.test(p) && !/^android$/i.test(p) ? p : PRETTY[brand] };
}
