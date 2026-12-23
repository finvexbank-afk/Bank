import React, { useState } from 'react';
import { X, Send, AlertTriangle, CheckCircle, Key, Bookmark, Trash2, Eye, EyeOff, Landmark } from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAppContext } from '../AppContext';
import { useLanguage } from '../contexts/LanguageContext';
import { t } from '../translations';
import TransferVerificationFlow from './TransferVerificationFlow';
import { parseIban, formatIban, normalizeIban } from '../utils/iban';

const TransferModal = ({ isOpen, onClose }) => {
    const { user } = useAppContext();
    const { language } = useLanguage();
    const [step, setStep] = useState(0); // 0: details, 1: recap, 2: success
    const [beneficiaryName, setBeneficiaryName] = useState('');
    const [iban, setIban] = useState('');
    const [note, setNote] = useState('');
    const [amount, setAmount] = useState('');
    const [pin, setPin] = useState('');
    const [showPin, setShowPin] = useState(false);
    const [saveBeneficiary, setSaveBeneficiary] = useState(true);
    const [reference, setReference] = useState('');
    const [error, setError] = useState('');
    const [verificationOpen, setVerificationOpen] = useState(false);

    if (!isOpen) return null;

    // "Virement Local Rapide" is always instant.
    const transferSpeed = 'Immediate';

    const locale = { en: 'en-US', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' }[language] || 'en-US';
    const formatAmount = (value) => Number(value || 0).toLocaleString(locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    const numericAmount = Number(amount);
    const fee = numericAmount > 0 ? numericAmount * 0.01 : 0;
    const total = numericAmount + fee;
    const balance = Number(user?.balance || 0);
    const normalizedIban = normalizeIban(iban);
    const ibanInfo = parseIban(iban, language);
    const speedLabel = t('transfer.speed.immediate.title', language);
    const beneficiaries = Array.isArray(user?.beneficiaries) ? user.beneficiaries : [];

    const handleNext = async () => {
        setError('');
        if (step === 0) {
            if (user?.accountStatus === 'Dormant') {
                return setError(t('transfer.errors.dormant', language));
            }
            if (!beneficiaryName || !iban || !amount || !pin) return setError(t('transfer.errors.fillAll', language));
            if (!ibanInfo.valid) return setError(t('transfer.errors.invalidIban', language));
            if (!Number.isFinite(numericAmount) || numericAmount <= 0) return setError(t('transfer.errors.invalidAmount', language));
            if (!/^\d{4}$/.test(String(pin).trim())) return setError(t('transfer.errors.pinFormat', language));
            if (user?.pin && String(user.pin) !== String(pin).trim()) return setError(t('transfer.errors.pinInvalid', language));
            if (total > balance) return setError(t('transfer.errors.insufficient', language));
            setStep(1);
        } else if (step === 1) {
            if (total > balance) return setError(t('transfer.errors.insufficient', language));
            setError('');
            setVerificationOpen(true);
        } else {
            resetAndClose();
        }
    };

    const selectBeneficiary = (item) => {
        setBeneficiaryName(item.name || '');
        setIban(item.iban || '');
        setError('');
    };

    const removeBeneficiary = async (id) => {
        const next = beneficiaries.filter((item) => item.id !== id);
        try {
            await updateDoc(doc(db, 'users', user.id), { beneficiaries: next });
        } catch (err) {
            console.error('Unable to remove beneficiary:', err);
        }
    };

    const persistBeneficiary = async () => {
        if (!saveBeneficiary) return;
        if (!beneficiaryName.trim() || !ibanInfo.valid) return;
        const already = beneficiaries.some((item) => normalizeIban(item.iban) === normalizedIban);
        if (already) return;
        const next = [
            ...beneficiaries,
            {
                id: `${Date.now()}`,
                name: beneficiaryName.trim(),
                iban: normalizedIban,
                bankName: ibanInfo.bankName || '',
                createdAt: new Date().toISOString()
            }
        ];
        try {
            await updateDoc(doc(db, 'users', user.id), { beneficiaries: next });
        } catch (err) {
            console.error('Unable to save beneficiary:', err);
        }
    };

    const resetAndClose = () => {
        onClose();
        setTimeout(() => {
            setStep(0);
            setBeneficiaryName('');
            setIban('');
            setNote('');
            setAmount('');
            setPin('');
            setShowPin(false);
            setSaveBeneficiary(true);
            setReference('');
            setError('');
            setVerificationOpen(false);
        }, 500);
    };

    const ibanFeedback = () => {
        if (ibanInfo.status === 'empty') return null;
        if (ibanInfo.status === 'incomplete') {
            return <p style={{ fontSize: '12px', color: '#64748B', margin: '8px 0 0 0', fontWeight: 600 }}>{t('transfer.iban.incomplete', language)}</p>;
        }
        if (ibanInfo.status === 'invalid') {
            return (
                <p style={{ fontSize: '12px', color: '#EF4444', margin: '8px 0 0 0', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <AlertTriangle size={13} /> {t('transfer.iban.invalid', language)}
                </p>
            );
        }
        return (
            <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '12px', background: '#F0F9FF', border: '1px solid #BAE6FD' }}>
                <p style={{ fontSize: '12px', color: '#0369A1', margin: 0, fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <CheckCircle size={13} /> {t('transfer.iban.valid', language)}
                </p>
                <p style={{ fontSize: '12px', color: '#475569', margin: '4px 0 0 0', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Landmark size={13} />
                    {ibanInfo.bankName
                        ? `${ibanInfo.bankName} · ${ibanInfo.countryName}`
                        : `${ibanInfo.countryName || ibanInfo.country} · ${t('transfer.iban.bankUnknown', language, { code: ibanInfo.bankCode || '—' })}`}
                </p>
            </div>
        );
    };

    return (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(8px)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }}>
            <div style={{ background: 'white', width: '100%', maxWidth: '460px', maxHeight: '92vh', overflowY: 'auto', borderRadius: '28px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', position: 'relative' }}>

                <button onClick={resetAndClose} aria-label={t('transfer.close', language)} style={{ position: 'absolute', top: '20px', right: '20px', background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', zIndex: 10 }}><X size={20} /></button>

                <div style={{ padding: '40px 32px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '32px' }}>
                        <div style={{ width: '40px', height: '40px', background: '#F0F9FF', color: '#0EA5E9', borderRadius: '12px', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                            {step === 2 ? <CheckCircle size={20} /> : <Send size={20} />}
                        </div>
                        <div>
                            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#1E293B', margin: 0 }}>
                                {step === 2 ? t('transfer.success.title', language) : t('transfer.local.title', language)}
                            </h3>
                            {step < 2 && (
                                <p style={{ fontSize: '12px', color: '#64748B', margin: 0 }}>
                                    {t('transfer.step', language, { step: step + 1, total: 2 })}
                                </p>
                            )}
                        </div>
                    </div>

                    {error && (
                        <div style={{ padding: '14px', borderRadius: '12px', background: '#FEF2F2', color: '#EF4444', fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '24px', border: '1px solid #FEE2E2' }}>
                            <AlertTriangle size={18} /> {error}
                        </div>
                    )}

                    {step === 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
                            {beneficiaries.length > 0 && (
                                <div>
                                    <label style={labelStyle}>{t('transfer.beneficiaries.title', language)}</label>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                        {beneficiaries.map((item) => (
                                            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '12px', border: '1.5px solid #E2E8F0', background: '#F8FAFC' }}>
                                                <button type="button" onClick={() => selectBeneficiary(item)} style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                                                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 800, color: '#1E293B' }}><Bookmark size={13} /> {item.name}</span>
                                                    <span style={{ display: 'block', fontSize: '11px', color: '#64748B', fontWeight: 600, marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{formatIban(item.iban)}{item.bankName ? ` · ${item.bankName}` : ''}</span>
                                                </button>
                                                <button type="button" aria-label={t('transfer.beneficiaries.remove', language)} onClick={() => removeBeneficiary(item.id)} style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', display: 'flex', alignItems: 'center' }}><Trash2 size={15} /></button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div>
                                <label style={labelStyle}>{t('transfer.beneficiaryName.label', language)}</label>
                                <input type="text" value={beneficiaryName} onChange={e => setBeneficiaryName(e.target.value)} placeholder={t('transfer.beneficiaryName.placeholder', language)} style={inputStyle} />
                            </div>
                            <div>
                                <label style={labelStyle}>{t('transfer.iban.label', language)}</label>
                                <input type="text" value={iban} onChange={e => setIban(e.target.value)} placeholder={t('transfer.iban.placeholder', language)} style={{ ...inputStyle, textTransform: 'uppercase' }} />
                                {ibanFeedback()}
                            </div>
                            <div>
                                <label style={labelStyle}>{t('transfer.amount.label', language)}</label>
                                <div style={{ position: 'relative' }}>
                                    <span style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', fontWeight: 800, color: '#94A3B8' }}>€</span>
                                    <input type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" style={{ ...inputStyle, paddingLeft: '32px' }} />
                                </div>
                                <p style={{ fontSize: '12px', color: '#64748B', marginTop: '10px', fontWeight: 500 }}>
                                    {t('transfer.available', language)} <span style={{ color: '#0EA5E9', fontWeight: 700 }}>€{formatAmount(balance)}</span>
                                </p>
                                {numericAmount > 0 && (
                                    <p style={{ fontSize: '12px', color: '#64748B', marginTop: '6px', fontWeight: 500 }}>
                                        {t('transfer.quickFee', language, { fee: formatAmount(fee), total: formatAmount(total) })}
                                    </p>
                                )}
                            </div>
                            <div>
                                <label style={labelStyle}>{t('transfer.pin.label', language)}</label>
                                <div style={{ position: 'relative' }}>
                                    <Key size={16} color="#94A3B8" style={{ position: 'absolute', top: '50%', left: '16px', transform: 'translateY(-50%)' }} />
                                    <input type={showPin ? 'text' : 'password'} inputMode="numeric" maxLength={4} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder={t('transfer.pin.placeholder', language)} style={{ ...inputStyle, paddingLeft: '42px', paddingRight: '44px' }} />
                                    <button type="button" onClick={() => setShowPin(!showPin)} aria-label={t('transfer.pin.label', language)} style={{ position: 'absolute', top: '50%', right: '14px', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', display: 'flex' }}>
                                        {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </div>
                                <p style={{ fontSize: '11px', color: '#94A3B8', margin: '8px 0 0 0', fontWeight: 600 }}>{t('transfer.pin.note', language)}</p>
                            </div>
                            <div>
                                <label style={labelStyle}>{t('transfer.note.label', language)}</label>
                                <input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder={t('transfer.note.placeholder', language)} style={inputStyle} />
                            </div>
                        </div>
                    )}

                    {step === 1 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                            <div style={{ background: '#F8FAFC', borderRadius: '16px', padding: '18px 20px', border: '1px solid #F1F5F9', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                <SummaryRow label={t('transfer.beneficiaryName.label', language)} value={beneficiaryName} />
                                <SummaryRow label={t('transfer.iban.label', language)} value={formatIban(iban)} mono />
                                <SummaryRow
                                    label={t('transfer.bank.label', language)}
                                    value={ibanInfo.bankName || ibanInfo.countryName || '—'}
                                />
                                <SummaryRow label={t('transfer.speed.summary', language)} value={speedLabel} />
                            </div>

                            <div style={{ background: '#F8FAFC', borderRadius: '16px', padding: '18px 20px', border: '1px solid #F1F5F9', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <SummaryRow label={t('transfer.summary.amount', language)} value={`€${formatAmount(numericAmount)}`} />
                                <SummaryRow label={t('transfer.summary.fee', language)} value={`€${formatAmount(fee)}`} />
                                <div style={{ height: '1px', background: '#E2E8F0', margin: '4px 0' }} />
                                <SummaryRow label={t('transfer.summary.total', language)} value={`€${formatAmount(total)}`} bold />
                                <SummaryRow label={t('transfer.summary.newBalance', language)} value={`€${formatAmount(balance - total)}`} />
                            </div>

                            {note && <SummaryRow label={t('transfer.note.label', language)} value={note} />}

                            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', fontWeight: 600, color: '#475569', cursor: 'pointer' }}>
                                <input type="checkbox" checked={saveBeneficiary} onChange={e => setSaveBeneficiary(e.target.checked)} />
                                {t('transfer.beneficiaries.save', language)}
                            </label>
                        </div>
                    )}

                    {step === 2 && (
                        <div style={{ textAlign: 'center', padding: '10px 0' }}>
                            <div style={{ width: '80px', height: '80px', borderRadius: '50%', backgroundColor: '#D1FAE5', display: 'flex', justifyContent: 'center', alignItems: 'center', margin: '0 auto 24px', color: '#10B981' }}>
                                <CheckCircle size={40} />
                            </div>
                            <p style={{ color: '#64748B', fontWeight: 500, fontSize: '15px' }}>
                                {t('transfer.success.desc', language, { amount: formatAmount(numericAmount), recipient: beneficiaryName })}
                            </p>
                            <p style={{ fontSize: '13px', color: '#64748B', marginTop: '10px' }}>
                                {t('transfer.success.speed', language)} : <strong>{speedLabel}</strong>
                            </p>
                            {fee > 0 && (
                                <p style={{ fontSize: '12px', color: '#EF4444', fontWeight: 600, margin: '8px 0 0 0' }}>
                                    {t('transfer.success.feeNote', language, { fee: formatAmount(fee) })}
                                </p>
                            )}
                            <div style={{ marginTop: '32px', padding: '16px', background: '#F8FAFC', borderRadius: '16px', border: '1px solid #F1F5F9' }}>
                                <p style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 600, margin: 0 }}>{t('transfer.success.reference', language)}</p>
                                <p style={{ fontSize: '15px', color: '#475569', fontWeight: 700, margin: '4px 0 0 0', fontFamily: 'monospace' }}>{reference}</p>
                            </div>
                        </div>
                    )}

                    <div style={{ display: 'flex', gap: '12px', marginTop: '40px' }}>
                        {step < 2 && (
                            <button onClick={() => step === 0 ? resetAndClose() : setStep(0)} style={{ flex: 1, padding: '16px', background: 'white', color: '#64748B', border: '1px solid #E2E8F0', borderRadius: '16px', fontWeight: 700, cursor: 'pointer' }}>
                                {t('transfer.actions.back', language)}
                            </button>
                        )}
                        <button onClick={handleNext} style={{ flex: 2, padding: '16px', background: step < 2 ? '#0EA5E9' : '#10B981', color: 'white', border: 'none', borderRadius: '16px', fontWeight: 800, fontSize: '15px', cursor: 'pointer', boxShadow: step < 2 ? '0 10px 20px rgba(14, 165, 233, 0.2)' : 'none' }}>
                            {step === 0 ? t('transfer.actions.continue', language) : step === 1 ? t('transfer.actions.confirm', language) : t('transfer.actions.done', language)}
                        </button>
                    </div>
                </div>
            </div>

            <TransferVerificationFlow
                open={verificationOpen}
                transfer={{
                    amount: numericAmount,
                    fee,
                    total,
                    speed: transferSpeed,
                    scope: 'Local',
                    to: beneficiaryName,
                    iban: normalizedIban,
                    pin: String(pin).trim(),
                    description: note ? `Transfer to ${beneficiaryName} - ${note}` : `Transfer to ${beneficiaryName}`
                }}
                onClose={() => setVerificationOpen(false)}
                onCompleted={(result) => {
                    setReference(result.reference);
                    setVerificationOpen(false);
                    setStep(2);
                    persistBeneficiary();
                }}
            />
        </div>
    );
};

const SummaryRow = ({ label, value, bold, mono }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', fontSize: bold ? '15px' : '13px', color: bold ? '#1E293B' : '#64748B', fontWeight: bold ? 800 : 500 }}>
        <span style={{ flexShrink: 0 }}>{label}</span>
        <span style={{ fontWeight: bold ? 800 : 700, color: bold ? '#1E293B' : '#334155', textAlign: 'right', wordBreak: 'break-word', fontFamily: mono ? 'monospace' : 'inherit', fontSize: mono ? '12px' : 'inherit' }}>{value}</span>
    </div>
);

// --- Styles ---

const inputStyle = {
    width: '100%',
    padding: '16px',
    borderRadius: '14px',
    border: '1.5px solid #E2E8F0',
    outline: 'none',
    background: '#F8FAFC',
    fontSize: '15px',
    fontWeight: 600,
    color: '#1E293B'
};

const labelStyle = {
    display: 'block',
    fontSize: '13px',
    fontWeight: 800,
    color: '#64748B',
    marginBottom: '10px',
    textTransform: 'uppercase',
    letterSpacing: '0.02em'
};

export default TransferModal;
