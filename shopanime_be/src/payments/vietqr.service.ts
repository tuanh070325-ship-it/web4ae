import { BadRequestException, Injectable } from '@nestjs/common';

const BANK_BINS: Record<string, string> = {
  MB: '970422',
  MBBANK: '970422',
  VCB: '970436',
  VIETCOMBANK: '970436',
  TCB: '970407',
  TECHCOMBANK: '970407',
  ACB: '970416',
  VPB: '970432',
  VPBANK: '970432',
  BIDV: '970418',
  TPB: '970423',
  TPBANK: '970423',
  VIB: '970441',
  STB: '970403',
  SACOMBANK: '970403',
};

function formatTlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

export function calculateCrc16(data: string): string {
  let crc = 0xffff;
  const polynomial = 0x1021;

  for (let i = 0; i < data.length; i++) {
    const byte = data.charCodeAt(i);
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ polynomial) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }

  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function sanitizeMemo(memo: string): string {
  return memo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 25);
}

@Injectable()
export class VietQrService {
  resolveBankBin(bankCodeOrBin: string): string {
    const upper = (bankCodeOrBin || '').toUpperCase().trim();
    if (BANK_BINS[upper]) {
      return BANK_BINS[upper];
    }
    if (/^\d{6}$/.test(upper)) {
      return upper;
    }
    throw new BadRequestException('Unsupported VietQR bank code or BIN');
  }

  generateEmvCoPayload(options: {
    bankBinOrCode: string;
    accountNumber: string;
    amount: number;
    memo: string;
  }): string {
    const bankBin = this.resolveBankBin(options.bankBinOrCode);
    const accountNumber = options.accountNumber.trim();
    const cleanMemo = sanitizeMemo(options.memo);
    if (!accountNumber || accountNumber.length > 34) {
      throw new BadRequestException('A valid VietQR beneficiary account number is required');
    }
    if (!Number.isSafeInteger(options.amount) || options.amount <= 0) {
      throw new BadRequestException('VietQR amount must be a positive integer in VND');
    }
    if (!cleanMemo) {
      throw new BadRequestException('VietQR transfer memo is required');
    }
    const intAmount = options.amount;

    // Tag 38: Merchant Account Information
    // Sub-tag 00: GUID A000000727
    // Sub-tag 01: Beneficiary Bank (Sub-sub-tag 00: BIN, Sub-sub-tag 01: AccNo)
    // Sub-tag 02: Service QRIBFTTA
    const sub00 = formatTlv('00', 'A000000727');
    const subSub00 = formatTlv('00', bankBin);
    const subSub01 = formatTlv('01', accountNumber);
    const sub01 = formatTlv('01', `${subSub00}${subSub01}`);
    const sub02 = formatTlv('02', 'QRIBFTTA');
    const tag38 = formatTlv('38', `${sub00}${sub01}${sub02}`);

    // Tag 53: Currency (704 = VND)
    const tag53 = formatTlv('53', '704');

    // Tag 54: Amount (integer)
    const tag54 = formatTlv('54', String(intAmount));

    // Tag 58: Country Code
    const tag58 = formatTlv('58', 'VN');

    // Tag 62: Additional Data Field Template
    // Sub-tag 08: Purpose of Transaction / Memo
    const sub08 = formatTlv('08', cleanMemo);
    const tag62 = formatTlv('62', sub08);

    // Assemble payload before CRC
    // Tag 00: Payload Format Indicator (01)
    // Tag 01: Point of Initiation Method (12 = Dynamic QR)
    const basePayload = `000201010212${tag38}${tag53}${tag54}${tag58}${tag62}6304`;

    const crc = calculateCrc16(basePayload);
    return `${basePayload}${crc}`;
  }

  parseOrderFromMemo(content: string): number | null {
    if (!content) {
      return null;
    }
    const match = content.toUpperCase().match(/(?:^|[^A-Z0-9])AKB(\d+)(?![A-Z0-9])/);
    if (match && match[1]) {
      const orderId = parseInt(match[1], 10);
      return Number.isInteger(orderId) && orderId > 0 ? orderId : null;
    }
    return null;
  }
}