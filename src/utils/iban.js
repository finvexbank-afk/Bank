// IBAN validation and light parsing.
// A valid IBAN carries: country (2 letters), check digits (2), then a country
// specific BBAN. Everything returned here is derived locally, no network call.

const COUNTRY_LENGTHS = {
    AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22,
    BR: 29, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20,
    EG: 29, ES: 24, FI: 18, FR: 27, GB: 22, GE: 22, GI: 23, GR: 27, HR: 21,
    HU: 28, IE: 22, IL: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28,
    LI: 21, LT: 20, LU: 20, LV: 21, MA: 28, MC: 27, MD: 24, ME: 22, MK: 19,
    MT: 31, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24,
    RS: 22, SA: 24, SE: 24, SI: 19, SK: 24, SM: 27, TN: 24, TR: 26, UA: 29,
    VA: 22
};

// Indicative list of French "codes banques" (5 digits). Not exhaustive: when a
// code is unknown we simply do not display a bank name instead of guessing.
const FR_BANK_CODES = {
    '10096': 'CIC',
    '10107': 'Banque Populaire',
    '10278': 'Crédit Mutuel',
    '12135': 'Hello bank!',
    '16798': 'Fortuneo',
    '20041': 'La Banque Postale',
    '30002': 'LCL',
    '30003': 'Société Générale',
    '30004': 'BNP Paribas',
    '30056': 'HSBC France',
    '30588': 'BoursoBank',
    '40031': "Caisse d'Épargne",
    '42559': 'Crédit Coopératif'
};

// Finvex accounts are generated with this exact bank/branch pair (see
// utils/bankDetails.js). Matching both avoids mislabelling real bank IBANs that
// happen to share the same 5-digit bank code.
const FINVEX_BANK_CODE = '30006';
const FINVEX_BRANCH_CODE = '01234';

export const normalizeIban = (value) => String(value || '').replace(/[\s-]+/g, '').toUpperCase();

export const formatIban = (value) => normalizeIban(value).replace(/(.{4})/g, '$1 ').trim();

export const ibanCountryLength = (country) => COUNTRY_LENGTHS[country] || null;

const mod97 = (iban) => {
    // Move the first 4 characters to the end and convert letters to digits.
    const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
    let remainder = 0;
    for (const char of rearranged) {
        const code = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
        for (const digit of code) {
            remainder = (remainder * 10 + Number(digit)) % 97;
        }
    }
    return remainder;
};

export const isValidIban = (value) => {
    const iban = normalizeIban(value);
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return false;
    const expectedLength = COUNTRY_LENGTHS[iban.slice(0, 2)];
    if (expectedLength && iban.length !== expectedLength) return false;
    if (iban.length < 15 || iban.length > 34) return false;
    return mod97(iban) === 1;
};

/**
 * Parse an IBAN and expose whatever can be derived locally.
 * `status` is one of: 'empty' | 'incomplete' | 'invalid' | 'valid'.
 */
export const parseIban = (value, language = 'fr') => {
    const raw = normalizeIban(value);
    if (!raw) return { status: 'empty', valid: false, normalized: '' };

    const country = raw.slice(0, 2);
    const expectedLength = COUNTRY_LENGTHS[country] || null;
    const result = {
        valid: false,
        status: 'invalid',
        normalized: raw,
        formatted: formatIban(raw),
        country: /^[A-Z]{2}$/.test(country) ? country : null,
        countryName: null,
        expectedLength,
        bankCode: null,
        branchCode: null,
        accountNumber: null,
        ribKey: null,
        bankName: null
    };

    if (result.country) {
        try {
            result.countryName = new Intl.DisplayNames([language || 'fr'], { type: 'region' }).of(result.country) || result.country;
        } catch {
            result.countryName = result.country;
        }
    }

    // Too short to decide yet (the user is still typing).
    if (!expectedLength || raw.length < expectedLength) {
        if (expectedLength && raw.length < expectedLength) {
            result.status = 'incomplete';
            return result;
        }
    }

    if (!isValidIban(raw)) {
        return result;
    }

    result.valid = true;
    result.status = 'valid';

    if (country === 'FR' && raw.length === 27) {
        result.bankCode = raw.slice(4, 9);
        result.branchCode = raw.slice(9, 14);
        result.accountNumber = raw.slice(14, 25);
        result.ribKey = raw.slice(25, 27);
        if (result.bankCode === FINVEX_BANK_CODE && result.branchCode === FINVEX_BRANCH_CODE) {
            result.bankName = 'Finvex Bank';
        } else {
            result.bankName = FR_BANK_CODES[result.bankCode] || null;
        }
    }

    return result;
};
